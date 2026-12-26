import { createClient } from '@libsql/client';
import { hashSync } from 'bcryptjs';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import { createApp } from '../../src/app';
import type { Db } from '../../src/db/client';
import * as schema from '../../src/db/schema';
import type { ImageStore } from '../../src/lib/images';
import type { Mailer } from '../../src/lib/mail';
import type { WeedIdentifier } from '../../src/lib/openai';
import { issueToken } from '../../src/lib/token';

const root = path.resolve(__dirname, '../..');

/** メモリ上の SQLite に、本番の D1 と同じ migration と初期データを流す */
const createTestDb = async (): Promise<Db> => {
  const client = createClient({ url: ':memory:' });
  // D1 と同じく外部キー制約を有効にする
  await client.execute('PRAGMA foreign_keys = ON');
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.join(root, 'drizzle') });
  await client.executeMultiple(
    readFileSync(path.join(root, 'seed/seed.sql'), 'utf8')
  );
  return db as unknown as Db;
};

const createFakeImages = () => {
  const files = new Map<string, { body: Uint8Array; contentType: string }>();
  const store: ImageStore = {
    async put(key, body, contentType) {
      files.set(key, { body, contentType });
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async delete(key) {
      files.delete(key);
    },
  };
  return { store, files };
};

export const env = {
  JWT_SECRET: 'test-jwt-secret',
  IMAGE_URL_SECRET: 'test-image-secret',
  FRONTEND_URL: 'https://zasso-lens.com',
  DIAGNOSIS_DAILY_LIMIT: '3',
};

export const PASSWORD = 'password123';
// テストを速くするため、コストを下げたハッシュを使う
const PASSWORD_HASH = hashSync(PASSWORD, 4);

type RequestOptions = {
  token?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  env?: Record<string, string>;
};

export const setup = async () => {
  const db = await createTestDb();
  const images = createFakeImages();
  const sendPasswordReset = vi.fn<Mailer['sendPasswordReset']>(async () => {});
  const identifyWeed = vi.fn<WeedIdentifier>(async () => 'ユウゲショウ');
  const app = createApp({
    db,
    images: images.store,
    mailer: { sendPasswordReset },
    identifyWeed,
  });

  const request = async (
    method: string,
    url: string,
    options: RequestOptions = {}
  ) => {
    const headers: Record<string, string> = { ...options.headers };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const waiting: Promise<unknown>[] = [];
    const response = await app.request(
      url.startsWith('http') ? url : `https://zasso-lens.com/api/v1${url}`,
      {
        method,
        headers,
        body:
          options.json === undefined
            ? options.body
            : JSON.stringify(options.json),
      },
      { ...env, ...options.env },
      {
        waitUntil: (promise: Promise<unknown>) => void waiting.push(promise),
        passThroughOnException: () => {},
        props: {},
      } as unknown as ExecutionContext
    );
    await Promise.all(waiting);
    return response;
  };

  const createUser = async (email = 'user@example.com', name = '太郎') => {
    const [user] = await db
      .insert(schema.users)
      .values({ name, email, encrypted_password: PASSWORD_HASH })
      .returning();
    return { user, token: await issueToken(env.JWT_SECRET, user.id) };
  };

  const upload = (token: string, bytes: Uint8Array = JPEG) => {
    const body = new FormData();
    body.append('image', new File([Buffer.from(bytes)], 'weed.jpg'));
    return request('POST', '/diagnosis', { token, body });
  };

  return {
    app,
    db,
    images,
    sendPasswordReset,
    identifyWeed,
    request,
    createUser,
    upload,
  };
};

export type Context = Awaited<ReturnType<typeof setup>>;

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
