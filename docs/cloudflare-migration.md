# Rails API の Hono 移行計画

本番（`zasso-lens.com`）を、さくらの VM から Cloudflare に移します。その第一歩として、Rails の API を [Hono](https://hono.dev/) に書き直します。

| | 内容 | 担当 |
| --- | --- | --- |
| **フェーズ 1（この計画の中心）** | Rails API を Hono に書き直し、手元でフロントとつないで動かす | `yuta20253` |
| フェーズ 2 | Cloudflare に出し、データを移して切り替える | `centerRyo` と `yuta20253` |

フェーズ 1 は手元だけで進められます。Cloudflare のアカウントは要りません。本番は、フェーズ 2 で切り替えるまで Rails のまま動きます。

手本は、同じ構成で移行を終えた [new-ohgetsu](https://github.com/centerRyo/new-ohgetsu) です。迷ったら [`api/`](https://github.com/centerRyo/new-ohgetsu/tree/main/api) の書き方に合わせてください。

## 1. 構成

| 今 | 移行後 |
| --- | --- |
| Rails 7.1 | Hono（Cloudflare Workers） |
| Active Record・MySQL 8 | Drizzle・D1（SQLite） |
| rswag | `@hono/zod-openapi`（コードから OpenAPI を作る） |
| Active Storage（コンテナ内のディスク） | R2（非公開） |
| Devise・devise-jwt | `bcryptjs`・`hono/jwt` |
| ruby-openai | `fetch` で OpenAI の API を呼ぶ |
| RSpec・RuboCop | Vitest・ESLint・Prettier |
| Next.js（Docker） | フェーズ 2 で Workers（OpenNext） |

`api/` には、今は使っていない FastAPI があります。これを消して、Hono の API を置きます。

```
api/
├── drizzle/              migration（自動生成）
├── seed/                 雑草・土壌・野菜の初期データ
├── src/
│   ├── app.ts            createApp()。テストで DB などを差し替えられる形にする
│   ├── index.ts
│   ├── db/schema.ts
│   ├── data/             weed_vegetable_relations.json
│   ├── lib/              jwt・password・images・openai・mail
│   ├── middleware/auth.ts
│   ├── routes/
│   ├── services/
│   └── schemas.ts        zod のスキーマ
├── test/
└── wrangler.jsonc
```

## 2. 守ること

**URL・リクエスト・レスポンスは Rails と同じにします。** フロントを変えずに `NEXT_PUBLIC_BACKEND_URL` の差し替えだけで動くことが、フェーズ 1 の合格ラインです。変えるのは「5. Rails から変えるところ」だけです。

### エンドポイント（すべて `/api/v1` の下）

| メソッドとパス | 認証 | 成功時 | Rails のコード |
| --- | --- | --- | --- |
| `POST /login` | | 200 | `users/sessions_controller` |
| `DELETE /logout` | 要 | 200 | 同上 |
| `POST /user` | | 200 | `users/registrations_controller` |
| `DELETE /user` | 要 | 200 | 同上 |
| `GET /profile` | 要 | 200 | `users_controller` |
| `PATCH /profile` | 要 | 200 | 同上 |
| `POST /diagnosis` | 要 | 200 `{ id }` | `diagnoses_controller` |
| `GET /demo_diagnosis` | | 200 | `demo_diagnoses_controller` |
| `GET /histories` | 要 | 200 | `histories_controller` |
| `GET /histories/:id` | 要 | 200 | 同上 |
| `DELETE /histories/:id` | 要 | 204 | 同上 |
| `POST /feedbacks` | 要 | 201 `{ ok: true }` | `feedbacks_controller` |
| `POST /password/reset/request` | | 200 | `password_resets_controller` |
| `POST /password/verify` | | 200 | 同上 |
| `PATCH /password/reset` | | 200 | 同上 |

`chats` と `vegetables/:id` は、ルートだけあって中身が無いので移しません。

### 間違えやすいところ

- **トークンは `Authorization` レスポンスヘッダーで返す。** フロントは本文ではなくヘッダーから読む。手元ではオリジンが違うので、CORS の `exposeHeaders` に `Authorization` が要る
- **エラーの形は 1 つではない。** `{ error }`（認証・診断・履歴）、`{ message }`（パスワード）、`{ status, message }`（ログインなど）、`{ errors: [] }`（プロフィール）が混ざっている。コントローラごとに合わせる
- **`GET /profile` は `{ id, email, name, role }` をそのまま返す。** `PATCH /profile` は `{ message, user }` で包む
- **入力の入れ物：** ログイン・登録・プロフィールは `{ user: {…} }`、フィードバックは `{ feedback: {…} }`、パスワード系は入れ物なし
- **他人の履歴は 404。** `user_id` を必ず条件に入れる
- **JWT** は HS256、中身は `user_id`・`exp`（24 時間）・`jti`。退会した利用者のトークンは拒否する
- **メールアドレス**は、保存と検索の前に前後の空白を取り、小文字にする（Devise と同じ）
- **パスワード**は 6〜128 文字。プロフィールの変更には `current_password` が要る。`password` が空なら、パスワードは変えない
- **画像**は JPEG と PNG だけ、5MB まで。エラーは 400
- **OpenAI のエラー：** 利用制限は 429、応答の形が不正なら 400、それ以外は 500。フロントはこの番号で表示を変えている
- **`GET /demo_diagnosis`** は `Cache-Control: max-age=3600, public` を付ける

## 3. データベース

| 表 | 移すか | 補足 |
| --- | --- | --- |
| `users`・`diagnoses`・`feedbacks` | 移す | `diagnoses` に、R2 のキーを入れる `image_key`（NULL 可）を足す |
| `weeds`・`soils`・`vegetables` | 移す | |
| `weed_soil_relations`・`soil_vegetable_relations` | **移さない** | 診断のたびに書き込んでいるが、どこからも読んでいない |
| `active_storage_*` | **移さない** | `image_key` に置き換える |

- ID は整数のまま（`/mypage/diagnoses/<id>` の URL を保つため）
- 日時は ISO 8601（UTC）の文字列
- 列名は MySQL と同じにする（データの移行が単純になる）
- メールアドレスは `WHERE deleted_at IS NULL` の部分インデックスで一意にする。今の `(email, deleted_at)` では、`deleted_at` が NULL のとき重複を防げない
- `feedbacks` は、診断を消したら一緒に消す（`ON DELETE CASCADE`）
- D1 では、Rails の `transaction do … end` のような書き方は使えない。複数の書き込みをまとめるときは `db.batch()` を使う

## 4. 進め方（フェーズ 1）

1 行を 1 つの PR にします。上から順に進めます。

| # | PR | 終わりの条件 |
| --- | --- | --- |
| 1 | **準備。** `deploy.yml` に `paths-ignore`（`api/**`・`docs/**`・`**/*.md`）を足す | API や文書だけの変更で、さくらへのデプロイが動かない |
| 2 | **土台。** FastAPI と `docker-compose.yml` の `api` を消し、Hono・Drizzle・Vitest・Lint・CI を入れる | 手元で API が起動し、CI が通る |
| 3 | **DB。** スキーマ・migration・初期データ | 手元の D1 に雑草 184・土壌 90・野菜の全件が入る |
| 4 | **サンプル診断。** `GET /demo_diagnosis` とレスポンスの変換 | Rails と同じ JSON を返す |
| 5 | **認証。** 登録・ログイン・ログアウト・退会・JWT の確認 | Rails で作ったハッシュでログインできる |
| 6 | **プロフィール** | RSpec の `users_spec` と同じケースが通る |
| 7 | **履歴とフィードバック** | 他人の診断を見る・消す・評価する、がどれも 404 になる |
| 8 | **診断。** 画像の確認・OpenAI・R2 への保存・画像の配信・回数の上限 | OpenAI を差し替えたテストと、実際の写真での確認が通る |
| 9 | **パスワード再設定** | メールの送信を差し替えたテストで、再設定まで通る |
| 10 | **フロントの接続。** 型の自動生成の向き先を Hono に変える | 下の「フェーズ 1 の完了」をすべて満たす |

1 は最初にマージしてください。今の `deploy.yml` は、main に何かが入るたびに本番のコンテナを作り直します。

PR 1〜10 の間、`rails/` は消しません。比べる相手として使い、フェーズ 2 の片付けで消します。

### テストの作り方

1. `rails/spec/integration/` のケースを Vitest に移す
2. RSpec に無いもの（履歴・フィードバック・診断・サンプル診断）は、手元の Rails を実際に呼んで応答を控え、それを期待値にする
3. OpenAI・R2・メールは、`createApp()` の引数で差し替える。テストから外部を呼ばない

### 手元での動かし方（PR 2 以降の想定）

```sh
cd api
npm ci
cp .dev.vars.example .dev.vars   # JWT_SECRET・OPENAI_API_KEY など。コミットしない
npm run db:setup:local
npm run dev                      # http://localhost:8888
```

フロントは `frontend/.env.local` の `NEXT_PUBLIC_BACKEND_URL` を `http://localhost:8888` にします。パスは `/api/v1` から付くので、末尾に `/api` は付けません。

### フェーズ 1 の完了

- [ ] 15 本のエンドポイントがすべてあり、テストが CI で通る
- [ ] フロントを Hono につなぎ、登録・ログイン・診断・履歴・フィードバック・プロフィールの変更・退会ができる
- [ ] Rails で登録した利用者のパスワードのハッシュで、Hono にログインできる
- [ ] 診断した画像が履歴に出る。他人の画像の URL は作れない
- [ ] 秘密の値がコミットされていない（このリポジトリは公開されている）

## 5. Rails から変えるところ

| 項目 | 今 | 移行後 |
| --- | --- | --- |
| 診断画像 | 保存するが、API は `image_url` を空で返す | R2 に非公開で置き、`image_url` に期限付きの署名を付けた API の URL を返す |
| 診断の回数 | 上限なし | 利用者ごとに 1 日の上限を付け、超えたら 429。試行を表に記録し、履歴を消しても回数が戻らないようにする |
| 再設定メールの URL | `/password/reset/<token>`（この画面は無い） | `/password/new?email=…&token=…`（今ある画面） |
| 再設定のトークン | Devise の形式 | ランダムな値を作り、DB にはハッシュだけを入れる。期限は 6 時間のまま |
| 500 エラーの本文 | OpenAI のエラー文を含む | 決まった文だけを返し、詳細はログに出す |

OpenAI のモデルは `gpt-4o` のまま変えません。変えるなら、移行と分けて行います。

### 初期データの不整合（PR 3 で直す）

| 問題 | 影響 | 直し方 |
| --- | --- | --- |
| `soils` の説明文だけ、水はけと肥沃度の番号の意味が逆（ほかは 0 が「良好」「肥沃」、説明文は 0 が「悪い」「低い」） | 雑草 183 件のうち 99 件で、「水はけ：良好」なのに説明が「水はけ悪く」のような表示になる | 説明文を正しい番号に付け替える |
| `vegetables` の `difficulty` に 0〜4 があるが、画面の表示は 0〜2 だけ | 3 と 4 の 19 件が「不明」になる | **要決定：** 番号の意味を決めて揃える |
| 対応表の「とうもろこし」が `vegetables` に無い | エノコログサと判定されると診断が失敗する | 野菜に足す |
| 雑草の「ヤブカラシ」が対応表に無い（「ヤブガラシ」はある） | ヤブカラシと判定されると診断が失敗する | 同じ植物の表記違いなので、「ヤブガラシ」に揃える |

本番のデータにも同じ不整合があるはずなので、フェーズ 2 のデータ移行でも同じ直しを入れます。あわせて、対応表の雑草・土壌・野菜がすべて DB にあることを確かめるテストを足します。

## 6. フェーズ 2 の見通し

フェーズ 1 が終わる頃に詳しくします。画面操作の手順は [new-ohgetsu の移行手順](https://github.com/centerRyo/new-ohgetsu/blob/main/docs/cloudflare-migration.md)を元にします。

| 段階 | すること | 担当 |
| --- | --- | --- |
| A. アカウント | shizen-saibai 専用のアカウント・D1・R2 を用意し、`yuta20253` を招待する | `centerRyo` |
| B. web | Next.js を OpenNext で Workers に載せる | `yuta20253` |
| C. ドメイン | DNS を Cloudflare に移す（行き先はさくらのまま） | ドメインの管理者 |
| D. データの練習 | MySQL の dump を D1 用に変換し、件数を比べる | 2 人 |
| E. ステージング | `stg.zasso-lens.com` で通して確かめる | 2 人 |
| F. 切り替え | 書き込みを止め、最新のデータを入れ、本番のルートを足す | 2 人 |
| G. 片付け | 1〜2 週間後に、Rails・nginx・さくらの VM を片付ける | 2 人 |

- **専用のアカウントにする理由：** D1 の権限はデータベースごとに絞れず、アカウント内のすべてに及ぶ（2026-12 時点）。アカウントを分ければ、ほかのプロジェクトに影響せずに書き込み権限を渡せる
- **Workers は有料プラン（月 $5〜）を使う。** 無料プランの CPU 時間は 1 リクエスト 10ms までで、今のハッシュ（bcrypt・コスト 12）の確認は収まらない見込み
- 秘密の値はすべて新しく発行する。利用者は切り替えのときに 1 回ログインし直す（パスワードはそのまま使える）
- `db/seeds/users` のサンプル利用者は、本番に入れない
- dump には個人情報が入る。リポジトリの外に置き、終わったら消す

## 7. 決めること

| 決めること | 期限 | 案 |
| --- | --- | --- |
| 野菜の難易度の番号の意味 | PR 3 まで | |
| 1 日の診断回数の上限 | PR 8 まで | 20 回 |
| 再設定メールの送信サービスと差出人 | PR 9 まで（実際の送信はフェーズ 2 でもよい） | |
| 専用アカウントで進めるか | フェーズ 2 まで | 専用にする |
| ドメインの管理画面と、さくらの VM に入れる人 | フェーズ 2 まで | |

## 参考

- [Hono：Cloudflare Workers での始め方](https://hono.dev/docs/getting-started/cloudflare-workers)
- [Drizzle：D1](https://orm.drizzle.team/docs/connect-cloudflare-d1)
- [D1 のドキュメント](https://developers.cloudflare.com/d1/)
- [Workers の権限](https://developers.cloudflare.com/workers/authorization/)・[料金](https://developers.cloudflare.com/workers/platform/pricing/)
