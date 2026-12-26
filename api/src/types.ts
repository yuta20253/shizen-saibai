import type { Db } from './db/client';
import type { User } from './db/schema';
import type { ImageStore } from './lib/images';
import type { Mailer } from './lib/mail';
import type { WeedIdentifier } from './lib/openai';

export type Bindings = {
  DB: D1Database;
  IMAGES: R2Bucket;
  FRONTEND_URL: string;
  DIAGNOSIS_DAILY_LIMIT: string;
  /** wrangler secret put で入れる秘密の値 */
  JWT_SECRET: string;
  IMAGE_URL_SECRET: string;
  OPENAI_API_KEY: string;
  /** 手元の開発でだけ "true" にする（.dev.vars）。localhost でなければ無視する */
  LOCAL_DEV?: string;
};

/** 外部とつながる部分。テストでは差し替える */
export type Services = {
  db: Db;
  images: ImageStore;
  mailer: Mailer;
  identifyWeed: WeedIdentifier;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: Services & { user: User };
};
