/* eslint-disable */
/* tslint:disable */
// @ts-nocheck
/*
 * ---------------------------------------------------------------
 * ## THIS FILE WAS GENERATED VIA SWAGGER-TYPESCRIPT-API        ##
 * ##                                                           ##
 * ## AUTHOR: acacode                                           ##
 * ## SOURCE: https://github.com/acacode/swagger-typescript-api ##
 * ---------------------------------------------------------------
 */

export interface User {
  /** @example 1 */
  id: number;
  /** @example "user@example.com" */
  email: string;
  /** @example "ユーザー太朗" */
  name: string;
  /** @example 0 */
  role: number;
}

export interface Diagnosis {
  id: number | null;
  /** @example "2026-12-26T06:34:17Z" */
  diagnosed_at: string;
  image_url: string;
  weed_name: string;
  weed_description: string;
  soil_type: number;
  soil_drainage: string;
  soil_fertility: string;
  soil_description: string;
  recommended_vegetable: string;
  vegetable_difficulty: string;
  vegetable_season: string[];
  vegetable_description: string;
  vegetable_image_url: string;
  result: string;
}

export type QueryParamsType = Record<string | number, any>;
export type ResponseFormat = keyof Omit<Body, 'body' | 'bodyUsed'>;

export interface FullRequestParams extends Omit<RequestInit, 'body'> {
  /** set parameter to `true` for call `securityWorker` for this request */
  secure?: boolean;
  /** request path */
  path: string;
  /** content type of request body */
  type?: ContentType;
  /** query params */
  query?: QueryParamsType;
  /** format of response (i.e. response.json() -> format: "json") */
  format?: ResponseFormat;
  /** request body */
  body?: unknown;
  /** base url */
  baseUrl?: string;
  /** request cancellation token */
  cancelToken?: CancelToken;
}

export type RequestParams = Omit<FullRequestParams, 'body' | 'method' | 'query' | 'path'>;

export interface ApiConfig<SecurityDataType = unknown> {
  baseUrl?: string;
  baseApiParams?: Omit<RequestParams, 'baseUrl' | 'cancelToken' | 'signal'>;
  securityWorker?: (
    securityData: SecurityDataType | null
  ) => Promise<RequestParams | void> | RequestParams | void;
  customFetch?: typeof fetch;
}

export interface HttpResponse<D extends unknown, E extends unknown = unknown> extends Response {
  data: D;
  error: E;
}

type CancelToken = Symbol | string | number;

export enum ContentType {
  Json = 'application/json',
  JsonApi = 'application/vnd.api+json',
  FormData = 'multipart/form-data',
  UrlEncoded = 'application/x-www-form-urlencoded',
  Text = 'text/plain',
}

export class HttpClient<SecurityDataType = unknown> {
  public baseUrl: string = '';
  private securityData: SecurityDataType | null = null;
  private securityWorker?: ApiConfig<SecurityDataType>['securityWorker'];
  private abortControllers = new Map<CancelToken, AbortController>();
  private customFetch = (...fetchParams: Parameters<typeof fetch>) => fetch(...fetchParams);

  private baseApiParams: RequestParams = {
    credentials: 'same-origin',
    headers: {},
    redirect: 'follow',
    referrerPolicy: 'no-referrer',
  };

  constructor(apiConfig: ApiConfig<SecurityDataType> = {}) {
    Object.assign(this, apiConfig);
  }

  public setSecurityData = (data: SecurityDataType | null) => {
    this.securityData = data;
  };

  protected encodeQueryParam(key: string, value: any) {
    const encodedKey = encodeURIComponent(key);
    return `${encodedKey}=${encodeURIComponent(typeof value === 'number' ? value : `${value}`)}`;
  }

  protected addQueryParam(query: QueryParamsType, key: string) {
    return this.encodeQueryParam(key, query[key]);
  }

  protected addArrayQueryParam(query: QueryParamsType, key: string) {
    const value = query[key];
    return value.map((v: any) => this.encodeQueryParam(key, v)).join('&');
  }

  protected toQueryString(rawQuery?: QueryParamsType): string {
    const query = rawQuery || {};
    const keys = Object.keys(query).filter(key => 'undefined' !== typeof query[key]);
    return keys
      .map(key =>
        Array.isArray(query[key])
          ? this.addArrayQueryParam(query, key)
          : this.addQueryParam(query, key)
      )
      .join('&');
  }

  protected addQueryParams(rawQuery?: QueryParamsType): string {
    const queryString = this.toQueryString(rawQuery);
    return queryString ? `?${queryString}` : '';
  }

  private contentFormatters: Record<ContentType, (input: any) => any> = {
    [ContentType.Json]: (input: any) =>
      input !== null && (typeof input === 'object' || typeof input === 'string')
        ? JSON.stringify(input)
        : input,
    [ContentType.JsonApi]: (input: any) =>
      input !== null && (typeof input === 'object' || typeof input === 'string')
        ? JSON.stringify(input)
        : input,
    [ContentType.Text]: (input: any) =>
      input !== null && typeof input !== 'string' ? JSON.stringify(input) : input,
    [ContentType.FormData]: (input: any) =>
      Object.keys(input || {}).reduce((formData, key) => {
        const property = input[key];
        formData.append(
          key,
          property instanceof Blob
            ? property
            : typeof property === 'object' && property !== null
              ? JSON.stringify(property)
              : `${property}`
        );
        return formData;
      }, new FormData()),
    [ContentType.UrlEncoded]: (input: any) => this.toQueryString(input),
  };

