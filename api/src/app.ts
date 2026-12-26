import { OpenAPIHono } from '@hono/zod-openapi';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { createDb } from './db/client';
import {
  ApiError,
  internalError,
  paramMissing,
  routeNotFound,
} from './lib/http-error';
import { createR2ImageStore } from './lib/images';
import { isLocalDev } from './lib/local-dev';
import { consoleMailer, unconfiguredMailer } from './lib/mail';
import { createWeedIdentifier } from './lib/openai';
import { registerDiagnosisRoutes } from './routes/diagnoses';
import { registerPasswordRoutes } from './routes/passwords';
import { registerUserRoutes } from './routes/users';
import type { AppEnv, Services } from './types';

const toApiError = (error: unknown) => {
  if (error instanceof ApiError) return error;
  // JSON として読めない本文など
  if (error instanceof HTTPException && error.status === 400) {
    return paramMissing();
  }
  console.error(error);
  return internalError();
};

/** テストでは services を差し替える */
export const createApp = (services: Partial<Services> = {}) => {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) throw paramMissing();
    },
  }).basePath('/api/v1');

  // 本番はフロントと同じオリジンなので CORS は要らない。手元の開発でだけ開ける。
  // フロントは Authorization レスポンスヘッダーを読むので、見えるようにする
  const localCors = cors({
    origin: (origin) => (/^http:\/\/localhost:\d+$/.test(origin) ? origin : ''),
    exposeHeaders: ['Authorization'],
  });
  app.use('*', (c, next) => (isLocalDev(c) ? localCors(c, next) : next()));

  app.use('*', async (c, next) => {
    c.set('db', services.db ?? createDb(c.env.DB));
    c.set('images', services.images ?? createR2ImageStore(c.env.IMAGES));
    c.set(
      'mailer',
      services.mailer ?? (isLocalDev(c) ? consoleMailer : unconfiguredMailer)
    );
    c.set(
      'identifyWeed',
      services.identifyWeed ?? createWeedIdentifier(c.env.OPENAI_API_KEY)
    );
    await next();
  });

  registerUserRoutes(app);
  registerPasswordRoutes(app);
  registerDiagnosisRoutes(app);

  // フロントの型付きクライアントはここから作る（frontend/scripts/ApiTypeGenerator.ts）
  app.openAPIRegistry.registerComponent('securitySchemes', 'bearer', {
    type: 'http',
    scheme: 'bearer',
  });
  app.doc('/openapi.json', {
    openapi: '3.0.0',
    info: { title: 'shizen-saibai API', version: '1.0' },
  });

  app.onError((error, c) => {
    const { body, status } = toApiError(error);
    return c.json(body, status);
  });
  app.notFound((c) => c.json(routeNotFound().body, 404));
  return app;
};
