import { defineConfig } from 'prisma/config';

// Prisma 7 does not read .env; the package scripts pass it with `node --env-file-if-exists=.env`.
// `process.env`, not `env()`: `env()` makes `prisma generate` fail when DATABASE_URL is unset.
export default defineConfig({
	schema: 'prisma/schema.prisma',
	migrations: { path: 'prisma/migrations' },
	datasource: { url: process.env.DATABASE_URL ?? '' }
});