  protected mergeRequestParams(params1: RequestParams, params2?: RequestParams): RequestParams {
    return {
      ...this.baseApiParams,
      ...params1,
      ...(params2 || {}),
      headers: {
        ...(this.baseApiParams.headers || {}),
        ...(params1.headers || {}),
        ...((params2 && params2.headers) || {}),
      },
    };
  }

  protected createAbortSignal = (cancelToken: CancelToken): AbortSignal | undefined => {
    if (this.abortControllers.has(cancelToken)) {
      const abortController = this.abortControllers.get(cancelToken);
      if (abortController) {
        return abortController.signal;
      }
      return void 0;
    }

    const abortController = new AbortController();
    this.abortControllers.set(cancelToken, abortController);
    return abortController.signal;
  };

  public abortRequest = (cancelToken: CancelToken) => {
    const abortController = this.abortControllers.get(cancelToken);

    if (abortController) {
      abortController.abort();
      this.abortControllers.delete(cancelToken);
    }
  };

  public request = async <T = any, E = any>({
    body,
    secure,
    path,
    type,
    query,
    format,
    baseUrl,
    cancelToken,
    ...params
  }: FullRequestParams): Promise<HttpResponse<T, E>> => {
    const secureParams =
      ((typeof secure === 'boolean' ? secure : this.baseApiParams.secure) &&
        this.securityWorker &&
        (await this.securityWorker(this.securityData))) ||
      {};
    const requestParams = this.mergeRequestParams(params, secureParams);
    const queryString = query && this.toQueryString(query);
    const payloadFormatter = this.contentFormatters[type || ContentType.Json];
    const responseFormat = format || requestParams.format;

    return this.customFetch(
      `${baseUrl || this.baseUrl || ''}${path}${queryString ? `?${queryString}` : ''}`,
      {
        ...requestParams,
        headers: {
          ...(requestParams.headers || {}),
          ...(type && type !== ContentType.FormData ? { 'Content-Type': type } : {}),
        },
        signal: (cancelToken ? this.createAbortSignal(cancelToken) : requestParams.signal) || null,
        body: typeof body === 'undefined' || body === null ? null : payloadFormatter(body),
      }
    ).then(async response => {
      const r = response.clone() as HttpResponse<T, E>;
      r.data = null as unknown as T;
      r.error = null as unknown as E;

      const data = !responseFormat
        ? r
        : await response[responseFormat]()
            .then(data => {
              if (r.ok) {
                r.data = data;
              } else {
                r.error = data;
              }
              return r;
            })
            .catch(e => {
              r.error = e;
              return r;
            });

      if (cancelToken) {
        this.abortControllers.delete(cancelToken);
      }

      if (!response.ok) throw data;
      return data;
    });
  };
}

/**
 * @title shizen-saibai API
 * @version 1.0
 */
