import { expect, test, type WebSocketRoute } from '@playwright/test';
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
	await expect(page.getByRole('button', { name: 'Confirm handover' })).toHaveCount(0);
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

test('FR-TRANS-03/FR-REV-01: confirm a handover and open reviews after completion @compatibility', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'completion-fixture', url: baseURL, httpOnly: true }
	]);
	const realtime: { socket?: WebSocketRoute } = {};
	await page.routeWebSocket('**/ws', (socket) => {
		realtime.socket = socket;
	});
	const writes: { method: string; body: string | null }[] = [];
	let detail: TransactionDetail = { ...tx, canConfirmCompletion: true };
	await page.route('**/api/v1/**', (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		if (path === '/api/v1/me') return route.fulfill({ json: { data: student } });
		if (path === '/api/v1/transactions/lamp-exchange/completion-confirmations/me') {
			writes.push({ method: request.method(), body: request.postData() });
			detail = { ...detail, providerConfirmedAt: now, canConfirmCompletion: false, version: 2 };
			return route.fulfill({ json: { data: detail } });
		}
		if (path === '/api/v1/transactions/lamp-exchange')
			return route.fulfill({ json: { data: detail } });
		if (path === '/api/v1/me/activity')
			return route.fulfill({
				json: {
					data: {
						...activity,
						transactions: activity.transactions.map((item) => ({
							...item,
							listing: detail.listing,
							status: detail.status,
							canReview: detail.status === 'COMPLETED'
						}))
					}
				}
			});
		return route.fulfill({ status: 404 });
	});

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/transactions/lamp-exchange');
	const handover = page.getByRole('button', { name: 'Confirm handover' });
	const dialog = page.getByRole('alertdialog', { name: 'Confirm the handover?' });
	await handover.click();
	await dialog.getByRole('button', { name: 'Go back' }).click();
	expect(writes).toHaveLength(0);
	await handover.click();
	await dialog.getByRole('button', { name: 'Confirm completion' }).click();
	await expect(page.getByRole('status')).toContainText(
		'You confirmed the handover. Waiting for Interested Student.'
	);
	await expect(handover).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Write a review' })).toHaveCount(0);
	expect(writes).toEqual([{ method: 'PUT', body: null }]);

	await expect.poll(() => !!realtime.socket).toBe(true);
	detail = {
		...detail,
		listing: { ...listing, status: 'COMPLETED' },
		status: 'COMPLETED',
		receiverConfirmedAt: now,
		completedAt: now,
		version: 3
	};
	realtime.socket!.send(
		JSON.stringify({
			type: 'transaction.updated',
			transactionId: tx.id,
			conversationId: tx.conversationId
		})
	);

	await expect(page.getByText('Completed', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Write a review' })).toBeVisible();
	await expect(page.getByText('Waiting for Interested Student.')).toHaveCount(0);
	await page.getByRole('link', { name: 'Transaction history', exact: true }).click();
	await expect(page.getByRole('list', { name: 'Transaction history' })).toContainText('Completed');
});

test('FR-TRANS-03: refresh the transaction when a completion confirmation conflicts', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'completion-conflict', url: baseURL, httpOnly: true }
	]);
	await page.routeWebSocket('**/ws', () => {});
	let detail: TransactionDetail = { ...tx, canConfirmCompletion: true };
	let confirmations = 0;
	await page.route('**/api/v1/**', (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === '/api/v1/me') return route.fulfill({ json: { data: student } });
		if (path === '/api/v1/transactions/lamp-exchange/completion-confirmations/me') {
			confirmations++;
			detail = {
				...detail,
				listing: { ...listing, status: 'AVAILABLE' },
				status: 'CANCELED',
				canceledAt: now,
				canConfirmCompletion: false,
				version: 2
			};
			return route.fulfill({
				status: 409,
				json: { error: { code: 'CONFLICT', message: 'The reservation has been canceled.' } }
			});
		}
		if (path === '/api/v1/transactions/lamp-exchange')
			return route.fulfill({ json: { data: detail } });
		return route.fulfill({ status: 404 });
	});

	await page.goto('/transactions/lamp-exchange');
	await page.getByRole('button', { name: 'Confirm handover' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm completion' }).click();
	await expect(page.getByText('Canceled', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Confirm handover' })).toHaveCount(0);
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	expect(confirmations).toBe(1);
});
