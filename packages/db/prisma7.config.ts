import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Load the repo-root .env (if any) when run from packages/db.
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

export default defineConfig({
  schema: 'schema',
  migrations: { path: 'migrations' },
  datasource: { url: process.env['DATABASE_URL'] },
});
