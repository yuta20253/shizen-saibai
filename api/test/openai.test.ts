import { describe, expect, it, vi } from 'vitest';
import {
  createWeedIdentifier,
  InvalidResponseFormat,
  RateLimitExceeded,
} from '../src/lib/openai';
import { JPEG } from './helpers/app';

const weedNames = ['タンポポ', 'スギナ'];

const identify = (response: Response) => {
  const fetcher = vi.fn<typeof fetch>(async () => response);
  const result = createWeedIdentifier(
    'key',
    fetcher
  )({ image: JPEG, contentType: 'image/jpeg', weedNames });
  return { fetcher, result };
};

const reply = (content: string | null) =>
  Response.json({ choices: [{ message: { content } }] });

describe('createWeedIdentifier', () => {
  it('画像と一覧を送り、選ばれた名前を返す', async () => {
    const { fetcher, result } = identify(reply('{"weed_name":"スギナ"}'));
    expect(await result).toBe('スギナ');
    const [, init] = fetcher.mock.lastCall!;
    const body = JSON.parse(init!.body as string);
    expect(body.model).toBe('gpt-4o');
    expect(body.messages[1].content[1].image_url.url).toBe(
      `data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}`
    );
    expect(
      body.response_format.json_schema.schema.properties.weed_name.enum
    ).toEqual(weedNames);
  });

  it('利用制限', async () => {
    const { result } = identify(
      new Response('insufficient_quota', { status: 429 })
    );
    await expect(result).rejects.toBeInstanceOf(RateLimitExceeded);
    // 残高不足か混雑かを、ログで見分けられる
    await expect(result).rejects.toThrow('insufficient_quota');
  });

  it.each(['not json', 'null', '{}', '{"weed_name":"バラ"}'])(
    '形の正しくない応答: %s',
    async (content) => {
      const { result } = identify(reply(content));
      await expect(result).rejects.toBeInstanceOf(InvalidResponseFormat);
    }
  );

  it('そのほかの失敗と、空の応答', async () => {
    const failed = identify(new Response('oops', { status: 500 }));
    await expect(failed.result).rejects.toThrow('OpenAI 500: oops');
    await expect(identify(reply(null)).result).rejects.toThrow('空');
  });
});
