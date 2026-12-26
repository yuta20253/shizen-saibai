import { createMiddleware } from 'hono/factory';
import { ApiError } from '../lib/http-error';
import { readToken } from '../lib/token';
import { findActiveUser } from '../services/users';
import type { AppEnv } from '../types';

/** ログインしている利用者だけを通す。退会した人のトークンは拒否する */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const token = await readToken(c);
  if (!token.ok) throw new ApiError(401, { error: token.message });
  const user = await findActiveUser(c.var.db, token.userId);
  if (!user) throw new ApiError(401, { error: '無効なトークンです' });
  c.set('user', user);
  await next();
});
