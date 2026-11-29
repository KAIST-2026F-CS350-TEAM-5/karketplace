import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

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
		include: ['test/unit/**/*.spec.ts'],
		environment: 'node',
		// Nest decorators (@Injectable, @Inject) need the Reflect metadata API.
		setupFiles: ['reflect-metadata']
	}
});
