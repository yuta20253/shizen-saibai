# api

shizen-saibai の API。Cloudflare Workers で動かす（Hono・Drizzle・D1・R2）。
以前の Rails の API を置き換えたもので、URL と応答の形は Rails のときと同じ。移行の経緯は [docs/cloudflare-migration.md](../docs/cloudflare-migration.md)。

## 手元で動かす

Node.js は `.node-version` の版を使う。

```sh
npm ci
cp .dev.vars.example .dev.vars   # 診断を試すときは OPENAI_API_KEY を入れる
npm run db:setup:local           # 手元の D1 にテーブルと初期データを入れる
npm run dev                      # http://localhost:8888/api/v1
```

フロントは `frontend/.env.local` に `NEXT_PUBLIC_BACKEND_URL=http://localhost:8888` と書いてつなぐ。
パスワード再設定メールは、手元では送らずに、リンクをログに出す。

## よく使うコマンド

| コマンド | すること |
| --- | --- |
| `npm test` | テスト（メモリ上の SQLite に、本番と同じ migration と初期データを流す） |
| `npm run types-check` / `npm run lint` / `npm run format` | 型・Lint・整形 |
| `npm run db:generate` | `src/db/schema.ts` を変えた後に、migration（`drizzle/`）を作る |

API の形を変えたら、API を起動した状態で `frontend/` の `npm run generate-types` を実行する。

## 決めていること

- エラーの本文の形は、Rails に合わせてエンドポイントごとに違う（`{ error }`・`{ message }`・`{ errors }` など）。文言は、Rails の実際の応答を控えてテストにしている
- ID は整数、日時は ISO 8601 の文字列（UTC）
- 診断画像の R2 は公開しない。履歴の `image_url` に、1〜2 時間だけ有効な署名付きの URL を入れる
- 雑草の候補は `src/data/weed_vegetable_relations.json` にあるものだけ。対応する雑草・土壌・野菜が DB にあることをテストで確かめる
