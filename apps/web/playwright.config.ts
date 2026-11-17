import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	testDir: './tests',
	testMatch: '**/*.spec.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: 2,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL: 'http://127.0.0.1:4178',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
		{
			command: 'pnpm dev --host 127.0.0.1 --port 4178 --strictPort',
			url: 'http://127.0.0.1:4178/dev/ui',
			reuseExistingServer: !process.env.CI,
			timeout: 60_000
		},
		{
			command: 'pnpm start',
			url: 'http://127.0.0.1:4179',
			env: { HOST: '127.0.0.1', PORT: '4179', ORIGIN: 'http://127.0.0.1:4179' },
			reuseExistingServer: !process.env.CI,
			timeout: 30_000
		}
	]
});
