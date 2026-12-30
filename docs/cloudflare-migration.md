# Rails API の Hono 移行計画

本番（`zasso-lens.com`）を、さくらの VM から Cloudflare に移します。その第一歩として、Rails の API を [Hono](https://hono.dev/) に書き直します。

| | 内容 | 担当 |
| --- | --- | --- |
| **フェーズ 1（この計画の中心）** | Rails API を Hono に書き直し、手元でフロントとつないで動かす | `centerRyo` |
| フェーズ 2 | Cloudflare に出して切り替える | `centerRyo` |

**状態（2026-12-31）：** 移行は終わり、本番は Cloudflare だけで動いている。さくらのサーバーは消した。残りは「6. フェーズ 2 の進め方」の F と G。

この文書は、移行の記録として残しています。`rails/` は参考に残していますが、本番では使っていません。`nginx/`・`docker-compose*.yml`・`deploy.yml` などは消しました。見るときは `git show db37d08:docker-compose.yml` のように取り出せます。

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

`api/` にあった、使っていない FastAPI は消し、Hono の API を置きました。

```
api/
├── drizzle/              migration（自動生成）
├── seed/                 雑草・土壌・野菜の初期データ
├── src/
│   ├── app.ts            createApp()。テストで DB などを差し替えられる形にする
│   ├── index.ts
│   ├── db/schema.ts
│   ├── data/             weed_vegetable_relations.json
│   ├── lib/              token・images・openai・mail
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
- `users` の `jti`・`remember_created_at`・`confirm*`・`unconfirmed_email` は、使っていないので移さない
- 診断の回数を数える `diagnosis_attempts` を足す
- メールアドレスは `WHERE deleted_at IS NULL` の部分インデックスで一意にする。今の `(email, deleted_at)` では、`deleted_at` が NULL のとき重複を防げない
- `feedbacks` は、診断を消したら一緒に消す（`ON DELETE CASCADE`）
- D1 では、Rails の `transaction do … end` のような書き方は使えない。複数の書き込みをまとめるときは `db.batch()` を使う

## 4. 進め方（フェーズ 1）

| すること | 状態 |
| --- | --- |
| `deploy.yml` に `paths-ignore` を足す（API や文書だけの変更で、さくらにデプロイしない） | 済み |
| 土台（Hono・Drizzle・Vitest・Lint・CI）と、スキーマ・初期データ | 済み |
| 15 本のエンドポイントとテスト | 済み |
| フロントの型の自動生成の向き先を Hono に変える | 済み |
| 実際の写真で診断し、画面を通して確かめる | **残り**（OpenAI のキーが要る） |
| 再設定メールの送信サービスをつなぐ | **残り**（サービスを決めてから） |

動かし方は [api/README.md](../api/README.md) にあります。

### Rails との突き合わせ

2026-12-26 に、手元で動かした Rails 7.1 と Hono に同じ 73 通りのリクエストを送り、ステータスと本文を比べました。違いは次の 6 件で、どれも意図したものです。

- 土壌の説明文と野菜の難易度（3 件）：初期データの不整合を直したため
- JSON として読めない本文（1 件）：500 を 400 にした
- `user` の無い登録と、無いパス（2 件）：Rails の HTML のエラー画面を JSON にした（ステータスは同じ）

OpenAI を呼ぶ診断の成功だけは、キーが無いので比べていません（テストでは OpenAI を差し替えて確かめています）。

### フェーズ 1 の完了

- [x] 15 本のエンドポイントがすべてあり、テストが手元で通る
- [ ] CI で通る
- [ ] フロントを Hono につなぎ、登録・ログイン・診断・履歴・フィードバック・プロフィールの変更・退会ができる
- [x] Rails で登録した利用者のパスワードのハッシュで、Hono にログインできる
- [ ] 診断した画像が履歴の画面に出る。他人の画像の URL は作れない
- [x] 秘密の値がコミットされていない（このリポジトリは公開されている）

## 5. Rails から変えるところ

| 項目 | 今 | 移行後 |
| --- | --- | --- |
| 診断画像 | 保存するが、API は `image_url` を空で返す | R2 に非公開で置き、`image_url` に期限付きの署名を付けた API の URL を返す |
| 診断の回数 | 上限なし | 利用者ごとに 1 日の上限を付け、超えたら 429。試行を表に記録し、履歴を消しても回数が戻らないようにする |
| 再設定メールの URL | `/password/reset/<token>`（この画面は無い） | `/password/new?email=…&token=…`（今ある画面） |
| 再設定のトークン | Devise の形式 | ランダムな値を作り、DB にはハッシュだけを入れる。期限は 6 時間のまま |
| 500 エラーの本文 | OpenAI のエラー文を含む | 決まった文だけを返し、詳細はログに出す |

OpenAI のモデルは `gpt-4o` のまま変えません。変えるなら、移行と分けて行います。

画像の形式は、申告された Content-Type ではなく中身で見分けます。

### 初期データの不整合（Hono の初期データで直した）

| 問題 | 影響 | 直し方 |
| --- | --- | --- |
| `soils` の説明文の番号の意味が、ほかと違う（水はけと肥沃度は逆、pH は 5 が「中性」でなく「弱アルカリ性」） | 「水はけ：良好」なのに説明が「水はけ悪く」のような表示になる。pH のずれは対応表の全 183 件に及ぶ | 説明文を番号から作り直した |
| `vegetables` の `difficulty` は 0〜4 だが、画面の表示は 0〜2 だけ | 3 と 4 の 19 件が「不明」になる | 説明文の「初心者向け」（0）と「高難度」（4）に合わせ、0・1 を「易しい」、2 を「普通」、3・4 を「難しい」にした |
| 対応表の「とうもろこし」が `vegetables` に無い | エノコログサと判定されると診断が失敗する | 野菜に足した |
| 雑草の「ヤブカラシ」が対応表に無い（同じ植物の「ヤブガラシ」はある） | ヤブカラシと判定されると診断が失敗する | 対応表にある 183 件だけを判定の候補にした |

フェーズ 2 では、本番のデータを移さず、この直した初期データを入れます。

対応表の pH 6 は画面では「やや アルカリ性」ですが、理由の文に「やや酸性」と書かれた行があります。中身の確認が要るので、変えていません。

## 6. フェーズ 2 の進め方

**方針（2026-12-26 に見直し）：** 利用者がいないため、さくらのデータは移さず、空の D1 に初期データだけを入れて切り替える。画面は、切り替えの間も表示したままにする。進める前に、`users` と `diagnoses` の件数を見て、ほかの人の登録が無いことを確かめる（あれば方針を見直す）。

| 段階 | すること | 状態 |
| --- | --- | --- |
| A. さくらの保全 | 自動デプロイ（`deploy.yml`）を止める。DB の dump を 1 回取る | 自動デプロイは停止し、`deploy.yml` も消した |
| B. コード | Next.js を OpenNext で Workers に載せる。デプロイの workflow を作る | 済み |
| C. アカウント | 専用のアカウントに、D1・R2・秘密の値を用意する | 済み（GitHub 用の API トークンは残り） |
| D. ドメイン | DNS を Cloudflare に移す（行き先はさくらのまま） | 済み |
| E. 切り替え | 本番のルートを付け、A レコードを Proxied にする | 済み（2026-12-31） |
| F. 確認 | 実際の写真で診断し、結果と履歴に画像が出ることを見る | **残り**（OpenAI が 429 を返している。残高の確認待ち） |
| G. 片付け | さくらのサーバーと、nginx・Docker の設定・古い workflow を消す | サーバー・DNS のレコード・コードは済み。ほかは残り |

ステージングは作らない。利用者がおらず、A レコードが DNS only の間は、ルートを付けてデプロイしても本番に影響しないため。その間に Cloudflare のエッジに直接つないで（`curl --resolve`）、画面と API を確かめた。

### A. さくらの保全

- 診断画像は rails のコンテナの中にあり、コンテナを作り直すと消える。残したいものがあれば、先に `docker cp rails:/rails/storage` で取り出す
- `deploy.yml` は再開しない（片付けで消す）
- dump には個人情報が入る。リポジトリの外に置き、終わったら消す

### C. アカウント

`api/` で実行する。`whoami` で、目的のアカウントであることを必ず確かめる。

```sh
npx wrangler login && npx wrangler whoami
npx wrangler d1 create shizen-saibai --location apac      # database_id を wrangler.jsonc に入れる
npx wrangler r2 bucket create shizen-saibai-images --location apac
npx wrangler d1 migrations apply shizen-saibai --remote
npx wrangler d1 execute shizen-saibai --remote --file=./seed/seed.sql
npx wrangler secret put JWT_SECRET                        # IMAGE_URL_SECRET・OPENAI_API_KEY も同じ
```

- 途中で、設定ファイルに書き足すか、手元で本番の資源を使うかを聞かれたら、どちらも no と答える
- 秘密の値はすべて新しく発行する
- OpenAI には月額の利用上限を設定する（登録は誰でもできるため）

### D. ドメイン（画面を途切れさせない順番）

1. Cloudflare にドメインを追加し、今の DNS レコードを写す。A レコードは **DNS only** にする
2. ネームサーバーを Cloudflare に変える。通信はさくらに直接届くので、今の証明書がそのまま使われる
3. Cloudflare の証明書が Active になるのを待つ
4. SSL/TLS を **Full (strict)** にする。Always Use HTTPS は切り替えまで OFF（さくらの証明書の更新が http で確認を受けるため）

### E. 切り替え

1. `api/wrangler.jsonc` に `zasso-lens.com/api/*`、`frontend/wrangler.jsonc` に `zasso-lens.com/*` のルートを書いてデプロイする
2. A レコードを **Proxied** に変える。ここで切り替わる
3. `www` を `zasso-lens.com` に転送し、Always Use HTTPS を ON にする

さくらのサーバーを消したので、もう戻せない。問題があれば `npx wrangler rollback` で前の版に戻す。

### F. 確認

登録・ログイン・プロフィールの取得・退会と、画面の表示、`http` と `www` の転送は確かめた。診断（OpenAI・R2 への保存・画像の表示）はまだ。

登録とログインは bcrypt が重く、無料プランの CPU の上限（10ms）を超えているとみられる。今は通っているが、`Error 1102` が出たら有料プラン（月 $5〜）にする。

### G. 片付け

- [x] A レコードを、AAAA `100::`（Proxied）に置き換える（手放した IP アドレスが他人に割り当てられても、そこを指さないように）。使っていない MX も消す
- [x] さくらのサーバーを消す
- [x] `nginx/`・`docker-compose*.yml`・`deploy.yml`・`rails.yml` を消し、README を直す（`rails/` は残す）
- [ ] さくらの古い DNS のゾーンを消す（ネームサーバーの変更から 2 日以上たってから）。**ドメインの契約は残す**
- [ ] さくらで使っていた秘密の値（OpenAI・Docker Hub・SSH の鍵）を無効にし、GitHub の Secrets から消す
- [ ] GitHub の Secrets に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を入れ、`deploy-cloudflare.yml` を main への push でも動くようにする
- [ ] HSTS を Cloudflare で ON にする（前は nginx が付けていた）

## 7. 決めること

| 決めること | 案 |
| --- | --- |
| Cloudflare のアカウント | 専用のアカウント（`zasso-lens`）を作った |
| Workers のプラン | 無料で始め、足りなければ有料（月 $5〜） |
| 24 時間の診断回数の上限 | 20 回（仮に設定済み。`wrangler.jsonc` で変えられる） |
| 再設定メールの送信サービス | 後回し。つなぐまで、ログイン画面に導線を出さない |

## 参考

- [Hono：Cloudflare Workers での始め方](https://hono.dev/docs/getting-started/cloudflare-workers)
- [Drizzle：D1](https://orm.drizzle.team/docs/connect-cloudflare-d1)
- [D1 のドキュメント](https://developers.cloudflare.com/d1/)
- [Workers の権限](https://developers.cloudflare.com/workers/authorization/)・[料金](https://developers.cloudflare.com/workers/platform/pricing/)
