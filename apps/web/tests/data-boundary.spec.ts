import { expect, test, type Page } from '@playwright/test';

let pageErrors: string[];
test.beforeEach(({ page }) => {
	pageErrors = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
});
test.afterEach(() => {
	expect(pageErrors).toEqual([]);
});

function deferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

async function stub(page: Page) {
	const state = { reads: 0, writes: 0, value: 1 };
	await page.route('**/api/v1/_preview/**', async (route) => {
		const request = route.request();
		const account = new URL(request.url()).pathname.split('/')[4];
		if (request.method() === 'POST') {
			state.writes++;
			state.value++;
			await route.fulfill({ json: { data: null } });
		} else {
			state.reads++;
			await route.fulfill({ json: { data: { value: `${account}-${state.value}` } } });
		}
	});
	return state;
}

test('anonymous and SSR views do not issue private reads', async ({ page, request }) => {
	const state = await stub(page);
	const html = await request.get('/dev/data');
	expect(html.status()).toBe(200);
	expect(await html.text()).not.toContain('alice-1');
	await page.goto('/dev/data');
	await expect(page.getByTestId('query-status')).toHaveText('idle');
	await page.getByRole('button', { name: 'Refetch', exact: true }).click();
	await expect(page.getByTestId('query-value')).toHaveText('No private data');
	expect(state.reads).toBe(0);
});

test('query changes load the new key and hide failures instead of stale data', async ({ page }) => {
	const state = await stub(page);
	await page.goto('/dev/data');
	await page.getByRole('button', { name: 'Use Alice' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('alice-1');
	await page.route('**/api/v1/_preview/alice/second', (route) =>
		route.fulfill({ json: { data: { value: 'second resource' } } })
	);
	await page.getByRole('button', { name: 'Change resource' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('second resource');
	await page.route('**/api/v1/_preview/alice/second', (route) =>
		route.fulfill({
			status: 403,
			json: { error: { code: 'FORBIDDEN', message: 'Access changed.' } }
		})
	);
	await page.getByRole('button', { name: 'Refetch', exact: true }).click();
	await expect(page.getByTestId('query-status')).toHaveText('error');
	await expect(page.getByTestId('query-value')).toHaveText('No private data');
	await expect(page.getByRole('alert')).toHaveText('Access changed.');
	expect(state.reads).toBe(1);
});

test('account changes never reuse the previous account as placeholder data', async ({ page }) => {
	await stub(page);
	const gate = deferred();
	await page.route('**/api/v1/_preview/bob/first', async (route) => {
		await gate.promise;
		await route.fulfill({ json: { data: { value: 'bob-private' } } });
	});
	await page.goto('/dev/data');
	await page.getByRole('button', { name: 'Use Alice' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('alice-1');
	await page.getByRole('button', { name: 'Use Bob' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('No private data');
	gate.resolve();
	await expect(page.getByTestId('query-value')).toHaveText('bob-private');
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByTestId('query-value')).toHaveText('No private data');
	await expect(page.getByTestId('query-status')).toHaveText('idle');
});

test('duplicate submissions run once and refresh confirmed data', async ({ page }) => {
	const state = await stub(page);
	await page.goto('/dev/data');
	await page.getByRole('button', { name: 'Use Alice' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('alice-1');
	await page.getByRole('button', { name: 'Submit twice' }).click();
	await expect(page.getByTestId('confirmations')).toHaveText('Confirmed: 1');
	await expect(page.getByTestId('query-value')).toHaveText('alice-2');
	expect(state.writes).toBe(1);
	expect(state.reads).toBe(2);
});

test('failed writes are not retried and retain field feedback', async ({ page }) => {
	await stub(page);
	let writes = 0;
	await page.route('**/api/v1/_preview/alice/write', (route) => {
		writes++;
		return route.fulfill({
			status: 400,
			json: {
				error: {
					code: 'VALIDATION',
					message: 'Check the value.',
					fieldErrors: { value: 'Required' }
				}
			}
		});
	});
	await page.goto('/dev/data');
	await page.getByRole('button', { name: 'Use Alice' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('alice-1');
	await page.getByRole('button', { name: 'Submit twice' }).click();
	await expect(page.getByRole('alert')).toHaveText('Check the value.');
	await expect(page.getByTestId('confirmations')).toHaveText('Confirmed: 0');
	expect(writes).toBe(1);
});

test('a late write from another principal cannot settle the new operation', async ({ page }) => {
	await stub(page);
	const alice = deferred();
	const bob = deferred();
	const released = deferred();
	await page.route('**/api/v1/_preview/alice/write', async (route) => {
		await alice.promise;
		await route.fulfill({ json: { data: null } });
		released.resolve();
	});
	await page.route('**/api/v1/_preview/bob/write', async (route) => {
		await bob.promise;
		await route.fulfill({ json: { data: null } });
	});
	await page.goto('/dev/data');
	await page.getByRole('button', { name: 'Use Alice' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('alice-1');
	await page.getByRole('button', { name: 'Submit twice' }).click();
	await expect(page.getByTestId('pending')).toHaveText('pending');
	await page.getByRole('button', { name: 'Use Bob' }).click();
	await expect(page.getByTestId('query-value')).toHaveText('bob-1');
	await page.getByRole('button', { name: 'Submit twice' }).click();
	alice.resolve();
	await released.promise;
	await expect(page.getByTestId('pending')).toHaveText('pending');
	await expect(page.getByTestId('confirmations')).toHaveText('Confirmed: 0');
	bob.resolve();
	await expect(page.getByTestId('confirmations')).toHaveText('Confirmed: 1');
});

test('two providers do not share query clients', async ({ page }) => {
	await page.goto('/dev/data');
	const result = await page.evaluate(async () => {
		const source = '/src/lib/client/query.svelte.ts';
		const { createAppQueryClient } = await import(source);
		const first = createAppQueryClient();
		const second = createAppQueryClient();
		first.setQueryData(['same-key'], 'first');
		second.setQueryData(['same-key'], 'second');
		const values = [first.getQueryData(['same-key']), second.getQueryData(['same-key'])];
		first.clear();
		second.clear();
		return values;
	});
	expect(result).toEqual(['first', 'second']);
});

test('the data fixture is unavailable in production', async ({ request }) => {
	expect((await request.get('http://127.0.0.1:4179/dev/data')).status()).toBe(404);
});
