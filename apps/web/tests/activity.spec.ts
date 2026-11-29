import { expect, test } from '@playwright/test';
import {
	SESSION_COOKIE,
	type CurrentUser,
	type MyActivity,
	type TransactionDetail
} from '@karketplace/contracts';

const now = new Date().toISOString();
const student: CurrentUser = {
	id: 'owner',
	displayName: 'Listing Owner',
	email: 'owner@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: now,
	joinedAt: now,
	restrictions: []
};
const { id, displayName } = student;
const provider = { id, displayName };
const receiver = { id: 'buyer', displayName: 'Interested Student' };
const listing = {
	id: 'lamp',
	title: 'Desk lamp',
	category: 'ELECTRONICS',
	status: 'RESERVED',
	exchangeType: 'SALE',
	price: 5000,
	imageUrl: null,
	ownerId: provider.id
} as const;
const tx: TransactionDetail = {
	id: 'lamp-exchange',
	conversationId: 'lamp-thread',
	listing,
	provider,
	receiver,
	status: 'AGREED',
	agreed: null,
	pending: null,
	history: [],
	providerConfirmedAt: null,
	receiverConfirmedAt: null,
	completedAt: null,
	canceledAt: null,
	canceledBy: null,
	createdAt: now,
	version: 1,
	reviews: []
};
const activity: MyActivity = {
	listings: [
		{
			...listing,
			owner: provider,
			condition: 'USED',
			description: 'A useful lamp',
			images: [],
			createdAt: now,
			updatedAt: now,
			version: 1,
			completedExternally: false
		}
	],
	requests: [
		{
			id: 'notebooks',
			requester: provider,
			title: 'Notebooks',
			description: 'Two notebooks',
			category: null,
			maxPrice: null,
			desiredCondition: null,
			deadline: null,
			status: 'FULFILLED',
			closeReason: 'FULFILLED_BY_OWNER',
			createdAt: now,
			updatedAt: now
		}
	],
	transactions: [
		{
			id: tx.id,
			listing,
			counterpart: receiver,
			myRole: 'PROVIDER',
			status: 'AGREED',
			agreedAt: now,
			scheduledAt: now,
			completedAt: null,
			updatedAt: now,
			awaitingMyConfirmation: true,
			canReview: false
		}
	]
};

test('FR-TRANS-04/06: browse personal activity and confirm a cancellation', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'activity-fixture', url: baseURL, httpOnly: true }
	]);
	await page.routeWebSocket('**/ws', () => {});
	let canceled = false;
	let activityReads = 0;
	await page.route('**/api/v1/**', (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		if (path === '/api/v1/me') return route.fulfill({ json: { data: student } });
		if (path === '/api/v1/me/activity') {
			activityReads++;
			if (activityReads === 1) return route.abort('failed');
			return route.fulfill({
				json: {
					data: {
						...activity,
						transactions: activity.transactions.map((item) => ({
							...item,
							status: canceled ? 'CANCELED' : item.status
						}))
					}
				}
			});
		}
		if (path === '/api/v1/transactions/lamp-exchange/cancel' && request.method() === 'POST') {
			canceled = true;
			return route.fulfill({ json: { data: { ...tx, status: 'CANCELED', canceledAt: now } } });
		}
		if (path === '/api/v1/transactions/lamp-exchange')
			return route.fulfill({
				json: { data: canceled ? { ...tx, status: 'CANCELED', canceledAt: now } : tx }
			});
		return route.fulfill({ status: 404 });
	});

	await page.setViewportSize({ width: 402, height: 850 });
	await page.goto('/account');
	await page.getByRole('link', { name: 'My activity', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Activity could not be loaded' })).toBeVisible();
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('list', { name: 'My listings' })).toContainText('Desk lamp');
	const tabs = page.getByRole('navigation', { name: 'My activity' });
	await tabs.getByRole('link', { name: 'My requests' }).click();
	await expect(page.getByRole('list', { name: 'My requests' })).toContainText('Fulfilled');
	await tabs.getByRole('link', { name: 'Transaction history' }).click();
	await page.getByRole('searchbox', { name: 'Search transaction history' }).fill('books');
	await expect(page.getByText('No matching exchanges.')).toBeVisible();
	await page.getByRole('searchbox', { name: 'Search transaction history' }).fill('lamp');
	await page
		.getByRole('list', { name: 'Transaction history' })
		.getByRole('link', { name: /Desk lamp/ })
		.click();
	await page.getByRole('button', { name: 'Cancel exchange' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Go back' }).click();
	expect(canceled).toBe(false);
	await page.getByRole('button', { name: 'Cancel exchange' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm cancellation' }).click();
	await expect(page.getByText('Canceled', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Cancel exchange' })).toHaveCount(0);
	await page.getByRole('link', { name: 'Transaction history', exact: true }).click();
	await expect(page.getByRole('list', { name: 'Transaction history' })).toContainText('Canceled');
});
