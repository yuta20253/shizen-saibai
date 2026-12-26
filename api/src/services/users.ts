import { and, eq, isNull, ne } from 'drizzle-orm';
import { compare, hash } from 'bcryptjs';
import type { Db } from '../db/client';
import { users, type User } from '../db/schema';

/** Devise の stretches と同じ */
const BCRYPT_COST = 12;

const RESET_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

export const normalizeEmail = (email: string | undefined) =>
  (email ?? '').trim().toLowerCase();

export const findActiveUser = (db: Db, id: number): Promise<User | undefined> =>
  db.query.users.findFirst({
    where: and(eq(users.id, id), isNull(users.deleted_at)),
  });

export const findActiveUserByEmail = (
  db: Db,
  email: string | undefined
): Promise<User | undefined> =>
  db.query.users.findFirst({
    where: and(
      eq(users.email, normalizeEmail(email)),
      isNull(users.deleted_at)
    ),
  });

// ── 入力の検証 ──
// 文言と順番は Rails（Devise と User モデル）の full_messages に合わせている

const DEVISE_EMAIL = /^[^@\s]+@[^@\s]+$/;
// URI::MailTo::EMAIL_REGEXP と同じ
const STRICT_EMAIL =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const isBlank = (value: string | undefined) => !value || value.trim() === '';

export const validatePassword = (
  password: string | undefined,
  confirmation?: string
): string[] => {
  const errors: string[] = [];
  if (isBlank(password)) errors.push('パスワードを入力してください');
  if (confirmation !== undefined && confirmation !== (password ?? '')) {
    errors.push('パスワード（確認用）とパスワードの入力が一致しません');
  }
  if (!isBlank(password)) {
    const length = [...password!].length;
    if (length < 6) errors.push('パスワードは6文字以上で入力してください');
    if (length > 128) errors.push('パスワードは128文字以内で入力してください');
  }
  return errors;
};

const validateUser = (args: {
  name: string | undefined;
  email: string;
  emailTaken: boolean;
  passwordErrors: string[];
}): string[] => {
  const { name, email, emailTaken, passwordErrors } = args;
  const errors: string[] = [];
  if (!email) errors.push('Eメールを入力してください');
  else if (emailTaken) errors.push('Eメールはすでに存在します');
  else if (!DEVISE_EMAIL.test(email)) errors.push('Eメールは不正な値です');
  errors.push(...passwordErrors);
  if (isBlank(name)) errors.push('Nameを入力してください');
  if (emailTaken) errors.push('Eメールは既に登録されています');
  if (!STRICT_EMAIL.test(email) && !errors.includes('Eメールは不正な値です')) {
    errors.push('Eメールは不正な値です');
  }
  return errors;
};

const isEmailTaken = async (db: Db, email: string, exceptId?: number) => {
  const found = await db.query.users.findFirst({
    columns: { id: true },
    where: and(
      eq(users.email, email),
      isNull(users.deleted_at),
      exceptId === undefined ? undefined : ne(users.id, exceptId)
    ),
  });
  return found !== undefined;
};

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error &&
  (error.message.includes('UNIQUE constraint failed') ||
    isUniqueViolation(error.cause));

type Result = { ok: true; user: User } | { ok: false; errors: string[] };

/** 確認と保存の間に、同じメールアドレスが登録された場合も、重複のエラーとして返す */
const saveUser = async (save: () => Promise<User[]>): Promise<Result> => {
  try {
    const [user] = await save();
    return { ok: true, user };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return {
      ok: false,
      errors: ['Eメールはすでに存在します', 'Eメールは既に登録されています'],
    };
  }
};

// ── 登録・ログイン・変更・退会 ──

export type SignUpInput = {
  name?: string;
  email?: string;
  password?: string;
  password_confirmation?: string;
};

