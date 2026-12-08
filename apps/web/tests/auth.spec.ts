import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { API_PREFIX, AUTH_PATHS, SESSION_COOKIE, type CurrentUser } from '@karketplace/contracts';

const email = 'student@kaist.ac.kr';
const password = 'Fixture-password-1';
const newPassword = 'New-fixture-password-2';
const verifyCode = '246810';
const resetCode = '864209';
const account: CurrentUser = {
	id: 'test-student',
	displayName: 'Test Student',
	email,
	role: 'STUDENT',
	verifiedAt: '2026-11-17T00:00:00Z',
	joinedAt: '2026-11-16T00:00:00Z',
	restrictions: []
};

const deny = (
	route: Route,
	status: number,
	code: string,
	message: string,
	fieldErrors?: Record<string, string>
) => route.fulfill({ status, json: { error: { code, message, fieldErrors } } });
const sessionCookie = `${SESSION_COOKIE}=auth-fixture; Path=/; HttpOnly; SameSite=Lax`;
const signedOutCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

/** Browser-side fixture for authentication. Protected reads require the session cookie. */
async function mockApi(context: BrowserContext, registered = true) {
	const state = {
		registered,
		verified: registered,
		password,
		active: false,
		sessionUnavailable: false,
		logoutUnavailable: false,
		requests: [] as string[]
	};
	await context.route(`**${API_PREFIX}/**`, async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname.slice(API_PREFIX.length);
		state.requests.push(`${request.method()} ${path}`);
		if (path === AUTH_PATHS.getMe) {
			if (state.sessionUnavailable) return route.fulfill({ status: 503, body: 'Unavailable' });
			const cookie = await request.headerValue('cookie');
			return cookie?.includes(`${SESSION_COOKIE}=auth-fixture`) && state.active
				? route.fulfill({ json: { data: account } })
				: deny(route, 401, 'UNAUTHENTICATED', 'Sign in to continue.');
		}
		if (path === AUTH_PATHS.logout) {
			if (state.logoutUnavailable) return route.fulfill({ status: 503, body: 'Unavailable' });
			state.active = false;
			return route.fulfill({ status: 204, headers: { 'Set-Cookie': signedOutCookie } });
		}
		const body = request.postDataJSON();
		switch (path) {
			case AUTH_PATHS.register:
				expect(body).toEqual({ name: account.displayName, email, password });
				if (state.registered) {
					return deny(route, 409, 'DUPLICATE_EMAIL', 'An account already exists.', {
						email: 'This email is already registered.'
					});
				}
				state.registered = true;
				return route.fulfill({ status: 201, json: { data: { email: account.email } } });
			case AUTH_PATHS.verifyEmail:
				if (body.code !== verifyCode)
					return deny(route, 400, 'INVALID_CODE', 'Code is incorrect.', {
						code: 'Enter the latest code.'
					});
				state.verified = true;
				return route.fulfill({ status: 204 });
			case AUTH_PATHS.resendVerification:
				return route.fulfill({ json: { data: { retryAfter: 4 } } });
			case AUTH_PATHS.login:
				if (body.email !== email || body.password !== state.password) {
					return deny(route, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
				}
				if (!state.verified) return deny(route, 403, 'UNVERIFIED', 'Verify your email first.');
				state.active = true;
				return route.fulfill({ json: { data: account }, headers: { 'Set-Cookie': sessionCookie } });
			case AUTH_PATHS.requestPasswordReset:
				return route.fulfill({ status: 204 });
			case AUTH_PATHS.resetPassword:
				if (body.code !== resetCode)
					return deny(route, 400, 'EXPIRED_CODE', 'That reset code has expired.');
				expect(body).toEqual({ email, code: resetCode, password: newPassword });
				state.active = false;
				state.password = body.password;
				return route.fulfill({ status: 204 });
			default:
				return route.fulfill({ status: 404 });
		}
	});
	return state;
}

