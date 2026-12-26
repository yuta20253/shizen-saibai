import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { users } from '../src/db/schema';
import { PASSWORD, setup, type Context } from './helpers/app';

let t: Context;
beforeEach(async () => {
  t = await setup();
});

const EMAIL = 'user+tag@example.com';
const NEW = 'newpassword1';

const requestReset = async () => {
  const res = await t.request('POST', '/password/reset/request', {
    json: { email: EMAIL },
  });
  expect(res.status).toBe(200);
  const url = new URL(t.sendPasswordReset.mock.lastCall![0].url);
  return { url, token: url.searchParams.get('token')! };
};

const verify = (token: string, email = EMAIL) =>
  t.request('POST', '/password/verify', { json: { email, token } });

const reset = (token: string, password = NEW, confirmation = password) =>
  t.request('PATCH', '/password/reset', {
    json: {
      email: EMAIL,
      token,
      password,
      password_confirmation: confirmation,
    },
  });

describe('パスワードの再設定', () => {
  it('メールのリンクから、新しいパスワードにできる', async () => {
    const { user } = await t.createUser(EMAIL);
    const { url, token } = await requestReset();
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://zasso-lens.com/password/new'
    );
    expect(url.searchParams.get('email')).toBe(EMAIL);

    // DB には、トークンそのものを残さない
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row.reset_password_token).not.toBe(token);

    expect((await verify(token)).status).toBe(200);
    expect((await reset(token)).status).toBe(200);
    const login = (password: string) =>
      t.request('POST', '/login', {
        json: { user: { email: EMAIL, password } },
      });
    expect((await login(NEW)).status).toBe(200);
    expect((await login(PASSWORD)).status).toBe(401);

    // 同じリンクは 2 回使えない
    expect((await reset(token)).status).toBe(401);
  });

  it('同時に 2 回使っても、通るのは 1 回だけ', async () => {
    await t.createUser(EMAIL);
    const { token } = await requestReset();
    const results = await Promise.all([reset(token), reset(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('登録の無いメールアドレスでも、同じ応答を返す', async () => {
    await t.createUser(EMAIL);
    const send = (email: string) =>
      t.request('POST', '/password/reset/request', { json: { email } });
    const known = await send(EMAIL);
    const unknown = await send('nobody@example.com');
    expect(unknown.status).toBe(known.status);
    expect(await unknown.json()).toEqual(await known.json());
    expect(t.sendPasswordReset).toHaveBeenCalledTimes(1);
  });

  it('送信に失敗しても応答は変えず、ログに残す', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await t.createUser(EMAIL);
    t.sendPasswordReset.mockRejectedValue(new Error('down'));
    const res = await t.request('POST', '/password/reset/request', {
      json: { email: EMAIL },
    });
    expect(res.status).toBe(200);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('6 時間を過ぎたら使えない', async () => {
    const { user } = await t.createUser(EMAIL);
    const { token } = await requestReset();
    const sent = new Date(Date.now() - 6 * 60 * 60 * 1000 - 1000);
    await t.db
      .update(users)
      .set({ reset_password_sent_at: sent.toISOString() })
      .where(eq(users.id, user.id));
    const res = await verify(token);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      message: 'トークンの有効期限が切れています。',
    });
  });

  it('トークンが違う・空なら 401、利用者がいなければ 404', async () => {
    await t.createUser(EMAIL);
    // 再設定を頼んでいない人（トークンが NULL）も通さない
    expect((await verify('')).status).toBe(401);
    await requestReset();
    expect((await verify('x')).status).toBe(401);
    expect((await verify('')).status).toBe(401);
    expect((await reset('x')).status).toBe(401);
    expect((await verify('x', 'nobody@example.com')).status).toBe(404);
  });

  it.each([
    ['', '', 'パスワードと確認用パスワードを入力してください。'],
    [NEW, 'other', 'パスワードが一致しません。'],
    ['abc', 'abc', 'パスワードは6文字以上で入力してください'],
  ])('入力の誤りは 422（%#）', async (password, confirmation, message) => {
    await t.createUser(EMAIL);
    const { token } = await requestReset();
    const res = await reset(token, password, confirmation);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ message });
  });
});
