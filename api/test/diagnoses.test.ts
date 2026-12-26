import { beforeEach, describe, expect, it, vi } from 'vitest';
import relations from '../src/data/weed_vegetable_relations.json';
import { diagnoses, feedbacks } from '../src/db/schema';
import { InvalidResponseFormat, RateLimitExceeded } from '../src/lib/openai';
import { JPEG, setup, type Context } from './helpers/app';

let t: Context;
beforeEach(async () => {
  t = await setup();
});

type Diagnosis = { id: number; image_url: string };

const diagnose = async (token: string) =>
  ((await (await t.upload(token)).json()) as { id: number }).id;

const getHistory = async (token: string, id: number) =>
  (await (
    await t.request('GET', `/histories/${id}`, { token })
  ).json()) as Diagnosis;

describe('初期データ', () => {
  it('対応表の雑草・土壌・野菜がすべて DB にある', async () => {
    const [weeds, soils, vegetables] = await Promise.all([
      t.db.query.weeds.findMany(),
      t.db.query.soils.findMany(),
      t.db.query.vegetables.findMany(),
    ]);
    const weedNames = new Set(weeds.map((w) => w.name));
    const vegetableNames = new Set(vegetables.map((v) => v.name));
    const soilKeys = new Set(
      soils.map((s) => `${s.pH_level}-${s.drainage}-${s.fertility}`)
    );
    const missing = relations.filter(
      (r) =>
        !weedNames.has(r.weed_name) ||
        !vegetableNames.has(r.vegetable) ||
        !soilKeys.has(`${r.pH_level}-${r.drainage}-${r.fertility}`)
    );
    expect(missing).toEqual([]);
    expect([weeds.length, soils.length, vegetables.length]).toEqual([
      184, 90, 72,
    ]);
  });
});

describe('GET /demo_diagnosis', () => {
  it('ログインしていなくても見られる', async () => {
    const res = await t.request('GET', '/demo_diagnosis');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('max-age=3600, public');
    expect(await res.json()).toEqual({
      id: null,
      diagnosed_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
      image_url: '',
      weed_name: 'タンポポ',
      weed_description:
        '繁殖力が強く、綿毛で種子を遠くに飛ばす多年草。道端や空き地に多い。',
      soil_type: 5,
      soil_drainage: '普通',
      soil_fertility: '普通の土壌',
      soil_description: '中性の土壌。水はけは普通。養分は普通。',
      recommended_vegetable: 'にんじん',
      vegetable_difficulty: '易しい',
      vegetable_season: ['秋'],
      vegetable_description: '多用途の根菜。冷涼地でよく育つ。',
      vegetable_image_url: '',
      result: '中性の土壌と適度な肥沃度でにんじんの育成に適している。',
    });
  });
});

describe('POST /diagnosis', () => {
  it('判定した結果を保存し、履歴と画像を本人に見せる', async () => {
    const { token } = await t.createUser();
    const res = await t.upload(token);
    expect(res.status).toBe(200);
    const { id } = (await res.json()) as { id: number };

    const [args] = t.identifyWeed.mock.lastCall!;
    expect(args.contentType).toBe('image/jpeg');
    expect(args.weedNames).toHaveLength(183);

    const history = await getHistory(token, id);
    expect(history).toMatchObject({
      id,
      weed_name: 'ユウゲショウ',
      soil_drainage: '良好',
      soil_fertility: '肥沃の土壌',
      soil_description: '中性の土壌。水はけは良い。養分は豊か。',
      recommended_vegetable: 'だいこん',
    });
    const image = await t.request('GET', history.image_url);
    expect(image.status).toBe(200);
    expect(image.headers.get('Content-Type')).toBe('image/jpeg');
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(JPEG);
  });

  it('エノコログサ（対応する野菜が Rails に無かった）も診断できる', async () => {
    const { token } = await t.createUser();
    t.identifyWeed.mockResolvedValue('エノコログサ');
    const id = await diagnose(token);
    expect(await getHistory(token, id)).toMatchObject({
      recommended_vegetable: 'とうもろこし',
    });
  });

  it.each([
    [new Uint8Array(), '画像が選択されていません'],
    [new TextEncoder().encode('GIF89a....'), 'ファイル形式が不正です'],
    [new Uint8Array(5 * 1024 * 1024 + 1), 'ファイルサイズが大きすぎます'],
  ])('正しくない画像は 400（%#）', async (bytes, error) => {
    const { token } = await t.createUser();
    const res = await t.upload(token, bytes);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(t.identifyWeed).not.toHaveBeenCalled();
  });

  it('画像が無ければ 400、ログインしていなければ 401', async () => {
    const { token } = await t.createUser();
    const noImage = await t.request('POST', '/diagnosis', { token, json: {} });
    expect(noImage.status).toBe(400);
    expect((await t.request('POST', '/diagnosis')).status).toBe(401);
  });

  it.each([
    [new RateLimitExceeded(), 429],
    [new InvalidResponseFormat(), 400],
    [new Error('secret detail'), 500],
  ])('判定の失敗をステータスで区別する（%#）', async (error, status) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { token } = await t.createUser();
    t.identifyWeed.mockRejectedValue(error);
    const res = await t.upload(token);
    expect(res.status).toBe(status);
    expect(await res.text()).not.toContain('secret detail');
    expect(t.images.files.size).toBe(0);
    log.mockRestore();
  });

  it('上限を超えたら 429。同時に送っても、履歴を消しても増えない', async () => {
    const { token } = await t.createUser();
    const statuses = (
      await Promise.all([1, 2, 3, 4, 5].map(() => t.upload(token)))
    ).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 200, 200, 429, 429]);

    const list = (await (
      await t.request('GET', '/histories', { token })
    ).json()) as Diagnosis[];
    await t.request('DELETE', `/histories/${list[0].id}`, { token });
    expect((await t.upload(token)).status).toBe(429);

    // ほかの人には影響しない
    const other = await t.createUser('other@example.com');
    expect((await t.upload(other.token)).status).toBe(200);
  });
});

