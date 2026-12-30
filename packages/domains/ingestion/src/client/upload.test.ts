import { MAX_UPLOAD_BYTES } from '../shared/index.js';
import { describe, expect, it, vi } from 'vitest';
import { precheckFile, UploadError, uploadImport } from './upload.js';

const csv = () =>
  new File(['a,b\n1,2\n'], 'Fake Statement.CSV', { type: 'text/csv' });

describe('precheckFile', () => {
  it('accepts xlsx and csv in any case, up to the limit', () => {
    expect(precheckFile({ name: 'a.xlsx', size: 10 })).toBeUndefined();
    expect(
      precheckFile({ name: 'A.CSV', size: MAX_UPLOAD_BYTES }),
    ).toBeUndefined();
  });
  it('rejects other types, empty files and files over 10 MB with the server codes', () => {
    expect(precheckFile({ name: 'a.pdf', size: 10 })).toBe('IMPORT_FILE_TYPE');
    expect(precheckFile({ name: 'noextension', size: 10 })).toBe(
      'IMPORT_FILE_TYPE',
    );
    expect(precheckFile({ name: 'a.csv', size: 0 })).toBe(
      'IMPORT_FILE_REQUIRED',
    );
    expect(precheckFile({ name: 'a.csv', size: MAX_UPLOAD_BYTES + 1 })).toBe(
      'IMPORT_FILE_TOO_LARGE',
    );
  });
});

describe('uploadImport', () => {
  const getToken = async () => 'tok';
  const apiUrl = 'http://localhost:4000';

  it('posts multipart file + accountId (+ source) with the bearer token', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ id: 'job-1' }, { status: 201 }),
    );
    const out = await uploadImport(
      { file: csv(), accountId: 'acc', source: 'max' },
      { apiUrl: 'http://api.test/', getToken, fetchImpl },
    );
    expect(out).toEqual({ id: 'job-1' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://api.test/imports');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ authorization: 'Bearer tok' });
    const body = init.body as FormData;
    expect((body.get('file') as File).name).toBe('Fake Statement.CSV');
    expect(body.get('accountId')).toBe('acc');
    expect(body.get('source')).toBe('max');
  });

  it('omits an empty source and sends no header when signed out', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ id: 'j' }));
    await uploadImport(
      { file: csv(), accountId: 'acc', source: '' },
      { apiUrl, getToken: async () => null, fetchImpl },
    );
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://localhost:4000/imports');
    expect(init.headers).toEqual({});
    expect((init.body as FormData).has('source')).toBe(false);
  });

  it('does not call the network when the precheck fails', async () => {
    const fetchImpl = vi.fn();
    await expect(
      uploadImport(
        { file: new File(['x'], 'a.pdf'), accountId: 'acc' },
        { apiUrl, getToken, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'IMPORT_FILE_TYPE' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects with the code the API returned', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ code: 'IMPORT_RATE_LIMITED' }, { status: 429 }),
    );
    const err = await uploadImport(
      { file: csv(), accountId: 'a' },
      { apiUrl, getToken, fetchImpl },
    ).catch((e) => e);
    expect(err).toBeInstanceOf(UploadError);
    expect(err.code).toBe('IMPORT_RATE_LIMITED');
  });

  it('maps a 401 without a body, a network failure and an unreadable reply to codes', async () => {
    const run = (fetchImpl: typeof fetch) =>
      uploadImport(
        { file: csv(), accountId: 'a' },
        { apiUrl, getToken, fetchImpl },
      ).catch((e) => e.code);
    expect(await run(async () => new Response('', { status: 401 }))).toBe(
      'UNAUTHENTICATED',
    );
    expect(await run(async () => new Response('oops', { status: 500 }))).toBe(
      'UPLOAD_FAILED',
    );
    expect(
      await run(async () => {
        throw new TypeError('offline');
      }),
    ).toBe('NETWORK');
  });
});
