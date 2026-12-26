import { eq } from 'drizzle-orm';
import { sign } from 'hono/jwt';
import { beforeEach, describe, expect, it } from 'vitest';
import { users } from '../src/db/schema';
import { env, PASSWORD, setup, type Context } from './helpers/app';

let t: Context;
beforeEach(async () => {
  t = await setup();
});

const signUpInput = {
  name: '太郎',
  email: 'new@example.com',
  password: PASSWORD,
  password_confirmation: PASSWORD,
};

describe('POST /user', () => {
  const post = (user: unknown) =>
    t.request('POST', '/user', { json: { user } });

  it('登録し、トークンをヘッダーで返す', async () => {
    const res = await post({ ...signUpInput, email: '  NEW@Example.com ' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Authorization')).toMatch(/^Bearer .+/);
    expect(await res.json()).toMatchObject({
      status: 200,
      message: 'サインアップに成功しました',
      user: { email: 'new@example.com', name: '太郎' },
    });
  });

  // 文言と順番は、Rails の実際の応答を控えたもの
  it.each([
    [
      { name: '', email: '', password: '', password_confirmation: '' },
      [
        'Eメールを入力してください',
        'パスワードを入力してください',
        'Nameを入力してください',
        'Eメールは不正な値です',
      ],
    ],
    [
      { password: 'abc', password_confirmation: 'abc' },
      ['パスワードは6文字以上で入力してください'],
    ],
    [
      {
        password: 'a'.repeat(129),
        password_confirmation: 'a'.repeat(129),
      },
      ['パスワードは128文字以内で入力してください'],
    ],
    [
      { password_confirmation: 'x' },
      ['パスワード（確認用）とパスワードの入力が一致しません'],
    ],
    [{ email: 'bad' }, ['Eメールは不正な値です']],
    [{ email: 'a@b_c' }, ['Eメールは不正な値です']],
  ])('入力の誤りは 422（%#）', async (override, errors) => {
    const res = await post({ ...signUpInput, ...override });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      status: 422,
      message: 'サインアップに失敗しました',
      errors,
    });
  });

  it('登録済みのメールアドレスは 422', async () => {
    await t.createUser('new@example.com');
    const res = await post(signUpInput);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      errors: ['Eメールはすでに存在します', 'Eメールは既に登録されています'],
    });
  });

  it('同時に登録されても、同じメールアドレスは 1 人だけ', async () => {
    const results = await Promise.all([post(signUpInput), post(signUpInput)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
  });

  it('退会した人のメールアドレスは、もう一度登録できる', async () => {
    const { token } = await t.createUser('new@example.com');
    await t.request('DELETE', '/user', { token });
    expect((await post(signUpInput)).status).toBe(200);
  });

  it('user が無い・空なら 400', async () => {
    for (const json of [{}, { user: {} }]) {
      expect((await t.request('POST', '/user', { json })).status).toBe(400);
    }
  });
});

describe('POST /login', () => {
  const login = (email: string, password: string) =>
    t.request('POST', '/login', { json: { user: { email, password } } });

  it('大文字のメールアドレスでもログインできる', async () => {
    const { user } = await t.createUser();
    const res = await login('USER@example.com', PASSWORD);
    expect(res.status).toBe(200);
    const token = res.headers.get('Authorization')!.split(' ')[1];
    const body = await res.json();
    expect(body).toEqual({
      status: 200,
      message: 'ログインに成功しました',
      token,
      user: { id: user.id, email: user.email, name: '太郎', role: 0 },
    });
    expect((await t.request('GET', '/profile', { token })).status).toBe(200);
  });

  it('Rails（Devise）で作ったハッシュでログインできる', async () => {
    // Rails 7.1 の User.create!(password: "password123") で作った値
    await t.db.insert(users).values({
      name: '花子',
      email: 'rails@example.com',
      encrypted_password:
        '$2a$12$/zO247v0Y3dY.ddkP/J6p.imjbNO6x15sAjvogaKFbZHkJKl6gV..',
    });
    expect((await login('rails@example.com', PASSWORD)).status).toBe(200);
    expect((await login('rails@example.com', 'password124')).status).toBe(401);
  });

  it('パスワードが違う・利用者がいないときは、同じ 401', async () => {
    await t.createUser();
    for (const res of [
      await login('user@example.com', 'wrong'),
      await login('nobody@example.com', PASSWORD),
    ]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        status: 401,
        message: 'メールアドレスか、パスワードが不正です',
      });
    }
  });

  it('JSON として読めない本文は 400', async () => {
    const res = await t.request('POST', '/login', {
      body: '{bad',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(400);
  });
});

