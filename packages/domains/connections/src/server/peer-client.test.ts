import { createServer, request, type Server } from 'node:http';
import type { request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  HttpsPeerClient,
  MAX_ANSWER_BYTES,
  peerUrl,
  PeerUrlError,
} from './peer-client.js';
import { isPublicAddress } from './public-address.js';

describe('isPublicAddress', () => {
  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254', // cloud metadata
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::7f00:1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    '2002:7f00:1::',
    'localhost',
    '',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111'])(
    'accepts %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe('peerUrl', () => {
  it('tidies an address, and keeps a path', () => {
    expect(peerUrl(' https://Chores.Example.com/ ')).toBe(
      'https://chores.example.com',
    );
    expect(peerUrl('https://example.com:8443/api/')).toBe(
      'https://example.com:8443/api',
    );
  });

  it.each([
    'chores.example.com',
    'http://chores.example.com',
    'ftp://chores.example.com',
    'https://user:pass@example.com',
    'https://example.com/?next=1',
    'https://example.com/#a',
    'https://127.0.0.1',
    'https://2130706433', // 127.0.0.1 in one number
    'https://0x7f.1',
    'https://[::1]',
    'https://[::ffff:10.0.0.1]',
    '',
  ])('refuses %j', (url) => {
    expect(() => peerUrl(url)).toThrow(PeerUrlError);
  });
});

describe('HttpsPeerClient', () => {
  const to = (...addresses: string[]) =>
    vi.fn(async () => addresses.map((address) => ({ address, family: 4 })));

  it('checks where a name leads, all of it', async () => {
    const lead = (...a: string[]) =>
      new HttpsPeerClient({ resolve: to(...a) }).assertPublic(
        'https://peer.example',
      );
    await expect(lead('8.8.8.8')).resolves.toBeUndefined();
    await expect(lead('8.8.8.8', '10.0.0.1')).rejects.toThrow(PeerUrlError);
    await expect(lead()).rejects.toThrow(PeerUrlError);
    const unknown = new HttpsPeerClient({
      resolve: async () => Promise.reject(new Error('ENOTFOUND')),
    });
    await expect(unknown.assertPublic('https://peer.example')).rejects.toThrow(
      PeerUrlError,
    );
    await expect(unknown.assertPublic('https://8.8.8.8')).resolves.toBe(
      undefined,
    );
  });

  it('checks again on the connection itself: a name that moved inside is not followed', async () => {
    const resolve = to('127.0.0.1');
    const client = new HttpsPeerClient({ resolve });
    await expect(client.post('https://peer.example/x', '{}')).rejects.toThrow(
      'Not a public address',
    );
    expect(resolve).toHaveBeenCalledWith('peer.example');
    await expect(client.post('https://10.0.0.1/x', '{}')).rejects.toThrow(
      PeerUrlError,
    );
  });

  describe('talking to a server', () => {
    let server: Server;
    let port: number;
    const seen: { url?: string | undefined; body: string }[] = [];
    beforeAll(async () => {
      server = createServer((req, res) => {
        let body = '';
        req.on('data', (d: Buffer) => (body += d.toString()));
        req.on('end', () => {
          seen.push({ url: req.url, body });
          if (req.url === '/moved')
            res.writeHead(302, { location: '/secret' }).end();
          else if (req.url === '/long')
            res.end('x'.repeat(MAX_ANSWER_BYTES + 1));
          else if (req.url !== '/slow')
            res.writeHead(202).end(String(req.headers['x-hh-timestamp']));
        });
      });
      await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
      ({ port } = server.address() as AddressInfo);
    });
    afterAll(() => {
      server.closeAllConnections();
      server.close();
    });
    // Everything but TLS and the address check is real.
    const client = new HttpsPeerClient({
      resolve: to('127.0.0.1'),
      isAllowed: () => true,
      timeoutMs: 300,
      request: ((url: string, options: object, done: never) =>
        request(
          url.replace('https:', 'http:'),
          options,
          done,
        )) as unknown as typeof httpsRequest,
    });
    const post = (path: string) =>
      client.post(`https://peer.example:${port}${path}`, '{"a":1}', {
        'x-hh-timestamp': '7',
      });

    it('sends the body and headers, and returns the answer', async () => {
      expect(await post('/x')).toEqual({ status: 202, body: '7' });
      expect(seen.at(-1)).toEqual({ url: '/x', body: '{"a":1}' });
    });

    it('does not follow a redirect', async () => {
      expect((await post('/moved')).status).toBe(302);
      expect(seen.map((s) => s.url)).not.toContain('/secret');
    });

    it('gives up on an endless answer, and on none', async () => {
      await expect(post('/long')).rejects.toThrow('Answer too long');
      await expect(post('/slow')).rejects.toThrow();
    });
  });
});
