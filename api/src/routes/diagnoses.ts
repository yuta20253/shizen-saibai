import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { ApiError, diagnosisNotFound, routeNotFound } from '../lib/http-error';
import { detectImageType, signImageUrl, verifyImageUrl } from '../lib/images';
import { InvalidResponseFormat, RateLimitExceeded } from '../lib/openai';
import { requireUser } from '../middleware/auth';
import {
  DiagnosisSchema,
  ErrorSchema,
  FeedbackBody,
  IdParam,
} from '../schemas';
import {
  buildDemo,
  consumeAttempt,
  createDiagnosis,
  createFeedback,
  deleteDiagnosis,
  findDiagnosis,
  findImageKey,
  listDiagnoses,
  WEED_NAMES,
} from '../services/diagnoses';
import type { AppEnv } from '../types';
import { bearer, json, jsonBody } from './helpers';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const signUrlFor = (c: Context<AppEnv>) => (id: number) =>
  signImageUrl(
    { origin: new URL(c.req.url).origin, secret: c.env.IMAGE_URL_SECRET },
    id
  );

const badImage = (error: string) => new ApiError(400, { error });

const readImage = async (c: Context<AppEnv>) => {
  const file = await c.req
    .parseBody()
    .then((body) => body.image)
    .catch(() => undefined);
  if (!(file instanceof File) || file.size === 0) {
    throw badImage('画像が選択されていません');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw badImage('ファイルサイズが大きすぎます');
  }
  const image = new Uint8Array(await file.arrayBuffer());
  const contentType = detectImageType(image);
  if (!contentType) throw badImage('ファイル形式が不正です');
  return { image, contentType };
};

/** フロントは HTTP のステータスで表示を変えているので、Rails と同じ番号にする */
const toDiagnosisError = (error: unknown) => {
  if (error instanceof RateLimitExceeded) {
    return new ApiError(429, { error: 'OpenAIの利用制限を超えました' });
  }
  if (error instanceof InvalidResponseFormat) {
    return new ApiError(400, { error: 'OpenAIの応答が不正です' });
  }
  return new ApiError(500, { error: '画像の判定に失敗しました' });
};

export const registerDiagnosisRoutes = (app: OpenAPIHono<AppEnv>) => {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/demo_diagnosis',
      tags: ['Diagnoses'],
      summary: 'サンプル診断（未ログイン向け）',
      responses: { 200: json(DiagnosisSchema, 'サンプル') },
    }),
    async (c) => {
      const demo = await buildDemo(c.var.db);
      c.header('Cache-Control', 'max-age=3600, public');
      return c.json(demo, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/diagnosis',
      tags: ['Diagnoses'],
      summary: '画像から雑草を判定し、育てやすい野菜を提案する',
      description:
        'multipart/form-data の image に、JPEG か PNG（5MB まで）を入れる',
      security: bearer,
      middleware: [requireUser] as const,
      responses: {
        200: json(z.object({ id: z.number().int() }), '診断の ID'),
        400: json(ErrorSchema, '画像か、判定の応答が正しくない'),
        401: json(ErrorSchema, '未認証'),
        429: json(ErrorSchema, '回数の上限を超えた'),
        500: json(ErrorSchema, '判定に失敗した'),
      },
    }),
    async (c) => {
      const { db, images, identifyWeed, user } = c.var;
      const { image, contentType } = await readImage(c);

      const limit = Number(c.env.DIAGNOSIS_DAILY_LIMIT);
      if (!Number.isInteger(limit)) {
        throw new Error('DIAGNOSIS_DAILY_LIMIT が整数ではありません');
      }
      if (!(await consumeAttempt(db, user.id, limit))) {
        const error = `診断できるのは24時間に${limit}回までです`;
        return c.json({ error }, 429);
      }

      const weedName = await identifyWeed({
        image,
        contentType,
        weedNames: WEED_NAMES,
      }).catch((error: unknown) => {
        console.error('雑草の判定に失敗', error);
        throw toDiagnosisError(error);
      });
      const id = await createDiagnosis(db, images, {
        userId: user.id,
        weedName,
        image,
        contentType,
      });
      return c.json({ id }, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/histories',
      tags: ['Histories'],
      summary: '診断履歴の一覧（新しい順）',
      security: bearer,
      middleware: [requireUser] as const,
      responses: {
        200: json(z.array(DiagnosisSchema), '診断履歴'),
        401: json(ErrorSchema, '未認証'),
      },
    }),
    async (c) =>
      c.json(await listDiagnoses(c.var.db, c.var.user.id, signUrlFor(c)), 200)
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/histories/{id}',
      tags: ['Histories'],
      summary: '診断結果の詳細',
      security: bearer,
      middleware: [requireUser] as const,
      request: { params: IdParam },
      responses: {
        200: json(DiagnosisSchema, '診断結果'),
        401: json(ErrorSchema, '未認証'),
        404: json(ErrorSchema, '見つからない（他人の診断を含む）'),
      },
    }),
    async (c) => {
      const id = Number(c.req.valid('param').id);
      const { db, user } = c.var;
      const diagnosis = await findDiagnosis(db, user.id, id, signUrlFor(c));
      if (!diagnosis) throw diagnosisNotFound();
      return c.json(diagnosis, 200);
    }
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/histories/{id}',
      tags: ['Histories'],
      summary: '診断結果の削除',
      security: bearer,
      middleware: [requireUser] as const,
      request: { params: IdParam },
      responses: {
        204: { description: '削除した' },
        401: json(ErrorSchema, '未認証'),
        404: json(ErrorSchema, '見つからない（他人の診断を含む）'),
      },
    }),
    async (c) => {
      const id = Number(c.req.valid('param').id);
      const { db, images, user } = c.var;
      if (!(await deleteDiagnosis(db, images, user.id, id))) {
        throw diagnosisNotFound();
      }
      return c.body(null, 204);
    }
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/feedbacks',
      tags: ['Feedbacks'],
      summary: '診断結果へのフィードバック',
      security: bearer,
      middleware: [requireUser] as const,
      request: jsonBody(FeedbackBody),
      responses: {
        201: json(z.object({ ok: z.literal(true) }), '受け付けた'),
        401: json(ErrorSchema, '未認証'),
        404: json(ErrorSchema, '見つからない（他人の診断を含む）'),
        422: json(ErrorSchema, '入力に誤りがある'),
      },
    }),
    async (c) => {
      const { feedback } = c.req.valid('json');
      const result = await createFeedback(c.var.db, c.var.user.id, feedback);
      if (result === 'not_found') throw diagnosisNotFound();
      if (result !== 'created') {
        return c.json({ error: result.errors.join(', ') }, 422);
      }
      return c.json({ ok: true as const }, 201);
    }
  );

  // 署名の付いた URL（履歴の image_url）でだけ開ける。OpenAPI には載せない
  app.get('/images/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const { expires, signature } = c.req.query();
    const valid = await verifyImageUrl(
      c.env.IMAGE_URL_SECRET,
      id,
      Number(expires),
      signature ?? ''
    );
    const key = valid ? await findImageKey(c.var.db, id) : null;
    const image = key ? await c.var.images.get(key) : null;
    if (!image) throw routeNotFound();
    return c.body(image.body as ReadableStream, 200, {
      'Content-Type': image.contentType,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
  });
};
