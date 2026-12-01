import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** The database the integration tests use; CI points it at its PostgreSQL service. */
export const TEST_DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	'postgresql://karketplace:karketplace@localhost:55432/karketplace_test';

const testDatabase = URL.parse(TEST_DATABASE_URL);
if (
	!testDatabase ||
	!['postgresql:', 'postgres:'].includes(testDatabase.protocol) ||
	!['127.0.0.1', 'localhost', '[::1]'].includes(testDatabase.hostname) ||
	testDatabase.pathname !== '/karketplace_test'
) {
	throw new Error('API integration tests require the local throwaway karketplace_test database.');
}

export default defineConfig({
	// Use the contracts source directly, so tests need no `contracts` build first.
	resolve: {
		alias: {
			'@karketplace/contracts': fileURLToPath(
				new URL('../../packages/contracts/src/index.ts', import.meta.url)
			)
		}
	},
	test: {
		include: ['test/integration/**/*.spec.ts'],
		environment: 'node',
		globalSetup: ['test/integration/global-setup.ts'],
		setupFiles: ['reflect-metadata'],
		env: { DATABASE_URL: TEST_DATABASE_URL },
		// One database: run the files one after another.
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 60_000
	}
});
