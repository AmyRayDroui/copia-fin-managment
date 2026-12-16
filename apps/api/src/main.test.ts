import { createServer } from 'node:net';
import { expect, it } from 'vitest';

it('boots on PORT, serves /health and allows only the CORS_ORIGINS allowlist', async () => {
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
  process.env['PORT'] = String(port);
  process.env['CORS_ORIGINS'] = 'http://web.test';
  await import('./main.js');
  const res = await fetch(`http://127.0.0.1:${port}/health`);
  expect(await res.json()).toEqual({ status: 'ok' });
  const allowed = await fetch(`http://127.0.0.1:${port}/health`, {
    headers: { origin: 'http://web.test' },
  });
  expect(allowed.headers.get('access-control-allow-origin')).toBe(
    'http://web.test',
  );
  const denied = await fetch(`http://127.0.0.1:${port}/health`, {
    headers: { origin: 'http://evil.test' },
  });
  expect(denied.headers.get('access-control-allow-origin')).toBeNull();
}, 30_000); // boots the whole app: slow when other suites share the CPU
