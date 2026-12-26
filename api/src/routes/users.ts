import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { User } from '../db/schema';
import { issueToken, readToken } from '../lib/token';
import { requireUser } from '../middleware/auth';
import {
  ErrorSchema,
  ErrorsSchema,
  LoginBody,
  SignUpBody,
  StatusMessageSchema,
  UpdateProfileBody,
  UserSchema,
} from '../schemas';
import {
  authenticate,
  findActiveUser,
  signUp,
  updateProfile,
  withdraw,
} from '../services/users';
import type { AppEnv } from '../types';
import { bearer, json, jsonBody } from './helpers';

const publicUser = ({ id, email, name, role }: User) => ({
  id,
  email,
  name,
  role,
});

/** トークンは本文にも入れるが、フロントは Authorization ヘッダーから読む */
const respondWithToken = async (c: Context<AppEnv>, user: User) => {
  const token = await issueToken(c.env.JWT_SECRET, user.id);
  c.header('Authorization', `Bearer ${token}`);
  return token;
};

export const registerUserRoutes = (app: OpenAPIHono<AppEnv>) => {
  app.openapi(
    createRoute({
      method: 'post',
      path: '/login',
      tags: ['Users'],
      summary: 'ログイン',
      request: jsonBody(LoginBody),
      responses: {
        200: json(
          StatusMessageSchema.extend({ token: z.string(), user: UserSchema }),
          'ログイン成功'
        ),
        401: json(StatusMessageSchema, 'メールアドレスかパスワードが違う'),
      },
    }),
    async (c) => {
      const user = await authenticate(c.var.db, c.req.valid('json').user);
      if (!user) {
        const message = 'メールアドレスか、パスワードが不正です';
        return c.json({ status: 401, message }, 401);
      }
      const token = await respondWithToken(c, user);
      return c.json(
        {
          status: 200,
          message: 'ログインに成功しました',
          token,
          user: publicUser(user),
        },
        200
      );
    }
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/logout',
      tags: ['Users'],
      summary: 'ログアウト',
      description:
        'トークンが正しいかを確かめるだけで、無効にはしない（フロントがトークンを捨てる）',
      security: bearer,
      responses: {
        200: json(StatusMessageSchema, 'ログアウト成功'),
        401: json(StatusMessageSchema, 'トークンが無い・正しくない'),
      },
    }),
    async (c) => {
      const token = await readToken(c);
      if (!token.ok)
        return c.json({ status: 401, message: token.message }, 401);
      return c.json({ status: 200, message: 'ログアウトに成功しました' }, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/user',
      tags: ['Users'],
      summary: '新規登録',
      request: jsonBody(SignUpBody),
      responses: {
        200: json(
          StatusMessageSchema.extend({
            token: z.string(),
            user: UserSchema.omit({ role: true }),
          }),
          '登録成功'
        ),
        422: json(
          StatusMessageSchema.extend(ErrorsSchema.shape),
          '入力に誤りがある'
        ),
      },
    }),
    async (c) => {
      const result = await signUp(c.var.db, c.req.valid('json').user);
      if (!result.ok) {
        const message = 'サインアップに失敗しました';
        return c.json({ status: 422, message, errors: result.errors }, 422);
      }
      const { id, email, name } = result.user;
      const token = await respondWithToken(c, result.user);
      return c.json(
        {
          status: 200,
          message: 'サインアップに成功しました',
          token,
          user: { id, email, name },
        },
        200
      );
    }
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/user',
      tags: ['Users'],
      summary: '退会',
      security: bearer,
      responses: {
        200: json(StatusMessageSchema, '退会成功'),
        401: json(StatusMessageSchema, 'トークンが無い・正しくない'),
      },
    }),
    async (c) => {
      const token = await readToken(c);
      if (!token.ok)
        return c.json({ status: 401, message: token.message }, 401);
      const user = await findActiveUser(c.var.db, token.userId);
      if (!user) {
        const message = 'ユーザーが見つかりません';
        return c.json({ status: 401, message }, 401);
      }
      await withdraw(c.var.db, user);
      // 本文の status が 401 なのは Rails のときのまま（HTTP のステータスは 200）
      return c.json({ status: 401, message: '退会処理が完了しました' }, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/profile',
      tags: ['Profile'],
      summary: 'プロフィール取得',
      security: bearer,
      middleware: [requireUser] as const,
      responses: {
        200: json(UserSchema, 'ログイン中の利用者'),
        401: json(ErrorSchema, '未認証'),
      },
    }),
    (c) => c.json(publicUser(c.var.user), 200)
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/profile',
      tags: ['Profile'],
      summary: 'プロフィール更新',
      description: 'current_password が必要。password が空なら変えない',
      security: bearer,
      middleware: [requireUser] as const,
      request: jsonBody(UpdateProfileBody),
      responses: {
        200: json(
          z.object({ message: z.string(), user: UserSchema }),
          '更新成功'
        ),
        401: json(ErrorSchema, '未認証'),
        422: json(ErrorsSchema, '入力に誤りがある'),
      },
    }),
    async (c) => {
      const input = c.req.valid('json').user;
      const result = await updateProfile(c.var.db, c.var.user, input);
      if (!result.ok) return c.json({ errors: result.errors }, 422);
      return c.json(
        {
          message: '個人情報を更新しました！',
          user: publicUser(result.user),
        },
        200
      );
    }
  );
};