describe('画像の URL', () => {
  it('ID や期限を書き換えた URL、期限切れの URL では開けない', async () => {
    const { token } = await t.createUser();
    const [first, second] = [await diagnose(token), await diagnose(token)];
    const { image_url: url } = await getHistory(token, first);

    const status = async (target: string) =>
      (await t.request('GET', target)).status;
    expect(await status(url)).toBe(200);
    expect(await status(url.replace(`/${first}?`, `/${second}?`))).toBe(404);
    expect(await status(url.replace(/expires=\d+/, 'expires=9999999999'))).toBe(
      404
    );
    expect(await status(url.split('?')[0])).toBe(404);

    vi.useFakeTimers({
      now: Date.now() + 2 * 60 * 60 * 1000,
      toFake: ['Date'],
    });
    expect(await status(url)).toBe(404);
    vi.useRealTimers();
  });
});

describe('履歴', () => {
  it('新しい順に、自分の分だけを返す', async () => {
    const me = await t.createUser();
    const other = await t.createUser('other@example.com');
    const ids = [await diagnose(me.token), await diagnose(me.token)];
    await diagnose(other.token);
    const res = await t.request('GET', '/histories', { token: me.token });
    const list = (await res.json()) as Diagnosis[];
    expect(list.map((d) => d.id)).toEqual(ids.reverse());
  });

  it('他人の診断は、見る・消す・評価する、がどれも 404', async () => {
    const owner = await t.createUser();
    const { token } = await t.createUser('other@example.com');
    const id = await diagnose(owner.token);
    const results = await Promise.all([
      t.request('GET', `/histories/${id}`, { token }),
      t.request('DELETE', `/histories/${id}`, { token }),
      t.request('POST', '/feedbacks', {
        token,
        json: { feedback: { diagnosis_id: id, rating: 5, feedback_text: 'x' } },
      }),
    ]);
    for (const res of results) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: '診断結果が見つかりません。' });
    }
    expect(await t.db.select().from(diagnoses)).toHaveLength(1);
  });

  it('消すと、画像とフィードバックも消える', async () => {
    const { token } = await t.createUser();
    const id = await diagnose(token);
    const feedback = await t.request('POST', '/feedbacks', {
      token,
      json: {
        feedback: { diagnosis_id: id, rating: 5, feedback_text: '良い' },
      },
    });
    expect(feedback.status).toBe(201);
    expect(await feedback.json()).toEqual({ ok: true });

    const res = await t.request('DELETE', `/histories/${id}`, { token });
    expect(res.status).toBe(204);
    expect(t.images.files.size).toBe(0);
    expect(await t.db.select().from(feedbacks)).toEqual([]);
    const after = await t.request('GET', `/histories/${id}`, { token });
    expect(after.status).toBe(404);
  });

  it('数字でない ID は 404', async () => {
    const { token } = await t.createUser();
    const history = await t.request('GET', '/histories/abc', { token });
    expect(history.status).toBe(404);
    const feedback = await t.request('POST', '/feedbacks', {
      token,
      json: {
        feedback: { diagnosis_id: 'abc', rating: 5, feedback_text: 'x' },
      },
    });
    expect(feedback.status).toBe(404);
  });
});

describe('POST /feedbacks', () => {
  it.each([
    [
      { rating: 6, feedback_text: '' },
      'Feedback textを入力してください, Ratingは一覧にありません',
    ],
    [
      {},
      'Feedback textを入力してください, Ratingを入力してください, Ratingは一覧にありません',
    ],
  ])('入力の誤りは 422（%#）', async (input, error) => {
    const { token } = await t.createUser();
    const id = await diagnose(token);
    const res = await t.request('POST', '/feedbacks', {
      token,
      json: { feedback: { diagnosis_id: id, ...input } },
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error });
  });
});
