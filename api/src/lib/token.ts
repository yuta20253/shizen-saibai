import type { Context } from 'hono';
import { sign, verify } from 'hono/jwt';
import { JwtTokenExpired } from 'hono/utils/jwt/types';
import type { AppEnv } from '../types';

const EXPIRES_IN_SECONDS = 24 * 60 * 60;

export const issueToken = (secret: string, userId: number) =>
  sign(
    {
      user_id: userId,
      exp: Math.floor(Date.now() / 1000) + EXPIRES_IN_SECONDS,
      jti: crypto.randomUUID(),
    },
    secret,
    'HS256'
  );

export type TokenResult =
  { ok: true; userId: number } | { ok: false; message: string };

/** Authorization ヘッダーのトークンを確かめる。利用者がいるかどうかは見ない */
export const readToken = async (c: Context<AppEnv>): Promise<TokenResult> => {
  const token = c.req.header('Authorization')?.trim().split(/\s+/).at(-1);
  if (!token) {
    return { ok: false, message: 'Authorizationヘッダーがありません' };
  }
  try {
    const { user_id: userId } = await verify(token, c.env.JWT_SECRET, 'HS256');
    if (typeof userId === 'number') return { ok: true, userId };
  } catch (error) {
    if (error instanceof JwtTokenExpired) {
      return { ok: false, message: 'トークンの有効期限が切れています' };
    }
  }
  return { ok: false, message: '無効なトークンです' };
};
