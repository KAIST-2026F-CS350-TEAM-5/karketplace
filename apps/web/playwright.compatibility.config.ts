import { defineConfig, devices } from '@playwright/test';
import baseConfig from './playwright.config.ts';

export default defineConfig({
	...baseConfig,
	grep: /@compatibility\b/,
	outputDir: 'test-results/compatibility',
	reporter: [
		['list'],
		['html', { open: 'never', outputFolder: 'playwright-report/compatibility' }]
	],
	projects: [
		{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
		{ name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }
	]
});
