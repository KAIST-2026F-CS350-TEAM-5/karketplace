/** Apply the migrations to the test database once, before the integration suites run. */
import { execFileSync } from 'node:child_process';
import { TEST_DATABASE_URL } from '../../vitest.integration.config.js';

export default function setup(): void {
	execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
		env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
		stdio: 'inherit'
	});
}
