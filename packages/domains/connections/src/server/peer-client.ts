import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import type { RequestOptions } from 'node:http';
import { isIP, type LookupFunction } from 'node:net';
import { isPublicAddress } from './public-address.js';

export const PEER_TIMEOUT_MS = 10_000;
/** The answers we expect are tiny. */
export const MAX_ANSWER_BYTES = 64 * 1024;

export class PeerUrlError extends Error {}

/**
 * The address someone typed, tidied: HTTPS, no sign-in data, nothing after the path. Throws
 * `PeerUrlError`. Where it leads is checked on every connection, see `HttpsPeerClient`.
 */
export function peerUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new PeerUrlError('Not an address');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (isIP(host) !== 0 && !isPublicAddress(host))
  )
    throw new PeerUrlError('Not a public HTTPS address');
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

export interface PeerAnswer {
  status: number;
  body: string;
}

/** The way out to other people's servers. */
export abstract class PeerClient {
  /** Resolves with any answer; rejects when there is none, or it leads somewhere private. */
  abstract post(
    url: string,
    body: string,
    headers?: Record<string, string>,
  ): Promise<PeerAnswer>;
  /** Rejects with `PeerUrlError` when the name does not lead to public addresses only. */
  abstract assertPublic(url: string): Promise<void>;
}

type Resolve = (host: string) => Promise<LookupAddress[]>;
const resolveAll: Resolve = (host) =>
  new Promise((ok, no) =>
    dnsLookup(host, { all: true }, (e, found) => (e ? no(e) : ok(found))),
  );

/**
 * An address someone typed must not make this server talk to its own network. The check happens in
 * the lookup of the connection itself, so what was checked is what gets connected to (a second
 * lookup could answer differently). Redirects are not followed.
 */
export class HttpsPeerClient extends PeerClient {
  private readonly resolve: Resolve;
  private readonly isAllowed: (address: string) => boolean;
  private readonly request: typeof httpsRequest;
  private readonly timeoutMs: number;

  /** The options are for tests, which have no public server to talk to. */
  constructor(
    opts: {
      resolve?: Resolve;
      isAllowed?: (address: string) => boolean;
      request?: typeof httpsRequest;
      timeoutMs?: number;
    } = {},
  ) {
    super();
    this.resolve = opts.resolve ?? resolveAll;
    this.isAllowed = opts.isAllowed ?? isPublicAddress;
    this.request = opts.request ?? httpsRequest;
    this.timeoutMs = opts.timeoutMs ?? PEER_TIMEOUT_MS;
  }

  private async addresses(host: string): Promise<LookupAddress[]> {
    const found = await this.resolve(host);
    if (found.length === 0 || !found.every((a) => this.isAllowed(a.address)))
      throw new PeerUrlError('Not a public address');
    return found;
  }

  async assertPublic(url: string): Promise<void> {
    const host = new URL(peerUrl(url)).hostname;
    if (host.startsWith('[') || isIP(host)) return; // checked by peerUrl
    await this.addresses(host).catch(() => {
      throw new PeerUrlError('Not a public address');
    });
  }

  async post(
    url: string,
    body: string,
    headers: Record<string, string> = {},
  ): Promise<PeerAnswer> {
    peerUrl(url); // an address in digits is never looked up
    const lookup: LookupFunction = (host, options, done) => {
      this.addresses(host).then(
        (found) =>
          options.all
            ? done(null, found)
            : done(null, found[0]!.address, found[0]!.family),
        (e: Error) => done(e, '', 0),
      );
    };
    const options: RequestOptions = {
      method: 'POST',
      agent: false, // never a connection made earlier
      lookup,
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: {
        ...headers,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      },
    };
    return new Promise((ok, no) => {
      const req = this.request(url, options, (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on('data', (part: Buffer) => {
          size += part.length;
          if (size > MAX_ANSWER_BYTES)
            req.destroy(new Error('Answer too long'));
          else parts.push(part);
        });
        res.on('error', no);
        res.on('end', () =>
          ok({
            status: res.statusCode ?? 0,
            body: Buffer.concat(parts).toString('utf8'),
          }),
        );
      });
      req.on('error', no);
      req.end(body);
    });
  }
}
