import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bearerToken } from './auth.js';
import { ClerkAuthProvider } from './clerk-auth.provider.js';
import { createAuthProvider } from './create-auth-provider.js';
import { FakeAuthProvider } from './fake-auth.provider.js';

describe('bearerToken', () => {
  it('extracts, flags malformed, and ignores absent headers', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def');
    expect(bearerToken('bearer abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBe('');
    expect(bearerToken(undefined)).toBeUndefined();
    expect(bearerToken(['x'])).toBeUndefined();
  });
});

describe('FakeAuthProvider', () => {
  const fake = new FakeAuthProvider('s3cret', 'test');

  it('verifies a token it signed', async () => {
    expect(await fake.verify(fake.sign('user_1'))).toEqual({
      externalId: 'user_1',
    });
  });

  it('rejects expired, foreign-signed, tampered and malformed tokens', async () => {
    await expect(fake.verify(fake.sign('u', -10))).rejects.toThrow('expired');
    const other = new FakeAuthProvider('other', 'test');
    await expect(fake.verify(other.sign('u'))).rejects.toThrow('bad signature');
    const [h, , s] = fake.sign('u').split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 'admin', exp: 9999999999 }),
    ).toString('base64url');
    await expect(fake.verify(`${h}.${forged}.${s}`)).rejects.toThrow();
    await expect(fake.verify('nope')).rejects.toThrow('malformed');
    await expect(fake.verify('a.b.c.d')).rejects.toThrow('malformed');
    await expect(fake.verify('a.b.c')).rejects.toThrow();
  });

  it('rejects other algorithms and tokens without a sub', async () => {
    const b64 = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString('base64url');
    const { createHmac } = await import('node:crypto');
    const sign = (head: object, body: object) => {
      const data = `${b64(head)}.${b64(body)}`;
      return `${data}.${createHmac('sha256', 's3cret').update(data).digest('base64url')}`;
    };
    const exp = Math.floor(Date.now() / 1000) + 60;
    await expect(
      fake.verify(sign({ alg: 'none' }, { sub: 'u', exp })),
    ).rejects.toThrow('bad signature');
    await expect(fake.verify(sign({ alg: 'HS256' }, { exp }))).rejects.toThrow(
      'no sub',
    );
    await expect(
      fake.verify(sign({ alg: 'HS256' }, { sub: 'u' })),
    ).rejects.toThrow('expired');
  });

  it('refuses to be enabled in production', () => {
    expect(() => new FakeAuthProvider('s3cret', 'production')).toThrow(
      'production',
    );
  });

  it('reads NODE_ENV by default', () => {
    const prev = process.env['NODE_ENV'];
    process.env['NODE_ENV'] = 'production';
    try {
      expect(() => new FakeAuthProvider('s3cret')).toThrow('production');
    } finally {
      process.env['NODE_ENV'] = prev;
    }
  });
});