async function signIn(page: Page, pass = password) {
	await page.getByLabel('KAIST email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill(pass);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function expectNoStoredSecrets(page: Page) {
	const browserState = await page.evaluate(() =>
		JSON.stringify({
			url: location.href,
			history: history.state,
			local: { ...localStorage },
			session: { ...sessionStorage },
			readableCookies: document.cookie
		})
	);
	for (const secret of [password, newPassword, verifyCode, resetCode, 'auth-fixture']) {
		expect(browserState).not.toContain(secret);
	}
}

test('FR-AUTH-07/08/11: guest deep link returns after sign-in and session restores on reload', async ({
	page,
	context,
	request
}) => {
	await mockApi(context);
	const gated = await request.get('/account?view=basic', { maxRedirects: 0 });
	expect(gated.status()).toBe(303);
	const next = new URL(gated.headers().location, gated.url());
	expect(next.pathname).toBe('/login');
	expect(next.searchParams.get('next')).toBe('/account?view=basic');

	await page.goto('/account?view=basic');
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	await signIn(page);
	await expect(page).toHaveURL(/\/account\?view=basic$/);
	await expect(page.getByText(account.displayName, { exact: true })).toBeVisible();
	expect((await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE)?.httpOnly).toBe(
		true
	);
	await expectNoStoredSecrets(page);

	const response = await page.reload();
	expect(response?.headers()['cache-control']).toContain('no-store');
	expect(await response?.text()).not.toContain(account.displayName);
	await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
});

test('responsive sign-in keeps labelled controls and the return path on a narrow phone', async ({
	page,
	context
}) => {
	await mockApi(context);
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto('/login?next=%2Faccount%3Fview%3Dmobile');
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeAttached();
	await expect(page.getByPlaceholder('Email')).toHaveAccessibleName('KAIST email');
	await expect(page.getByPlaceholder('Password')).toHaveAccessibleName('Password');
	await expect(page.getByRole('link', { name: 'Sign up', exact: true })).toHaveJSProperty(
		'href',
		new URL('/signup?next=%2Faccount%3Fview%3Dmobile', page.url()).href
	);
	await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveJSProperty(
		'href',
		new URL('/forgot-password?next=%2Faccount%3Fview%3Dmobile', page.url()).href
	);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page.getByLabel('KAIST email')).toBeFocused();
	await signIn(page);
	await expect(page).toHaveURL(/\/account\?view=mobile$/);
});

test('FR-AUTH-01–05/09: registration validates and focuses errors, then verification unlocks login @compatibility', async ({
	page,
	context
}) => {
	const api = await mockApi(context, false);
	await page.goto('/');
	await page.getByRole('link', { name: 'Create an account', exact: true }).click();
	await page.getByLabel('Display name').fill(account.displayName);
	await page.getByLabel('KAIST email').fill('student@example.invalid');
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByLabel('Confirm password').fill(password);
	await page.getByRole('button', { name: 'Create account', exact: true }).click();
	await expect(page.getByLabel('KAIST email')).toBeFocused();
	expect(api.requests).not.toContain(`POST ${AUTH_PATHS.register}`);

	await page.getByLabel('KAIST email').fill(email.toUpperCase());
	await page.getByLabel('Confirm password').fill('incorrect-confirmation');
	await page.getByRole('button', { name: 'Create account', exact: true }).click();
	await expect(page.getByLabel('Confirm password')).toHaveAccessibleDescription(
		'Passwords do not match.'
	);
	await page.getByLabel('Confirm password').fill(password);

	api.registered = true;
	await page.getByRole('button', { name: 'Create account', exact: true }).click();
	await expect(page.getByLabel('KAIST email')).toHaveAccessibleDescription(
		'This email is already registered.'
	);
	api.registered = false;
	await page.getByRole('button', { name: 'Create account', exact: true }).click();
	await expect(page.getByLabel('KAIST email')).toHaveValue(email);
	await expect(page.getByRole('button', { name: /Resend in/ })).toBeDisabled();

	await page.getByLabel('Verification code').fill('111110');
	await page.getByRole('button', { name: 'Verify email', exact: true }).click();
	await expect(page.getByLabel('Verification code')).toHaveAccessibleDescription(
		'Enter the latest code.'
	);
	await page.getByLabel('Verification code').fill(verifyCode);
	await page.getByRole('button', { name: 'Verify email', exact: true }).click();
	await expect(page.getByText('Your email is verified. Sign in to continue.')).toBeVisible();
	expect((await context.cookies()).some((cookie) => cookie.name === SESSION_COOKIE)).toBe(false);
	await signIn(page);
	await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
	await expectNoStoredSecrets(page);
});

