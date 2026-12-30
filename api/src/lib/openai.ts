import type { ImageType } from './images';

export type WeedIdentifier = (args: {
  image: Uint8Array;
  contentType: ImageType;
  weedNames: string[];
}) => Promise<string>;

export class RateLimitExceeded extends Error {}
export class InvalidResponseFormat extends Error {}

const ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const TIMEOUT_MS = 60_000;

const buildPrompt = (weedNames: string[]) => `受け取った画像に対して、
その画像に写っている雑草の名前を教えてください。
なお、雑草は「雑草一覧」から選択してください。

## 雑草一覧（以下から1つ選んでください）
${weedNames.join('\n')}

【重要】
- 出力する雑草名は、必ず「雑草一覧」にある **1種類** のみ。
- 一覧にない雑草名・学名・別名・形容詞などは **絶対に使用しないでください**。
- 「雑草一覧」に含まれない名前を出力した場合はエラーとみなします。

【禁止事項】
- 上記一覧にない雑草名を出力すること
- 複数の雑草名を出力すること
- 別名・学名・英語名・画像の説明・その他のコメントを出力すること

## 出力JSONフォーマット(厳守)
以下の形式でJSONのみ出力してください（前後に、\`\`\`jsonなどの余計な説明は不要です）:

{
  "weed_name": "ユウゲショウ"
}
`;

const buildRequest = (
  dataUrl: string,
  weedNames: string[]
): Record<string, unknown> => ({
  model: 'gpt-4o',
  messages: [
    {
      role: 'system',
      content:
        'あなたはJSON生成AIです。必ず純粋なJSONデータのみを返してください。余計な文章は一切含めないでください。',
    },
    {
      role: 'user',
      content: [
        { type: 'text', text: buildPrompt(weedNames) },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    },
  ],
  response_format: {
    type: 'json_schema',
    json_schema: {
      name: 'weed_identification',
      strict: true,
      schema: {
        type: 'object',
        properties: { weed_name: { type: 'string', enum: weedNames } },
        required: ['weed_name'],
        additionalProperties: false,
      },
    },
  },
});

const parseWeedName = (content: string, weedNames: string[]) => {
  let name: unknown;
  try {
    name = (JSON.parse(content) as { weed_name?: unknown } | null)?.weed_name;
  } catch {
    throw new InvalidResponseFormat('JSON として読めません');
  }
  if (typeof name !== 'string' || !weedNames.includes(name)) {
    throw new InvalidResponseFormat('weed_name が一覧にありません');
  }
  return name;
};

/** OpenAI に画像を渡し、一覧の中から雑草の名前を 1 つ選ばせる */
export const createWeedIdentifier =
  (apiKey: string, fetcher: typeof fetch = fetch): WeedIdentifier =>
  async ({ image, contentType, weedNames }) => {
    const dataUrl = `data:${contentType};base64,${Buffer.from(image).toString('base64')}`;
    const response = await fetcher(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildRequest(dataUrl, weedNames)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = `OpenAI ${response.status}: ${(await response.text()).slice(0, 500)}`;
      // 429 は、混雑だけでなく残高不足でも返る。見分けられるように本文を残す（ログにだけ出る）
      if (response.status === 429) throw new RateLimitExceeded(detail);
      throw new Error(detail);
    }
    const data = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('OpenAI の応答が空です');
    return parseWeedName(content, weedNames);
  };
