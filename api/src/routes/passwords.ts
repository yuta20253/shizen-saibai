import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { User } from '../db/schema';
import { ApiError } from '../lib/http-error';
import {
  MessageSchema,
  ResetPasswordBody,
  ResetRequestBody,
  VerifyTokenBody,
} from '../schemas';
import {
  checkResetToken,
  findActiveUserByEmail,
  issueResetToken,
  resetPassword,
  validatePassword,
} from '../services/users';
import type { AppEnv } from '../types';
import { json, jsonBody } from './helpers';

const sendResetMail = async (c: Context<AppEnv>, user: User) => {
  const token = await issueResetToken(c.var.db, user);
  const url = new URL('/password/new', c.env.FRONTEND_URL);
  url.searchParams.set('email', user.email);
  url.searchParams.set('token', token);
  await c.var.mailer.sendPasswordReset({ to: user.email, url: url.toString() });
};

const invalidToken = () => new ApiError(401, { message: '無効なトークンです' });

const requireResetUser = async (
  c: Context<AppEnv>,
  input: { email?: string; token?: string }
): Promise<User> => {
  const user = await findActiveUserByEmail(c.var.db, input.email);
  if (!user) throw new ApiError(404, { message: 'ユーザーが見つかりません。' });
  const state = await checkResetToken(user, input.token);
  if (state === 'invalid') throw invalidToken();
  if (state === 'expired') {
    throw new ApiError(401, { message: 'トークンの有効期限が切れています。' });
  }
  return user;
};

export const registerPasswordRoutes = (app: OpenAPIHono<AppEnv>) => {
  app.openapi(
    createRoute({
      method: 'post',
      path: '/password/reset/request',
      tags: ['PasswordResets'],
      summary: 'パスワード再設定メールの送信',
      description: '登録の有無を知られないように、いつも同じ応答を返す',
      request: jsonBody(ResetRequestBody),
      responses: { 200: json(MessageSchema, '受け付けた') },
    }),
    async (c) => {
      const { email } = c.req.valid('json');
      const user = await findActiveUserByEmail(c.var.db, email);
      if (user) {
        // 送信を待たずに返す。失敗しても応答は変えず、ログに残す
        c.executionCtx.waitUntil(
          sendResetMail(c, user).catch((error) =>
            console.error('再設定メールの送信に失敗', error)
          )
        );
      }
      const message =
        'ご入力のメールアドレス宛に、パスワード再設定用のリンクを送信しました。';
      return c.json({ message }, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/password/verify',
      tags: ['PasswordResets'],
      summary: '再設定トークンの確認',
      request: jsonBody(VerifyTokenBody),
      responses: {
        200: json(MessageSchema, '有効'),
        401: json(MessageSchema, '無効・期限切れ'),
        404: json(MessageSchema, '利用者がいない'),
      },
    }),
    async (c) => {
      await requireResetUser(c, c.req.valid('json'));
      return c.json({ message: 'トークンは有効です。' }, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/password/reset',
      tags: ['PasswordResets'],
      summary: 'パスワードの更新',
      request: jsonBody(ResetPasswordBody),
      responses: {
        200: json(MessageSchema, '更新成功'),
        401: json(MessageSchema, '無効・期限切れ'),
        404: json(MessageSchema, '利用者がいない'),
        422: json(MessageSchema, '入力に誤りがある'),
      },
    }),
    async (c) => {
      const input = c.req.valid('json');
      const user = await requireResetUser(c, input);
      if (!input.password?.trim() || !input.password_confirmation?.trim()) {
        const message = 'パスワードと確認用パスワードを入力してください。';
        return c.json({ message }, 422);
      }
      if (input.password !== input.password_confirmation) {
        return c.json({ message: 'パスワードが一致しません。' }, 422);
      }
      const errors = validatePassword(input.password);
      if (errors.length > 0) {
        return c.json({ message: errors.join(', ') }, 422);
      }
      if (!(await resetPassword(c.var.db, user, input.password))) {
        throw invalidToken();
      }
      return c.json({ message: 'パスワードを更新しました。' }, 200);
    }
  );
};