describe('トークンの確認', () => {
  const expired = () => sign({ user_id: 1, exp: 1 }, env.JWT_SECRET, 'HS256');
  const forged = () =>
    sign({ user_id: 1, exp: 9999999999 }, 'other-secret', 'HS256');

  it.each([
    ['無い', async () => undefined, 'Authorizationヘッダーがありません'],
    ['壊れている', async () => 'x.y.z', '無効なトークンです'],
    ['署名が違う', forged, '無効なトークンです'],
    ['期限切れ', expired, 'トークンの有効期限が切れています'],
  ])('%sトークンは 401', async (_, makeToken, message) => {
    await t.createUser();
    const token = await makeToken();
    const profile = await t.request('GET', '/profile', { token });
    expect(profile.status).toBe(401);
    expect(await profile.json()).toEqual({ error: message });
    for (const url of ['/logout', '/user']) {
      const res = await t.request('DELETE', url, { token });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ status: 401, message });
    }
  });

  it('ログアウト', async () => {
    const { token } = await t.createUser();
    const res = await t.request('DELETE', '/logout', { token });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 200,
      message: 'ログアウトに成功しました',
    });
  });
});

describe('DELETE /user', () => {
  it('個人情報を消し、そのトークンを使えなくする', async () => {
    const { user, token } = await t.createUser();
    const res = await t.request('DELETE', '/user', { token });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 401,
      message: '退会処理が完了しました',
    });

    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row.name).toBe('********');
    expect(row.email).toMatch(/^deleted_[0-9a-f]{16}@example\.com$/);
    expect(row.deleted_at).not.toBeNull();
    expect((await t.request('GET', '/profile', { token })).status).toBe(401);
    expect((await t.request('DELETE', '/user', { token })).status).toBe(401);
    const login = await t.request('POST', '/login', {
      json: { user: { email: row.email, password: '' } },
    });
    expect(login.status).toBe(401);
  });
});

describe('PATCH /profile', () => {
  it('名前とメールアドレスを変える。空のパスワードは無視する', async () => {
    const { user, token } = await t.createUser();
    const res = await t.request('PATCH', '/profile', {
      token,
      json: {
        user: {
          name: '新しい名前',
          email: 'new@example.com',
          password: '',
          password_confirmation: '',
          current_password: PASSWORD,
        },
      },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      message: '個人情報を更新しました！',
      user: {
        id: user.id,
        email: 'new@example.com',
        name: '新しい名前',
        role: 0,
      },
    });
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row.encrypted_password).toBe(user.encrypted_password);
  });

  it('パスワードを変えると、新しいほうでだけログインできる', async () => {
    const { token } = await t.createUser();
    await t.request('PATCH', '/profile', {
      token,
      json: {
        user: {
          password: 'password124',
          password_confirmation: 'password124',
          current_password: PASSWORD,
        },
      },
    });
    const login = (password: string) =>
      t.request('POST', '/login', {
        json: { user: { email: 'user@example.com', password } },
      });
    expect((await login('password124')).status).toBe(200);
    expect((await login(PASSWORD)).status).toBe(401);
  });

  it.each([
    [{ name: 'n' }, ['現在のパスワードを入力してください']],
    [
      { name: 'n', current_password: 'zzz' },
      ['現在のパスワードは不正な値です'],
    ],
    [
      {
        name: '',
        email: 'bad',
        current_password: 'zzz',
        password: 'password124',
        password_confirmation: 'q',
      },
      [
        'Eメールは不正な値です',
        'パスワード（確認用）とパスワードの入力が一致しません',
        'Nameを入力してください',
        '現在のパスワードは不正な値です',
      ],
    ],
    [
      { email: 'other@example.com', current_password: PASSWORD },
      ['Eメールはすでに存在します', 'Eメールは既に登録されています'],
    ],
  ])('入力の誤りは 422（%#）', async (user, errors) => {
    await t.createUser('other@example.com');
    const { token } = await t.createUser();
    const res = await t.request('PATCH', '/profile', { token, json: { user } });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ errors });
  });
});
