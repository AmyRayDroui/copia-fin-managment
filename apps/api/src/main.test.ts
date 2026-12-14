import { createServer } from 'node:net';
import { expect, it } from 'vitest';

it('boots on PORT and serves /health', async () => {
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
  process.env['PORT'] = String(port);
  await import('./main.js');
  const res = await fetch(`http://127.0.0.1:${port}/health`);
  expect(await res.json()).toEqual({ status: 'ok' });
});
