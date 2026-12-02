import { expect, test } from '@playwright/test';
import {
	SESSION_COOKIE,
	type CurrentUser,
	type MyActivity,
	type Review,
	type TransactionDetail
} from '@karketplace/contracts';

const now = new Date().toISOString();
const seller = { id: 'seller', displayName: 'Seller Kim' };
const buyer = { id: 'buyer', displayName: 'Buyer Lee' };
const me: CurrentUser = {
	...buyer,
	email: 'buyer@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: now,
	joinedAt: now,
	restrictions: []
};
const listing = {
	id: 'book',
	title: 'History book',
	status: 'COMPLETED',
	category: 'BOOKS',
	exchangeType: 'SALE',
	price: 1000,
	imageUrl: null,
	ownerId: seller.id
} as const;
const tx: TransactionDetail = {
	id: 'book-exchange',
	conversationId: 'book-thread',
	listing,
	provider: seller,
	receiver: buyer,
	status: 'COMPLETED',
	agreed: null,
	pending: null,
	history: [],
	providerConfirmedAt: now,
	receiverConfirmedAt: now,
	completedAt: now,
	canceledAt: null,
	canceledBy: null,
	createdAt: now,
	version: 2,
	reviews: []
};

test('FR-REV-01–06: review a completed exchange, view its public rating and delete once', async ({
	page,
	baseURL,
	context
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'review-fixture', url: baseURL, httpOnly: true }
	]);
	await page.routeWebSocket('**/ws', () => {});
	let review: Review | undefined;
	let alreadyReviewed = false;
	const writes: unknown[] = [];
	await page.route('**/api/v1/**', (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		if (path === '/api/v1/me') return route.fulfill({ json: { data: me } });
		if (path === '/api/v1/me/activity') {
			const data: MyActivity = {
				listings: [],
				requests: [],
				transactions: [
					{
						id: tx.id,
						listing,
						counterpart: seller,
						myRole: 'RECEIVER',
						status: 'COMPLETED',
						agreedAt: now,
						scheduledAt: now,
						completedAt: now,
						updatedAt: now,
						awaitingMyConfirmation: false,
						canReview: !alreadyReviewed
					}
				]
			};
			return route.fulfill({ json: { data } });
		}
		if (path === '/api/v1/transactions/book-exchange')
			return route.fulfill({ json: { data: { ...tx, reviews: review ? [review] : [] } } });
		if (path === '/api/v1/transactions/book-exchange/reviews' && request.method() === 'POST') {
			const input = request.postDataJSON() as { rating: number; comment: string | null };
			writes.push(input);
			alreadyReviewed = true;
			review = {
				id: 'buyer-review',
				transactionId: tx.id,
				reviewer: buyer,
				reviewee: seller,
				revieweeRole: 'SELLER',
				...input,
				createdAt: now,
				listingTitle: listing.title
			};
			return route.fulfill({ status: 201, json: { data: review } });
		}
		if (path === '/api/v1/users/seller')
			return route.fulfill({
				json: {
					data: {
						...seller,
						joinedAt: now,
						suspended: false,
						sellerRating: { average: review?.rating ?? null, count: review ? 1 : 0 },
						buyerRating: { average: null, count: 0 }
					}
				}
			});
		if (path === '/api/v1/users/seller/reviews')
			return route.fulfill({ json: { data: review ? [review] : [], page: { nextCursor: null } } });
		if (path === '/api/v1/reviews/buyer-review' && request.method() === 'DELETE') {
			review = undefined;
			return route.fulfill({ status: 204 });
		}
		return route.fulfill({ status: 404 });
	});

	await page.goto('/transactions/book-exchange');
	await page.getByRole('link', { name: 'Write a review' }).click();
	await page.getByRole('button', { name: 'Post review' }).click();
	await expect(page.getByText('Choose a rating from 1 to 5 stars.')).toBeVisible();
	expect(writes).toHaveLength(0);
	const stars = page.getByRole('radio', { name: '5 stars' });
	await stars.focus();
	await stars.press('Space');
	await page.getByLabel('Comment').fill('  Good exchange  ');
	await page.getByRole('button', { name: 'Post review' }).click();
	await expect(page.getByRole('list', { name: 'Reviews' })).toContainText('Good exchange');
	expect(writes).toEqual([{ rating: 5, comment: 'Good exchange' }]);
	await page.getByRole('link', { name: 'View profile' }).click();
	await expect(page.getByRole('heading', { name: seller.displayName })).toBeVisible();
	await expect(page.getByText('5.0 / 5 · 1 review')).toBeVisible();
	await expect(page.getByText('No ratings yet')).toBeVisible();
	await page.getByRole('button', { name: 'Delete review' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm deletion' }).click();
	await expect(page.getByText('No reviews yet.')).toBeVisible();
	await page.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(page).toHaveURL(/\/transactions\/book-exchange$/);
	await page.goto('/transactions/book-exchange/review');
	await expect(page.getByRole('heading', { name: 'Review unavailable' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Post review' })).toHaveCount(0);
});
