export type ImageType = 'image/jpeg' | 'image/png';

/** 診断画像の保存先。本番は R2、テストでは差し替える */
export interface ImageStore {
  put(key: string, body: Uint8Array, contentType: ImageType): Promise<void>;
  get(
    key: string
  ): Promise<{ body: ReadableStream | Uint8Array; contentType: string } | null>;
  delete(key: string): Promise<void>;
}

export const createR2ImageStore = (bucket: R2Bucket): ImageStore => ({
  async put(key, body, contentType) {
    await bucket.put(key, body, { httpMetadata: { contentType } });
  },
  async get(key) {
    const object = await bucket.get(key);
    if (!object) return null;
    return {
      body: object.body,
      contentType:
        object.httpMetadata?.contentType ?? 'application/octet-stream',
    };
  },
  async delete(key) {
    await bucket.delete(key);
  },
});

/** 申告された Content-Type ではなく、中身の先頭のバイトで形式を見分ける */
export const detectImageType = (body: Uint8Array): ImageType | null => {
  const startsWith = (bytes: number[]) =>
    bytes.every((byte, i) => body[i] === byte);
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  return null;
};

// ── 期限付きの URL ──
// 画像は <img> から読むので Authorization ヘッダーを付けられない。
// 代わりに、本人への応答にだけ、署名と期限の付いた URL を入れる。

const URL_TTL_SECONDS = 60 * 60;

const importKey = (secret: string) =>
  crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );

const payload = (diagnosisId: number, expires: number) =>
  new TextEncoder().encode(`${diagnosisId}:${expires}`);

export const signImageUrl = async (
  { origin, secret }: { origin: string; secret: string },
  diagnosisId: number
) => {
  // 期限を 1 時間ごとに丸めて、その間は同じ URL にする（ブラウザのキャッシュが効く）。
  // 有効なのは 1〜2 時間
  const hour = Math.floor(Date.now() / 1000 / URL_TTL_SECONDS);
  const expires = (hour + 2) * URL_TTL_SECONDS;
  const signature = await crypto.subtle.sign(
    'HMAC',
    await importKey(secret),
    payload(diagnosisId, expires)
  );
  const hex = Buffer.from(signature).toString('hex');
  return `${origin}/api/v1/images/${diagnosisId}?expires=${expires}&signature=${hex}`;
};

export const verifyImageUrl = async (
  secret: string,
  diagnosisId: number,
  expires: number,
  signature: string
) => {
  if (!(expires > Date.now() / 1000)) return false;
  return crypto.subtle.verify(
    'HMAC',
    await importKey(secret),
    Buffer.from(signature, 'hex'),
    payload(diagnosisId, expires)
  );
};
