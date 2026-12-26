import { and, desc, eq, sql } from 'drizzle-orm';
import relations from '../data/weed_vegetable_relations.json';
import type { Db } from '../db/client';
import {
  diagnoses,
  feedbacks,
  soils,
  vegetables,
  weeds,
  type Soil,
  type Vegetable,
  type Weed,
} from '../db/schema';
import type { ImageStore, ImageType } from '../lib/images';

type Relation = (typeof relations)[number];

/** 判定の候補。対応表にある雑草だけを選ばせるので、判定の後に「対応が無い」ことは起きない */
export const WEED_NAMES = relations.map((r) => r.weed_name);

/** 未ログインの人に見せるサンプル。誰でも知っている代表例 */
const DEMO_WEED = 'タンポポ';

// ── レスポンスの形 ──

type Row = {
  id: number | null;
  created_at: string;
  result: string;
  weed: Weed;
  soil: Soil;
  vegetable: Vegetable;
};

const DRAINAGE = ['良好', '普通', '悪い'];
const FERTILITY = ['肥沃の土壌', '普通の土壌', '痩せた土壌'];
const SEASON = ['春', '夏', '秋', '冬'];
// 野菜のデータは 0（初心者向け）〜 4（高難度）の 5 段階
const DIFFICULTY = ['易しい', '易しい', '普通', '難しい', '難しい'];

const serialize = (row: Row, imageUrl: string) => ({
  id: row.id,
  // Rails と同じく秒まで
  diagnosed_at: row.created_at.replace(/\.\d+Z$/, 'Z'),
  image_url: imageUrl,
  weed_name: row.weed.name,
  weed_description: row.weed.description,
  soil_type: row.soil.pH_level,
  soil_drainage: DRAINAGE[row.soil.drainage] ?? '不明',
  soil_fertility: FERTILITY[row.soil.fertility] ?? '不明',
  soil_description: row.soil.description,
  recommended_vegetable: row.vegetable.name,
  vegetable_difficulty: DIFFICULTY[row.vegetable.difficulty] ?? '不明',
  vegetable_season: SEASON.slice(
    row.vegetable.season,
    row.vegetable.season + 1
  ),
  vegetable_description: row.vegetable.description,
  vegetable_image_url: row.vegetable.image_url,
  result: row.result,
});

/** 診断の ID から、本人に見せる画像の URL を作る */
export type SignUrl = (diagnosisId: number) => Promise<string>;

// ── 対応表 ──

/** 対応表の 1 行から、雑草・土壌・野菜の行を引く */
const findMasters = async (db: Db, relation: Relation) => {
  const [weed, soil, vegetable] = await Promise.all([
    db.query.weeds.findFirst({ where: eq(weeds.name, relation.weed_name) }),
    db.query.soils.findFirst({
      where: and(
        eq(soils.pH_level, relation.pH_level),
        eq(soils.drainage, relation.drainage),
        eq(soils.fertility, relation.fertility)
      ),
    }),
    db.query.vegetables.findFirst({
      where: eq(vegetables.name, relation.vegetable),
    }),
  ]);
  if (!weed || !soil || !vegetable) {
    throw new Error(`マスタデータが足りません: ${relation.weed_name}`);
  }
  return { weed, soil, vegetable };
};

const findRelation = (weedName: string) => {
  const relation = relations.find((r) => r.weed_name === weedName);
  if (!relation) throw new Error(`対応表にない雑草です: ${weedName}`);
  return relation;
};

export const buildDemo = async (db: Db) => {
  const relation = findRelation(DEMO_WEED);
  const masters = await findMasters(db, relation);
  return serialize(
    {
      id: null,
      created_at: new Date().toISOString(),
      result: relation.reason,
      ...masters,
    },
    masters.weed.image_url
  );
};

// ── 診断 ──

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 直近 24 時間の回数が上限より少なければ、1 回分を記録して true を返す。
 * 数えるのと記録するのを 1 つの SQL で行い、同時に送られても上限を超えないようにする。
 */
export const consumeAttempt = async (db: Db, userId: number, limit: number) => {
  const now = Date.now();
  const since = new Date(now - DAY_MS).toISOString();
  const rows = await db.all<{ id: number }>(sql`
    INSERT INTO diagnosis_attempts (user_id, created_at)
    SELECT ${userId}, ${new Date(now).toISOString()}
    WHERE (
      SELECT count(*) FROM diagnosis_attempts
      WHERE user_id = ${userId} AND created_at > ${since}
    ) < ${limit}
    RETURNING id
  `);
  return rows.length > 0;
};

