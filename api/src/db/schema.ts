import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * MySQL（Rails）のスキーマを D1（SQLite）に移したもの。
 * - 列名は Rails と同じにして、データの移行を単純にしている
 * - ID は整数のまま。消した ID を使い回さないように AUTOINCREMENT にする（MySQL と同じ）
 * - 日時は ISO 8601 の文字列（UTC。例: 2026-12-26T06:34:17.000Z）
 */

const id = () => integer('id').primaryKey({ autoIncrement: true });

const now = () => new Date().toISOString();

const timestamps = {
  created_at: text('created_at').notNull().$defaultFn(now),
  updated_at: text('updated_at').notNull().$defaultFn(now).$onUpdateFn(now),
};

export const users = sqliteTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    role: integer('role').notNull().default(0),
    email: text('email').notNull(),
    /** bcrypt のハッシュ。Rails（Devise）のものをそのまま使える */
    encrypted_password: text('encrypted_password').notNull(),
    /** 再設定トークンの SHA-256。トークンそのものは保存しない */
    reset_password_token: text('reset_password_token'),
    reset_password_sent_at: text('reset_password_sent_at'),
    /** 退会した日時 */
    deleted_at: text('deleted_at'),
    ...timestamps,
  },
  (t) => [
    // NULL 同士は重複とみなされないので、退会していない人だけを対象にして一意にする
    uniqueIndex('index_users_on_active_email')
      .on(t.email)
      .where(sql`${t.deleted_at} IS NULL`),
  ]
);

export const weeds = sqliteTable(
  'weeds',
  {
    id: id(),
    name: text('name').notNull(),
    scientific_name: text('scientific_name').notNull(),
    image_url: text('image_url').notNull(),
    description: text('description').notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex('index_weeds_on_name').on(t.name)]
);

export const soils = sqliteTable(
  'soils',
  {
    id: id(),
    /** 0（極端に酸性）〜 5（中性）〜 9（非常にアルカリ性） */
    pH_level: integer('pH_level').notNull(),
    /** 0: 良好 / 1: 普通 / 2: 悪い */
    drainage: integer('drainage').notNull(),
    /** 0: 肥沃 / 1: 普通 / 2: 痩せている */
    fertility: integer('fertility').notNull(),
    description: text('description').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('index_soils_on_levels').on(
      t.pH_level,
      t.drainage,
      t.fertility
    ),
  ]
);

export const vegetables = sqliteTable(
  'vegetables',
  {
    id: id(),
    name: text('name').notNull(),
    /** 0: 春 / 1: 夏 / 2: 秋 / 3: 冬 */
    season: integer('season').notNull(),
    region: text('region').notNull(),
    /** 0（初心者向け）〜 4（高難度） */
    difficulty: integer('difficulty').notNull(),
    description: text('description').notNull(),
    image_url: text('image_url').notNull().default(''),
    ...timestamps,
  },
  (t) => [uniqueIndex('index_vegetables_on_name').on(t.name)]
);

export const diagnoses = sqliteTable(
  'diagnoses',
  {
    id: id(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id),
    weed_id: integer('weed_id')
      .notNull()
      .references(() => weeds.id),
    soil_id: integer('soil_id')
      .notNull()
      .references(() => soils.id),
    vegetable_id: integer('vegetable_id')
      .notNull()
      .references(() => vegetables.id),
    /** R2 のキー。Rails から移した診断には画像が無いことがある */
    image_key: text('image_key'),
    result: text('result').notNull(),
    ...timestamps,
  },
  (t) => [index('index_diagnoses_on_user_id').on(t.user_id, t.created_at)]
);

export const feedbacks = sqliteTable(
  'feedbacks',
  {
    id: id(),
    diagnosis_id: integer('diagnosis_id')
      .notNull()
      .references(() => diagnoses.id, { onDelete: 'cascade' }),
    feedback_text: text('feedback_text').notNull(),
    rating: integer('rating').notNull(),
    ...timestamps,
  },
  (t) => [index('index_feedbacks_on_diagnosis_id').on(t.diagnosis_id)]
);

/** 診断の回数を数えるための記録。履歴を消しても回数が戻らないように分けて持つ */
export const diagnosisAttempts = sqliteTable(
  'diagnosis_attempts',
  {
    id: id(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id),
    created_at: text('created_at').notNull(),
  },
  (t) => [
    index('index_diagnosis_attempts_on_user_id').on(t.user_id, t.created_at),
  ]
);

export type User = typeof users.$inferSelect;
export type Weed = typeof weeds.$inferSelect;
export type Soil = typeof soils.$inferSelect;
export type Vegetable = typeof vegetables.$inferSelect;
