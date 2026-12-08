import { expect, test } from '@playwright/test';

let browserErrors: string[];

test.beforeEach(async ({ page }) => {
	browserErrors = [];
	page.on('pageerror', (error) => browserErrors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') browserErrors.push(message.text());
	});
	await page.goto('/dev/ui');
	await expect(page.getByRole('heading', { name: 'Shared UI', exact: true })).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
});

test.afterEach(() => {
	expect(browserErrors).toEqual([]);
});

test('shell fits mobile, tablet and desktop widths with long content', async ({
	page
}, testInfo) => {
	await page.getByLabel('Display name').fill('A'.repeat(200));
	await expect(page.getByTestId('field-value')).toHaveText(`Field value: ${'A'.repeat(200)}`);
	for (const width of [320, 390, 768, 1440]) {
		await page.setViewportSize({ width, height: 900 });
		await expect
			.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
			.toBeLessThanOrEqual(1);
		await expect(page.getByRole('navigation', { name: 'Primary', exact: true })).toBeVisible({
			visible: width >= 768
		});
		await expect(page.getByRole('navigation', { name: 'Quick', exact: true })).toBeVisible({
			visible: width < 768
		});
		if (width === 390 || width === 1440) {
			await page.screenshot({
				path: testInfo.outputPath(`shared-ui-${width}.png`),
				fullPage: true
			});
		}
	}
});

test('mobile menu traps focus and Escape restores it', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const trigger = page.getByRole('button', { name: 'Open menu' });
	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Menu', exact: true });
	await expect(dialog).toBeVisible();
	for (let i = 0; i < 8; i++) {
		await page.keyboard.press('Tab');
		expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
	}
	await page.keyboard.press('Escape');
	await expect(dialog).not.toBeVisible();
	await expect(trigger).toBeFocused();
});

test('mobile navigation closes the menu and marks the destination', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole('button', { name: 'Open menu' }).click();
	await page
		.getByRole('navigation', { name: 'Menu links' })
		.getByRole('link', { name: 'Forms', exact: true })
		.click();
	await expect(page.getByRole('dialog', { name: 'Menu', exact: true })).not.toBeVisible();
	await expect(page).toHaveURL(/#forms$/);
	await expect(
		page
			.getByRole('navigation', { name: 'Quick', exact: true })
			.getByRole('link', { name: 'Forms', exact: true })
	).toHaveAttribute('aria-current', 'page');
});

test('desktop resize releases an open mobile modal', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole('button', { name: 'Open menu' }).click();
	await expect(page.getByRole('dialog', { name: 'Menu', exact: true })).toBeVisible();
	await page.setViewportSize({ width: 1280, height: 900 });
	await expect(page.getByRole('dialog', { name: 'Menu', exact: true })).not.toBeVisible();
	await expect
		.poll(() => page.evaluate(() => getComputedStyle(document.body).overflow))
		.not.toBe('hidden');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByRole('button', { name: 'Open menu' }).click();
	await expect(page.getByRole('dialog', { name: 'Menu', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Menu', exact: true })).not.toBeVisible();
});

test('form labels, descriptions and errors stay associated with inputs', async ({ page }) => {
	await page.getByText('Display name', { exact: true }).click();
	const name = page.getByRole('textbox', { name: 'Display name', exact: true });
	await expect(name).toBeFocused();
	await name.fill('Dohyun');
	await expect(page.getByTestId('field-value')).toHaveText('Field value: Dohyun');
	const email = page.getByRole('textbox', { name: 'Email address', exact: true });
	await expect(email).toHaveAttribute('aria-invalid', 'true');
	await expect(email).toHaveAccessibleDescription(
		'Use your KAIST address. Enter a valid KAIST email address.'
	);
	await expect(page.getByRole('alert')).toContainText('Correct the email address');
	await page.getByRole('textbox', { name: /Notes/ }).fill('Example notes');
});

test('disabled button and link do not activate or navigate', async ({ page }) => {
	await page.getByRole('button', { name: 'Primary action' }).click();
	await expect(page.getByTestId('activations')).toHaveText('Activations: 1');
	await expect(page.getByRole('button', { name: 'Disabled button', exact: true })).toBeDisabled();
	const link = page.getByRole('link', { name: 'Disabled link', exact: true });
	await expect(link).toHaveAttribute('aria-disabled', 'true');
	await expect(link).not.toHaveAttribute('href');
	await link.dispatchEvent('click');
	await expect(page.getByTestId('disabled-activations')).toHaveText('Disabled activations: 0');
	await expect(page).toHaveURL(/\/dev\/ui$/);
});

test('skip link sends keyboard focus to main content', async ({ page }) => {
	await page.keyboard.press('Tab');
	await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('main')).toBeFocused();
});

test('loading states respect reduced motion', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const skeleton = page.getByTestId('page-skeleton');
	await expect(skeleton).toHaveAttribute('aria-busy', 'true');
	const animation = await skeleton
		.locator('[data-slot="skeleton"]')
		.first()
		.evaluate((el) => getComputedStyle(el).animationName);
	expect(animation).toBe('none');
});

test('production serves the home page and excludes the development preview', async ({
	request
}) => {
	const home = await request.get('http://127.0.0.1:4179');
	expect(home.status()).toBe(200);
	expect(await home.text()).toContain('Payments and item handovers happen outside Karketplace.');
	const preview = await request.get('http://127.0.0.1:4179/dev/ui');
	expect(preview.status()).toBe(404);
});

test('desktop navigation expands on hover and keyboard focus and shifts the main content alongside it', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.mouse.move(700, 500);
	const rail = page.getByRole('navigation', { name: 'Primary', exact: true });
	const label = rail.locator('.market-nav-label').first();
	const main = page.locator('#main');
	await expect(rail).toHaveCSS('width', '80px');
	await expect(label).toHaveCSS('opacity', '0');
	const original = await main.boundingBox();
	await rail.hover();
	await expect(rail).toHaveCSS('width', '192px');
	await expect(label).toHaveCSS('opacity', '1');
	expect((await main.boundingBox())?.x).toBe((original?.x ?? 0) + 112);
	await page.mouse.move(700, 500);
	await expect(rail).toHaveCSS('width', '80px');
	expect((await main.boundingBox())?.x).toBe(original?.x);
	await page.keyboard.press('Tab');
	await rail.getByRole('link').first().focus();
	await expect(rail).toHaveCSS('width', '192px');
	await expect(label).toHaveCSS('opacity', '1');
});
