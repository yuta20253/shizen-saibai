import type { ContentfulStatusCode } from 'hono/utils/http-status';

/**
 * 決まった本文を返して処理を終えるためのエラー。
 * Rails の API はコントローラごとに本文の形が違う（{ error } / { message } など）ので、
 * 本文をそのまま持たせる。
 */
export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly body: Record<string, unknown>
  ) {
    super(JSON.stringify(body));
  }
}

const common = (status: ContentfulStatusCode, code: string, message: string) =>
  new ApiError(status, { status: 'error', code, message });

export const paramMissing = () =>
  common(400, 'bad_request', 'リクエストに必要なパラメータが不足しています。');

export const routeNotFound = () =>
  common(404, 'not_found', '対象のデータが見つかりません');

export const internalError = () =>
  common(500, 'internal_server_error', 'サーバー内部でエラーが発生しました');

export const diagnosisNotFound = () =>
  new ApiError(404, { error: '診断結果が見つかりません。' });
