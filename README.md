# shizen-saibai

# DEMO

### Topページ
<img width="600" height="600" alt="トップページ" src="https://github.com/user-attachments/assets/086d3103-f63d-4c7b-8f26-af33ff8cb35c" />

### Myページ
<img width="600" height="600" alt="Myページ" src="https://github.com/user-attachments/assets/7be33a8e-843a-4e92-ab1c-454b58b1c192" />

### 画像アップロード
<img width="600" height="600" alt="画像アップロード" src="https://github.com/user-attachments/assets/902f07b8-314c-4a1e-b2d1-c9a1b66fc95a" />

### 診断結果一覧ページ
<img width="600" height="600" alt="診断結果一覧ページ" src="https://github.com/user-attachments/assets/3db2774d-5f3c-4363-be4b-0ace927e98cc" />

### 診断結果詳細ページ兼診断結果ページ
<img width="600" height="600" alt="診断結果ページ兼詳細ページ" src="https://github.com/user-attachments/assets/33c63ba6-e660-4f95-b8a2-249d44a41173" />

# Features

雑草の写真を送ると、AI が雑草の種類を見分け、その雑草が好む土壌から、育てやすい野菜を提案します。診断の結果は履歴に残ります。

本番：https://zasso-lens.com

# 構成

| | 使っているもの | 場所 |
| --- | --- | --- |
| 画面 | Next.js 15・React 19・MUI 7 | `frontend/` |
| API | Hono・Drizzle | `api/` |
| データベース | Cloudflare D1（SQLite） | `api/drizzle/`（migration） |
| 画像 | Cloudflare R2（非公開） | |
| 雑草の判定 | OpenAI（`gpt-4o`） | |

画面と API は、どちらも Cloudflare Workers で動いています。

# 使い方

Node.js 24 を使います。Docker は要りません。

```sh
git clone git@github.com:yuta20253/shizen-saibai.git
cd shizen-saibai
```

1 つめのターミナルで API を動かします（http://localhost:8888/api/v1 ）。

```sh
cd api
npm ci
cp .dev.vars.example .dev.vars   # 診断を試すときは OPENAI_API_KEY を入れる
npm run db:setup:local           # 手元のデータベースに、テーブルと初期データを入れる
npm run dev
```

2 つめのターミナルで画面を動かします（http://localhost:3000 ）。

```sh
cd frontend
npm ci
echo 'NEXT_PUBLIC_BACKEND_URL=http://localhost:8888' > .env.local
npm run dev
```

API の詳しい説明は [api/README.md](api/README.md) にあります。

# デプロイ

GitHub Actions の「Deploy to Cloudflare」を手動で動かします。先に、リポジトリの Secrets に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を入れておく必要があります。

以前は Rails とさくらのクラウドで動かしていました。`rails/` は、そのときの API を参考に残しているもので、今は使っていません。移行の経緯は [docs/cloudflare-migration.md](docs/cloudflare-migration.md) にあります。
