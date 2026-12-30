import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadCsv, saveFile } from './download';

const input = {
  kind: 'transactions',
  locale: 'he',
  filter: { from: '2026-01-01', text: 'Demo' },
} as const;
const options = (fetchImpl: () => Promise<Response>) => {
  const fake = vi.fn<typeof fetch>(fetchImpl);
  return {
    fake,
    options: {
      apiUrl: 'https://api.example.test/',
      getToken: async () => 'token-1',
      fetchImpl: fake,
    },
  };
};

describe('downloadCsv', () => {
  it('posts the filters in the body, never in the address, with the token', async () => {
    const { fake, options: o } = options(async () => new Response('a,b'));
    const file = await downloadCsv(input, o);
    expect(await file.text()).toBe('a,b');
    const [url, init] = fake.mock.calls[0]!;
    expect(url).toBe('https://api.example.test/exports/transactions');
    expect(init).toMatchObject({ method: 'POST' });
    expect(init!.headers).toMatchObject({ authorization: 'Bearer token-1' });
    expect(JSON.parse(String(init!.body))).toEqual({
      locale: 'he',
      filter: input.filter,
    });
  });

  it('rejects with the code from the API', async () => {
    const { options: o } = options(async () =>
      Response.json({ code: 'INVALID_FILTER' }, { status: 400 }),
    );
    await expect(downloadCsv(input, o)).rejects.toMatchObject({
      code: 'INVALID_FILTER',
    });
  });

  it.each([
    ['no answer', () => Promise.reject(new TypeError('offline'))],
    ['an answer without a code', async () => new Response('', { status: 502 })],
    [
      'a file cut off halfway',
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode('a,b'));
              c.error(new Error('cut off'));
            },
          }),
        ),
    ],
  ])('%s is a failed export', async (_, answer) => {
    const { options: o } = options(answer);
    await expect(downloadCsv(input, o)).rejects.toMatchObject({
      code: 'EXPORT_FAILED',
    });
  });
});

describe('saveFile', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('clicks a download link, and lets go of the file afterwards', () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: () => 'blob:1',
        revokeObjectURL: revoke,
      }),
    );
    const names: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        names.push(`${this.href} ${this.download}`);
      });
    saveFile(new Blob(['x']), 'copia.csv');
    expect(names).toEqual(['blob:1 copia.csv']);
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:1');
    click.mockRestore();
    vi.useRealTimers();
  });
});