export class Api<SecurityDataType extends unknown> extends HttpClient<SecurityDataType> {
  api = {
    /**
     * No description
     *
     * @tags Users
     * @name V1LoginCreate
     * @summary ログイン
     * @request POST:/api/v1/login
     */
    v1LoginCreate: (
      data: {
        user: {
          /** @example "test@example.com" */
          email?: string;
          /** @example "password123" */
          password?: string;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          status: number;
          message: string;
          token: string;
          user: User;
        },
        {
          status: number;
          message: string;
        }
      >({
        path: `/api/v1/login`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description トークンが正しいかを確かめるだけで、無効にはしない（フロントがトークンを捨てる）
     *
     * @tags Users
     * @name V1LogoutDelete
     * @summary ログアウト
     * @request DELETE:/api/v1/logout
     * @secure
     */
    v1LogoutDelete: (params: RequestParams = {}) =>
      this.request<
        {
          status: number;
          message: string;
        },
        {
          status: number;
          message: string;
        }
      >({
        path: `/api/v1/logout`,
        method: 'DELETE',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Users
     * @name V1UserCreate
     * @summary 新規登録
     * @request POST:/api/v1/user
     */
    v1UserCreate: (
      data: {
        user: {
          /** @example "test@example.com" */
          email?: string;
          /** @example "password123" */
          password?: string;
          /** @example "password123" */
          password_confirmation?: string;
          /** @example "test" */
          name?: string;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          status: number;
          message: string;
          token: string;
          user: {
            /** @example 1 */
            id: number;
            /** @example "user@example.com" */
            email: string;
            /** @example "ユーザー太朗" */
            name: string;
          };
        },
        {
          status: number;
          message: string;
          errors: string[];
        }
      >({
        path: `/api/v1/user`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Users
     * @name V1UserDelete
     * @summary 退会
     * @request DELETE:/api/v1/user
     * @secure
     */
    v1UserDelete: (params: RequestParams = {}) =>
      this.request<
        {
          status: number;
          message: string;
        },
        {
          status: number;
          message: string;
        }
      >({
        path: `/api/v1/user`,
        method: 'DELETE',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Profile
     * @name V1ProfileList
     * @summary プロフィール取得
     * @request GET:/api/v1/profile
     * @secure
     */
    v1ProfileList: (params: RequestParams = {}) =>
      this.request<
        User,
        {
          error: string;
        }
      >({
        path: `/api/v1/profile`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description current_password が必要。password が空なら変えない
     *
     * @tags Profile
     * @name V1ProfilePartialUpdate
     * @summary プロフィール更新
     * @request PATCH:/api/v1/profile
     * @secure
     */
    v1ProfilePartialUpdate: (
      data: {
        user: {
          /** @example "新しいユーザー名" */
          name?: string;
          /** @example "new@example.com" */
          email?: string;
          /** @example "new_password_123" */
          password?: string;
          /** @example "new_password_123" */
          password_confirmation?: string;
          /** @example "current_password_123" */
          current_password?: string;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          message: string;
          user: User;
        },
        | {
            error: string;
          }
        | {
            errors: string[];
          }
      >({
        path: `/api/v1/profile`,
        method: 'PATCH',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description 登録の有無を知られないように、いつも同じ応答を返す
     *
     * @tags PasswordResets
     * @name V1PasswordResetRequestCreate
     * @summary パスワード再設定メールの送信
     * @request POST:/api/v1/password/reset/request
     */
    v1PasswordResetRequestCreate: (
      data: {
        /** @example "user@example.com" */
        email?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          message: string;
        },
        any
      >({
        path: `/api/v1/password/reset/request`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags PasswordResets
     * @name V1PasswordVerifyCreate
     * @summary 再設定トークンの確認
     * @request POST:/api/v1/password/verify
     */
    v1PasswordVerifyCreate: (
      data: {
        /** @example "user@example.com" */
        email?: string;
        /** @example "abc123reset_token_here" */
        token?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          message: string;
        },
        {
          message: string;
        }
      >({
        path: `/api/v1/password/verify`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags PasswordResets
     * @name V1PasswordResetPartialUpdate
     * @summary パスワードの更新
     * @request PATCH:/api/v1/password/reset
     */
    v1PasswordResetPartialUpdate: (
      data: {
        /** @example "user@example.com" */
        email?: string;
        /** @example "abc123reset_token_here" */
        token?: string;
        /** @example "password123" */
        password?: string;
        /** @example "password123" */
        password_confirmation?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          message: string;
        },
        {
          message: string;
        }
      >({
        path: `/api/v1/password/reset`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Diagnoses
     * @name V1DemoDiagnosisList
     * @summary サンプル診断（未ログイン向け）
     * @request GET:/api/v1/demo_diagnosis
     */
    v1DemoDiagnosisList: (params: RequestParams = {}) =>
      this.request<Diagnosis, any>({
        path: `/api/v1/demo_diagnosis`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description multipart/form-data の image に、JPEG か PNG（5MB まで）を入れる
     *
     * @tags Diagnoses
     * @name V1DiagnosisCreate
     * @summary 画像から雑草を判定し、育てやすい野菜を提案する
     * @request POST:/api/v1/diagnosis
     * @secure
     */
    v1DiagnosisCreate: (params: RequestParams = {}) =>
      this.request<
        {
          id: number;
        },
        {
          error: string;
        }
      >({
        path: `/api/v1/diagnosis`,
        method: 'POST',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Histories
     * @name V1HistoriesList
     * @summary 診断履歴の一覧（新しい順）
     * @request GET:/api/v1/histories
     * @secure
     */
    v1HistoriesList: (params: RequestParams = {}) =>
      this.request<
        Diagnosis[],
        {
          error: string;
        }
      >({
        path: `/api/v1/histories`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Histories
     * @name V1HistoriesDetail
     * @summary 診断結果の詳細
     * @request GET:/api/v1/histories/{id}
     * @secure
     */
    v1HistoriesDetail: (id: string, params: RequestParams = {}) =>
      this.request<
        Diagnosis,
        {
          error: string;
        }
      >({
        path: `/api/v1/histories/${id}`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Histories
     * @name V1HistoriesDelete
     * @summary 診断結果の削除
     * @request DELETE:/api/v1/histories/{id}
     * @secure
     */
    v1HistoriesDelete: (id: string, params: RequestParams = {}) =>
      this.request<
        void,
        {
          error: string;
        }
      >({
        path: `/api/v1/histories/${id}`,
        method: 'DELETE',
        secure: true,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Feedbacks
     * @name V1FeedbacksCreate
     * @summary 診断結果へのフィードバック
     * @request POST:/api/v1/feedbacks
     * @secure
     */
    v1FeedbacksCreate: (
      data: {
        feedback: {
          diagnosis_id?: number | string;
          rating?: number | string;
          /** @example "わかりやすかった" */
          feedback_text?: string;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          ok: true;
        },
        {
          error: string;
        }
      >({
        path: `/api/v1/feedbacks`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
}
