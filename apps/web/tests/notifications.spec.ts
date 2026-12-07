import { expect, test, type Locator, type WebSocketRoute } from '@playwright/test';
import { SESSION_COOKIE, type AppNotification, type CurrentUser } from '@karketplace/contracts';

const time = '2026-11-20T10:00:00.000Z';
const student: CurrentUser = {
	id: 'notified-student',
	role: 'STUDENT',
	displayName: 'Notified Student',
	email: 'notifications-fixture@kaist.ac.kr',
	verifiedAt: time,
	joinedAt: time,
	restrictions: []
};
const arrangement: AppNotification = {
	id: 'arrangement',
	type: 'ARRANGEMENT_CONFIRMED',
	title: 'Meetup confirmed',
	body: 'Your exchange meetup is confirmed.',
	href: '/account',
	createdAt: time,
	readAt: null
};

test('FR-MSG-04 and FR-EX-04: browse the inbox, open an alert and refresh unread badges @compatibility', async ({
	page,
	context,
	baseURL
}) => {
	if (!baseURL) throw new Error('Playwright baseURL is required.');
	await page.setViewportSize({ width: 390, height: 844 });
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'inbox-fixture', url: baseURL, httpOnly: true }
	]);

	let socket: WebSocketRoute | undefined;
	await page.routeWebSocket('**/ws', (route) => {
		socket = route;
	});

	const inbox: AppNotification[] = [
		{ ...arrangement },
		{ ...arrangement, id: 'older', title: 'Earlier alert', readAt: time }
	];
	let failInbox = true;
	let individualReads = 0;
	let bulkReads = 0;
	await page.route('**/api/v1/**', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		switch (url.pathname) {
			case '/api/v1/me':
				return route.fulfill({ json: { data: student } });
			case '/api/v1/me/unread-counts':
				return route.fulfill({
					json: {
						data: { notifications: inbox.filter((item) => !item.readAt).length, messages: 2 }
					}
				});
			case '/api/v1/notifications':
				if (failInbox) {
					failInbox = false;
					return route.fulfill({
						status: 500,
						json: { error: { code: 'UNKNOWN', message: 'Could not load the inbox.' } }
					});
				}
				return route.fulfill({
					json:
						url.searchParams.get('cursor') === 'older'
							? { data: inbox.filter((item) => item.id === 'older'), page: { nextCursor: null } }
							: { data: inbox.filter((item) => item.id !== 'older'), page: { nextCursor: 'older' } }
				});
			case '/api/v1/notifications/arrangement/read':
				expect(request.method()).toBe('PUT');
				inbox.find((item) => item.id === 'arrangement')!.readAt = time;
				individualReads++;
				return route.fulfill({ status: 204 });
			case '/api/v1/notifications/read-all':
				expect(request.method()).toBe('POST');
				for (const item of inbox) item.readAt ??= time;
				bulkReads++;
				return route.fulfill({ status: 204 });
			default:
				return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Not found.' } });
		}
	});

	await page.goto('/notifications');
	await expect(page.getByText('Could not load the inbox.')).toBeVisible();
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.mouse.move(0, 0);
	const markAll = page.getByRole('button', { name: 'Mark all as read' });
	const nextPage = page.getByRole('link', { name: 'Next page' });
	await expect(page.getByText(arrangement.title)).toHaveCSS('font-size', '16px');
	await expect(page.getByText(arrangement.body, { exact: true })).toHaveCSS('font-size', '16px');
	await expect(markAll).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expect(nextPage).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expect(page.getByRole('link', { name: 'Notifications, 1 unread' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Messages, 2 unread' })).toBeVisible();
	await nextPage.click();
	await expect(page.getByRole('button', { name: /Earlier alert/ })).toBeVisible();
	await page.getByRole('link', { name: 'First page' }).click();
	await page.getByRole('button', { name: /Meetup confirmed.*unread/ }).click();
	await expect(page).toHaveURL(/\/account$/);
	expect(individualReads).toBe(1);

	await page.getByRole('link', { name: 'Notifications', exact: true }).click();
	await expect(page.getByRole('button', { name: /Meetup confirmed/ })).toBeVisible();
	await expect.poll(() => Boolean(socket)).toBe(true);
	inbox.unshift({
		...arrangement,
		id: 'new-message',
		type: 'MESSAGE',
		title: 'New message',
		body: 'There is a new message in your chat.',
		href: '/conversations'
	});
	socket!.send(JSON.stringify({ type: 'notification.created', notificationId: 'new-message' }));
	await expect(page.getByRole('button', { name: /New message.*unread/ })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Notifications, 1 unread' })).toBeVisible();
	await markAll.click();
	await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: /New message.*unread/ })).toHaveCount(0);
	expect(bulkReads).toBe(1);
});

test('FR-MSG-04: unread counts stay whole beside the desktop navigation icons', async ({
	page,
	context,
	baseURL
}) => {
	if (!baseURL) throw new Error('Playwright baseURL is required.');
	await page.setViewportSize({ width: 1440, height: 900 });
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'badge-fixture', url: baseURL, httpOnly: true }
	]);
	await page.routeWebSocket('**/ws', () => {});
	await page.route('**/api/v1/**', (route) => {
		switch (new URL(route.request().url()).pathname) {
			case '/api/v1/me':
				return route.fulfill({ json: { data: student } });
			case '/api/v1/me/unread-counts':
				return route.fulfill({ json: { data: { notifications: 12, messages: 12 } } });
			case '/api/v1/notifications':
				return route.fulfill({ json: { data: [], page: { nextCursor: null } } });
			default:
				return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'Not found.' } });
		}
	});

	await page.goto('/notifications');
	await page.mouse.move(700, 500);
	const rail = page.getByRole('navigation', { name: 'Primary', exact: true });
	const messages = rail.getByRole('link', { name: 'Messages, 12 unread' }).getByText('12');
	const notifications = page
		.getByRole('link', { name: 'Notifications, 12 unread' })
		.getByText('12');
	await expect(rail).toHaveCSS('width', '80px');
	await expect(messages).toBeVisible();
	expect(await paintedCorners(messages)).toBe(4);
	expect(await paintedCorners(notifications)).toBe(4);

	await rail.hover();
	await expect(rail).toHaveCSS('width', '192px');
	expect(await paintedCorners(messages)).toBe(4);
});

/** How many corners of a count's digits the page paints, rather than clipping away. */
function paintedCorners(count: Locator) {
	return count.evaluate((element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const { left, right, top, bottom } = range.getBoundingClientRect();
		return [
			[left + 1, top + 1],
			[right - 1, top + 1],
			[left + 1, bottom - 1],
			[right - 1, bottom - 1]
		].filter(([x, y]) => element.contains(document.elementFromPoint(x!, y!))).length;
	});
}
