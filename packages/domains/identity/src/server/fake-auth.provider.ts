import { createHmac, timingSafeEqual } from 'node:crypto';
import { AuthProvider } from './auth.js';

const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');
const hmac = (secret: string, data: string) =>
  createHmac('sha256', secret).update(data).digest();

/** Locally signed HS256 JWTs for dev, tests and CI. Refuses to exist in production. */
export class FakeAuthProvider extends AuthProvider {
  constructor(
    private readonly secret: string,
    nodeEnv: string | undefined = process.env['NODE_ENV'],
  ) {
    super();
    if (nodeEnv === 'production')
      throw new Error('FakeAuthProvider must not be enabled in production');
  }

  sign(sub: string, ttlSeconds = 3600): string {
    const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const body = b64(JSON.stringify({ sub, exp }));
    return `${head}.${body}.${b64(hmac(this.secret, `${head}.${body}`))}`;
  }

  verify(token: string): Promise<{ externalId: string }> {
    try {
      const [head, body, sig, ...rest] = token.split('.');
      if (!head || !body || !sig || rest.length) throw new Error('malformed');
      const header = JSON.parse(Buffer.from(head, 'base64url').toString());
      const expected = hmac(this.secret, `${head}.${body}`);
      const given = Buffer.from(sig, 'base64url');
      if (
        header.alg !== 'HS256' ||
        given.length !== expected.length ||
        !timingSafeEqual(given, expected)
      )
        throw new Error('bad signature');
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
      if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now())
        throw new Error('expired');
      if (typeof claims.sub !== 'string' || !claims.sub)
        throw new Error('no sub');
      return Promise.resolve({ externalId: claims.sub });
    } catch (e) {
      return Promise.reject(e);
    }
  }
}