export const createDiagnosis = async (
  db: Db,
  images: ImageStore,
  args: {
    userId: number;
    weedName: string;
    image: Uint8Array;
    contentType: ImageType;
  }
): Promise<number> => {
  const relation = findRelation(args.weedName);
  const { weed, soil, vegetable } = await findMasters(db, relation);

  const imageKey = `diagnoses/${crypto.randomUUID()}`;
  await images.put(imageKey, args.image, args.contentType);
  try {
    const [created] = await db
      .insert(diagnoses)
      .values({
        user_id: args.userId,
        weed_id: weed.id,
        soil_id: soil.id,
        vegetable_id: vegetable.id,
        image_key: imageKey,
        result: relation.reason,
      })
      .returning({ id: diagnoses.id });
    return created.id;
  } catch (error) {
    // どこからも参照されない画像を残さない
    await images.delete(imageKey).catch(console.error);
    throw error;
  }
};

// ── 履歴 ──

const selectDiagnoses = (db: Db) =>
  db
    .select({
      id: diagnoses.id,
      created_at: diagnoses.created_at,
      result: diagnoses.result,
      image_key: diagnoses.image_key,
      weed: weeds,
      soil: soils,
      vegetable: vegetables,
    })
    .from(diagnoses)
    .innerJoin(weeds, eq(weeds.id, diagnoses.weed_id))
    .innerJoin(soils, eq(soils.id, diagnoses.soil_id))
    .innerJoin(vegetables, eq(vegetables.id, diagnoses.vegetable_id));

/** 数字でない ID（NaN など）は、どの行にも一致させない */
const ownedBy = (userId: number, id: number) =>
  Number.isSafeInteger(id)
    ? and(eq(diagnoses.id, id), eq(diagnoses.user_id, userId))
    : sql`0`;

export const listDiagnoses = async (
  db: Db,
  userId: number,
  signUrl: SignUrl
) => {
  const rows = await selectDiagnoses(db)
    .where(eq(diagnoses.user_id, userId))
    .orderBy(desc(diagnoses.created_at), desc(diagnoses.id));
  return Promise.all(
    rows.map(async (row) =>
      serialize(row, row.image_key ? await signUrl(row.id) : '')
    )
  );
};

export const findDiagnosis = async (
  db: Db,
  userId: number,
  id: number,
  signUrl: SignUrl
) => {
  const [row] = await selectDiagnoses(db).where(ownedBy(userId, id));
  if (!row) return null;
  return serialize(row, row.image_key ? await signUrl(row.id) : '');
};

export const deleteDiagnosis = async (
  db: Db,
  images: ImageStore,
  userId: number,
  id: number
) => {
  const [deleted] = await db
    .delete(diagnoses)
    .where(ownedBy(userId, id))
    .returning({ image_key: diagnoses.image_key });
  if (!deleted) return false;
  // 画像が消せなくても、履歴は消えている。失敗はログに残す
  if (deleted.image_key) {
    await images.delete(deleted.image_key).catch(console.error);
  }
  return true;
};

export const findImageKey = async (db: Db, id: number) => {
  const row = await db.query.diagnoses.findFirst({
    columns: { image_key: true },
    where: eq(diagnoses.id, id),
  });
  return row?.image_key ?? null;
};

// ── フィードバック ──

export const createFeedback = async (
  db: Db,
  userId: number,
  input: {
    diagnosis_id?: number | string;
    feedback_text?: string;
    rating?: number | string;
  }
): Promise<'created' | 'not_found' | { errors: string[] }> => {
  const diagnosis = await db.query.diagnoses.findFirst({
    columns: { id: true },
    where: ownedBy(userId, Number(input.diagnosis_id)),
  });
  if (!diagnosis) return 'not_found';

  const text = input.feedback_text ?? '';
  const hasRating = input.rating !== undefined && input.rating !== '';
  const rating = hasRating ? Number(input.rating) : NaN;
  const errors: string[] = [];
  if (text.trim() === '') errors.push('Feedback textを入力してください');
  if (!hasRating) errors.push('Ratingを入力してください');
  if (!(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    errors.push('Ratingは一覧にありません');
  }
  if (errors.length > 0) return { errors };

  await db
    .insert(feedbacks)
    .values({ diagnosis_id: diagnosis.id, feedback_text: text, rating });
  return 'created';
};
