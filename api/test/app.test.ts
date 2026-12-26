import { beforeEach, describe, expect, it } from 'vitest';
import { setup, type Context } from './helpers/app';

let t: Context;
beforeEach(async () => {
  t = await setup();
});

describe('CORS', () => {
  const headers = { Origin: 'http://localhost:3000' };
  const LOCAL = 'http://localhost:8888/api/v1/demo_diagnosis';

  it('手元の開発では、Authorization ヘッダーを読めるようにする', async () => {
    const res = await t.request('GET', LOCAL, {
      headers,
      env: { LOCAL_DEV: 'true' },
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(headers.Origin);
    expect(res.headers.get('Access-Control-Expose-Headers')).toBe(
      'Authorization'
    );
  });

  it('本番では開けない（LOCAL_DEV を誤って入れても）', async () => {
    const res = await t.request('GET', '/demo_diagnosis', {
      headers,
      env: { LOCAL_DEV: 'true' },
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('OpenAPI', () => {
  it('15 本のエンドポイントがすべて載っている', async () => {
    const res = await t.request('GET', '/openapi.json');
    const { paths } = (await res.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const operations = Object.entries(paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`)
    );
    expect(operations.sort()).toEqual(
      [
        'POST /api/v1/login',
        'DELETE /api/v1/logout',
        'POST /api/v1/user',
        'DELETE /api/v1/user',
        'GET /api/v1/profile',
        'PATCH /api/v1/profile',
        'POST /api/v1/diagnosis',
        'GET /api/v1/demo_diagnosis',
        'GET /api/v1/histories',
        'GET /api/v1/histories/{id}',
        'DELETE /api/v1/histories/{id}',
        'POST /api/v1/feedbacks',
        'POST /api/v1/password/reset/request',
        'POST /api/v1/password/verify',
        'PATCH /api/v1/password/reset',
      ].sort()
    );
  });

  it('無いパスは JSON の 404', async () => {
    const res = await t.request('GET', '/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'not_found' });
  });
});