export const signUp = async (db: Db, input: SignUpInput): Promise<Result> => {
  const email = normalizeEmail(input.email);
  const errors = validateUser({
    name: input.name,
    email,
    emailTaken: email !== '' && (await isEmailTaken(db, email)),
    passwordErrors: validatePassword(
      input.password,
      input.password_confirmation
    ),
  });
  if (errors.length > 0) return { ok: false, errors };

  const encrypted = await hash(input.password!, BCRYPT_COST);
  return saveUser(() =>
    db
      .insert(users)
      .values({ name: input.name!, email, encrypted_password: encrypted })
      .returning()
  );
};

export const authenticate = async (
  db: Db,
  input: { email?: string; password?: string }
): Promise<User | null> => {
  const user = await findActiveUserByEmail(db, input.email);
  if (!user) return null;
  const matched = await compare(input.password ?? '', user.encrypted_password);
  return matched ? user : null;
};

export type UpdateInput = SignUpInput & { current_password?: string };

/** Devise の update_with_password と同じ。パスワードが空なら、パスワードは変えない */
export const updateProfile = async (
  db: Db,
  user: User,
  input: UpdateInput
): Promise<Result> => {
  const name = input.name ?? user.name;
  const email =
    input.email === undefined ? user.email : normalizeEmail(input.email);
  const changesPassword =
    !isBlank(input.password) || !isBlank(input.password_confirmation);

  const errors = validateUser({
    name,
    email,
    emailTaken: email !== '' && (await isEmailTaken(db, email, user.id)),
    passwordErrors: changesPassword
      ? validatePassword(input.password, input.password_confirmation)
      : [],
  });
  if (isBlank(input.current_password)) {
    errors.push('現在のパスワードを入力してください');
  } else if (
    !(await compare(input.current_password!, user.encrypted_password))
  ) {
    errors.push('現在のパスワードは不正な値です');
  }
  if (errors.length > 0) return { ok: false, errors };

  const password = changesPassword
    ? { encrypted_password: await hash(input.password!, BCRYPT_COST) }
    : {};
  return saveUser(() =>
    db
      .update(users)
      .set({ name, email, ...password })
      .where(eq(users.id, user.id))
      .returning()
  );
};

const randomHex = (bytes: number) =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('hex');

/** 退会。診断は残し、個人を特定できる情報を消す */
export const withdraw = async (db: Db, user: User) => {
  await db
    .update(users)
    .set({
      deleted_at: new Date().toISOString(),
      email: `deleted_${randomHex(8)}@example.com`,
      name: '********',
      // どのパスワードとも一致しない値にする
      encrypted_password: '',
      reset_password_token: null,
      reset_password_sent_at: null,
    })
    .where(eq(users.id, user.id));
};

// ── パスワードの再設定 ──

const digest = async (token: string) =>
  Buffer.from(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  ).toString('hex');

export const issueResetToken = async (db: Db, user: User) => {
  const token = randomHex(32);
  await db
    .update(users)
    .set({
      reset_password_token: await digest(token),
      reset_password_sent_at: new Date().toISOString(),
    })
    .where(eq(users.id, user.id));
  return token;
};

export const checkResetToken = async (
  user: User,
  token: string | undefined
): Promise<'valid' | 'invalid' | 'expired'> => {
  if (!token || !user.reset_password_token || !user.reset_password_sent_at) {
    return 'invalid';
  }
  if ((await digest(token)) !== user.reset_password_token) return 'invalid';
  const age = Date.now() - Date.parse(user.reset_password_sent_at);
  return age <= RESET_TOKEN_TTL_MS ? 'valid' : 'expired';
};

/** 使ったトークンは消す。同時に 2 回使われても、通るのは 1 回だけ */
export const resetPassword = async (db: Db, user: User, password: string) => {
  const updated = await db
    .update(users)
    .set({
      encrypted_password: await hash(password, BCRYPT_COST),
      reset_password_token: null,
      reset_password_sent_at: null,
    })
    .where(
      and(
        eq(users.id, user.id),
        eq(users.reset_password_token, user.reset_password_token ?? '')
      )
    )
    .returning({ id: users.id });
  return updated.length > 0;
};