// A local RSA keypair stands in for the Clerk instance: same RS256 + PEM public key path
// as production, but nothing here has talked to a real Clerk.
describe('ClerkAuthProvider (local RSA keypair)', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const b64 = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString('base64url');
  const SESSION_CAT = 'cl_B7d4PD111AAA'; // header category of real Clerk session tokens
  const now = () => Math.floor(Date.now() / 1000);

  function token(
    claims: Record<string, unknown> = {},
    key: typeof privateKey = privateKey,
  ) {
    const data = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'ins_test', cat: SESSION_CAT })}.${b64(
      {
        sub: 'user_clerk_1',
        sid: 'sess_1',
        iss: 'https://clerk.test',
        iat: now() - 5,
        nbf: now() - 5,
        exp: now() + 60,
        azp: 'http://localhost:3000',
        ...claims,
      },
    )}`;
    return `${data}.${createSign('RSA-SHA256').update(data).sign(key).toString('base64url')}`;
  }

  const provider = new ClerkAuthProvider({
    jwtKey: pem,
    authorizedParties: ['http://localhost:3000'],
    audience: ['api'],
  });
  const aud = { aud: 'api' };

  it('accepts a valid token and returns sub as externalId', async () => {
    expect(await provider.verify(token(aud))).toEqual({
      externalId: 'user_clerk_1',
    });
  });

  it('rejects expired, wrong-audience, wrong-azp and badly signed tokens', async () => {
    await expect(
      provider.verify(token({ ...aud, exp: now() - 3600 })),
    ).rejects.toThrow();
    await expect(
      provider.verify(token({ aud: 'someone-else' })),
    ).rejects.toThrow();
    await expect(
      provider.verify(token({ ...aud, azp: 'https://evil.example' })),
    ).rejects.toThrow();
    await expect(
      provider.verify(token(aud, other.privateKey)),
    ).rejects.toThrow();
  });

  it('accepts a token without `azp` (native Expo session) but still enforces everything else', async () => {
    const native = { ...aud, azp: undefined };
    expect(await provider.verify(token(native))).toEqual({
      externalId: 'user_clerk_1',
    });
    await expect(
      provider.verify(token({ ...native, exp: now() - 3600 })),
    ).rejects.toThrow();
    await expect(
      provider.verify(token(native, other.privateKey)),
    ).rejects.toThrow();
    await expect(
      provider.verify(token({ ...native, aud: 'x' })),
    ).rejects.toThrow();
    // An `azp` that is present must still be on the allow-list, even an empty one.
    await expect(provider.verify(token({ ...aud, azp: '' }))).rejects.toThrow();
  });

  it('rejects garbage, empty and sub-less tokens', async () => {
    await expect(provider.verify('garbage')).rejects.toThrow();
    await expect(provider.verify('')).rejects.toThrow();
    await expect(
      provider.verify(token({ ...aud, sub: undefined })),
    ).rejects.toThrow();
  });

  it('skips audience/azp checks when they are not configured', async () => {
    const lax = new ClerkAuthProvider({ jwtKey: pem });
    expect(
      await lax.verify(token({ aud: 'x', azp: 'https://anything' })),
    ).toEqual({ externalId: 'user_clerk_1' });
  });

  it('trusts every PEM in a multi-key CLERK_JWT_KEY (dev + production instances)', async () => {
    const otherPem = other.publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString();
    const both = createAuthProvider({
      nodeEnv: 'production',
      clerk: {
        jwtKey: `${otherPem}${pem}`.replace(/\n/g, '\\n'),
        audience: ['api'],
      },
    });
    expect(await both.verify(token(aud))).toEqual({
      externalId: 'user_clerk_1',
    });
    expect(await both.verify(token(aud, other.privateKey))).toEqual({
      externalId: 'user_clerk_1',
    });
    await expect(both.verify(token({ aud: 'x' }))).rejects.toThrow();
  });

  it('is built by createAuthProvider, accepting a one-line PEM', async () => {
    const built = createAuthProvider({
      nodeEnv: 'production',
      clerk: { jwtKey: pem.replace(/\n/g, '\\n'), audience: ['api'] },
    });
    expect(built).toBeInstanceOf(ClerkAuthProvider);
    expect(await built.verify(token(aud))).toEqual({
      externalId: 'user_clerk_1',
    });
  });
});

describe('createAuthProvider', () => {
  it('defaults to clerk in every environment; fake is opt-in', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      // Even with a fake secret lying around, nothing selects the fake provider by itself.
      expect(() => createAuthProvider({ nodeEnv, fakeSecret: 's' })).toThrow(
        'CLERK_JWT_KEY',
      );
    }
    expect(
      createAuthProvider({
        nodeEnv: 'test',
        provider: 'fake',
        fakeSecret: 's',
      }),
    ).toBeInstanceOf(FakeAuthProvider);
  });

  it('never builds the fake provider in production', () => {
    expect(() =>
      createAuthProvider({
        nodeEnv: 'production',
        provider: 'fake',
        fakeSecret: 's',
      }),
    ).toThrow('production');
  });

  it('requires the fake secret and allows clerk in dev', () => {
    expect(() =>
      createAuthProvider({ nodeEnv: 'development', provider: 'fake' }),
    ).toThrow('FAKE_AUTH_SECRET');
    expect(
      createAuthProvider({
        nodeEnv: 'development',
        provider: 'clerk',
        clerk: { jwtKey: 'k' },
      }),
    ).toBeInstanceOf(ClerkAuthProvider);
  });
});
