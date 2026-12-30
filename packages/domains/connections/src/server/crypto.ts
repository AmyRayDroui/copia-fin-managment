import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/** An event signed longer ago (or further ahead) than this is refused, however good its signature. */
export const MAX_AGE_SECONDS = 5 * 60;

/** Keeps the secrets shared with other apps unreadable in the database and its backups. */
export class SecretBox {
  private readonly key: Buffer;

  /** 32 bytes in base64 (`openssl rand -base64 32`). */
  constructor(key: string) {
    this.key = Buffer.from(key, 'base64');
    if (this.key.length !== 32)
      throw new Error('CONNECTIONS_KEY must be 32 bytes in base64');
  }

  /** Bound to its link: copied to another row, it no longer opens. */
  seal(linkId: string, secret: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(linkId));
    const text = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), text]);
  }

  open(linkId: string, sealed: Uint8Array): string {
    const data = Buffer.from(sealed);
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      data.subarray(0, 12),
      { authTagLength: 16 },
    );
    decipher.setAAD(Buffer.from(linkId));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
  }
}

export const hashCode = (code: string) =>
  createHash('sha256').update(code).digest('hex');

/** `v1=<hex HMAC-SHA256(secret, timestamp + "." + body)>` over the bytes that are sent. */
export const sign = (
  secret: string,
  timestamp: string,
  body: string | Buffer,
): string =>
  `v1=${createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex')}`;

/** Constant time for the signature itself. */
export function isSigned(
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  body: Buffer,
  now: number,
): boolean {
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  const expected = Buffer.from(sign(secret, timestamp, body));
  const given = Buffer.from(signature);
  return (
    expected.length === given.length &&
    timingSafeEqual(expected, given) &&
    Math.abs(now / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS
  );
}