test('FR-AUTH-06: resend follows the server delay and blocks another send while waiting', async ({
	page,
	context
}) => {
	const api = await mockApi(context, false);
	await page.clock.install();
	await page.goto('/verify-email');
	await page.getByLabel('KAIST email').fill(email);
	await page.getByRole('button', { name: 'Send a new code' }).click();
	await expect(page.getByText('A new code is on its way.')).toBeVisible();
	await expect(page.getByRole('button', { name: /Resend in/ })).toBeDisabled();
	expect(
		api.requests.filter((request) => request === `POST ${AUTH_PATHS.resendVerification}`)
	).toHaveLength(1);
	await page.clock.fastForward(5000);
	await expect(page.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
});

test('FR-AUTH-04/08: an unverified login opens the code screen with the email filled', async ({
	page,
	context
}) => {
	await mockApi(context, false);
	await page.goto('/login');
	await signIn(page);
	await page.getByRole('link', { name: 'Verify email', exact: true }).click();
	await expect(page).toHaveURL(/\/verify-email$/);
	await expect(page.getByLabel('KAIST email')).toHaveValue(email);
});

test('FR-AUTH-10: recovery gives neutral feedback and returns to login with the new password', async ({
	page,
	context
}) => {
	await mockApi(context);
	for (const address of ['unknown@kaist.ac.kr', email]) {
		await page.goto('/forgot-password');
		await page.getByLabel('KAIST email').fill(address);
		await page.getByRole('button', { name: 'Send reset code' }).click();
		await expect(
			page.getByText('If an account exists for that address, a reset code is on its way.')
		).toBeVisible();
		await expect(page.getByLabel('KAIST email')).toHaveValue(address);
	}
	await page.getByLabel('New password', { exact: true }).fill(newPassword);
	await page.getByLabel('Confirm password').fill(newPassword);
	await page.getByLabel('Reset code').fill('111111');
	await page.getByRole('button', { name: 'Reset password', exact: true }).click();
	await expect(page.getByRole('alert')).toHaveText('That reset code has expired.');
	await page.getByLabel('Reset code').fill(resetCode);
	await page.getByRole('button', { name: 'Reset password', exact: true }).click();
	await expect(
		page.getByText('Your password was reset. Sign in with your new password.')
	).toBeVisible();
	await signIn(page, password);
	await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
	await signIn(page, newPassword);
	await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
	await expectNoStoredSecrets(page);
});

test('FR-AUTH-08: sign-out preserves retry after failure and clears the session across tabs', async ({
	page,
	context
}) => {
	const api = await mockApi(context);
	await page.goto('/login?next=' + encodeURIComponent('https://example.invalid/'));
	await signIn(page);
	await expect(page).toHaveURL(/\/account$/);
	const second = await context.newPage();
	await second.goto('/account');
	await expect(second.getByText(account.displayName, { exact: true })).toBeVisible();

	api.logoutUnavailable = true;
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Karketplace cannot be reached');
	await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();

	api.logoutUnavailable = false;
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page).toHaveURL(/\/login\?next=/);
	await expect(second).toHaveURL(/\/login\?next=/);
	await expect(second.getByText(account.displayName, { exact: true })).toHaveCount(0);
	expect((await context.cookies()).some((cookie) => cookie.name === SESSION_COOKIE)).toBe(false);
});

test('FR-AUTH-07: an unavailable session can be retried and an expired session is removed', async ({
	page,
	context
}) => {
	const api = await mockApi(context);
	await page.goto('/login');
	await signIn(page);
	await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
	api.sessionUnavailable = true;
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Could not check your session' })).toBeVisible();
	await expect(page.getByText(account.displayName, { exact: true })).toHaveCount(0);
	api.sessionUnavailable = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
	api.active = false;
	await page.reload();
	await expect(page).toHaveURL(/\/login\?next=/);
	await expect(page.getByText(account.displayName, { exact: true })).toHaveCount(0);
});
