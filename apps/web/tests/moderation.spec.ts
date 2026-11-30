import { expect, test } from '@playwright/test';
import {
	API_PREFIX,
	SESSION_COOKIE,
	type CurrentUser,
	type ItemRequest,
	type Listing,
	type ModerationActionType,
	type PublicProfile,
	type Report,
	type ReportInput,
	type RestrictionInput
} from '@karketplace/contracts';

const time = '2026-11-20T10:00:00.000Z';
const owner = { id: 'seller', displayName: 'Listing Owner' };
const student: CurrentUser = {
	id: 'reporter',
	role: 'STUDENT',
	displayName: 'Student Reporter',
	email: 'reporter-fixture@kaist.ac.kr',
	verifiedAt: time,
	joinedAt: time,
	restrictions: []
};
const admin: CurrentUser = {
	...student,
	id: 'moderator',
	displayName: 'Moderator',
	email: 'moderator-fixture@kaist.ac.kr',
	role: 'ADMIN'
};
const listing: Listing = {
	id: 'posted-book',
	owner,
	title: 'Chemistry textbook',
	description: 'An old textbook.',
	category: 'BOOKS',
	condition: 'USED',
	exchangeType: 'SALE',
	price: 15000,
	status: 'AVAILABLE',
	images: [],
	createdAt: time,
	updatedAt: time,
	version: 1,
	completedExternally: false
};
const request: ItemRequest = {
	id: 'wanted-book',
	requester: owner,
	title: 'Looking for a textbook',
	description: 'Seeking a used book.',
	category: 'BOOKS',
	maxPrice: null,
	desiredCondition: null,
	deadline: null,
	status: 'ACTIVE',
	closeReason: null,
	createdAt: time,
	updatedAt: time
};
const profile: PublicProfile = {
	...owner,
	joinedAt: time,
	suspended: false,
	sellerRating: { average: null, count: 0 },
	buyerRating: { average: null, count: 0 }
};
const reportPath = '/admin/reports/report-1';

test('FR-MOD-01/02/07: submit reports and keep the queue administrator-only @compatibility', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'report-student-fixture', url: baseURL, httpOnly: true }
	]);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.routeWebSocket('**/ws', () => {});
	const submissions: ReportInput[] = [];
	let adminRequests = 0;
	await page.route('**' + API_PREFIX + '/**', (route) => {
		const httpRequest = route.request();
		const path = new URL(httpRequest.url()).pathname.slice(API_PREFIX.length);
		if (path.startsWith('/admin/')) adminRequests++;
		switch (path) {
			case '/me':
				return route.fulfill({ json: { data: student } });
			case '/me/unread-counts':
				return route.fulfill({ json: { data: { messages: 0, notifications: 0 } } });
			case '/listings':
				return route.fulfill({ json: { data: [listing], page: { nextCursor: null } } });
			case '/listings/posted-book':
				return route.fulfill({ json: { data: listing } });
			case '/requests/wanted-book':
				return route.fulfill({ json: { data: request } });
			case '/users/seller':
				return route.fulfill({ json: { data: profile } });
			case '/users/seller/reviews':
				return route.fulfill({ json: { data: [], page: { nextCursor: null } } });
			case '/reports':
				expect(httpRequest.method()).toBe('POST');
				submissions.push(httpRequest.postDataJSON() as ReportInput);
				return route.fulfill({
					status: 201,
					json: { data: { id: 'report-' + submissions.length } }
				});
			default:
				return route.fulfill({ status: 404 });
		}
	});

	await page.goto('/listings/posted-book');
	await page.getByRole('button', { name: 'Report', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('heading', { name: 'Report listing' })).toBeVisible();
	await dialog.getByLabel('Reason').selectOption('OTHER');
	await dialog.getByRole('button', { name: 'Send report' }).click();
	await expect(dialog.getByText('Tell us briefly what is wrong.')).toBeVisible();
	await expect(dialog.getByLabel('Details')).toBeFocused();
	expect(submissions).toHaveLength(0);
	await dialog.getByLabel('Details').fill('  The item description needs review.  ');
	await dialog.getByRole('button', { name: 'Send report' }).click();
	await expect(page.getByText('Report sent.')).toBeVisible();
	expect(submissions[0]).toEqual({
		targetType: 'LISTING',
		targetId: listing.id,
		reason: 'OTHER',
		details: 'The item description needs review.'
	});

	await page.getByRole('link', { name: owner.displayName }).click();
	await expect(page.getByRole('heading', { name: owner.displayName })).toBeVisible();
	await page.getByRole('button', { name: 'Report', exact: true }).click();
	await expect(dialog.getByRole('heading', { name: 'Report user' })).toBeVisible();
	await dialog.getByLabel('Reason').selectOption('SPAM');
	await dialog.getByRole('button', { name: 'Send report' }).click();
	await expect(page.getByText('Report sent.')).toBeVisible();
	expect(submissions[1]).toEqual({
		targetType: 'USER',
		targetId: owner.id,
		reason: 'SPAM',
		details: null
	});

	await page.goto('/requests/wanted-book');
	await page.getByRole('button', { name: 'Report', exact: true }).click();
	await expect(dialog.getByRole('heading', { name: 'Report request' })).toBeVisible();
	await dialog.getByLabel('Reason').selectOption('MISLEADING');
	await dialog.getByRole('button', { name: 'Send report' }).click();
	await expect(page.getByText('Report sent.')).toBeVisible();
	expect(submissions[2]).toEqual({
		targetType: 'REQUEST',
		targetId: request.id,
		reason: 'MISLEADING',
		details: null
	});

	await page.goto(reportPath);
	await expect(page.getByRole('heading', { name: 'Moderation is unavailable' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(0);
	expect(adminRequests).toBe(0);
});

test('FR-MOD-03–06: review, remove, restrict, lift and resolve from the administrator queue', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'report-admin-fixture', url: baseURL, httpOnly: true }
	]);
	await page.routeWebSocket('**/ws', () => {});
	const report: Report = {
		id: 'report-1',
		reporter: { id: student.id, displayName: student.displayName },
		target: {
			type: 'LISTING',
			id: listing.id,
			title: listing.title,
			status: listing.status,
			owner,
			excerpt: listing.description
		},
		reason: 'MISLEADING',
		details: 'Please review the description.',
		status: 'OPEN',
		createdAt: time,
		resolvedAt: null,
		resolvedBy: null,
		resolutionNote: null,
		actions: [],
		ownerRestrictions: []
	};
	const actions: string[] = [];
	const applied: RestrictionInput[] = [];
	const record = (
		type: ModerationActionType,
		note: string,
		restrictionId: string | null = null
	) => {
		report.actions.push({
			id: 'action-' + report.actions.length,
			type,
			note,
			restrictionId,
			adminId: admin.id,
			createdAt: time
		});
	};
	await page.route('**' + API_PREFIX + '/**', (route) => {
		const httpRequest = route.request();
		const url = new URL(httpRequest.url());
		const path = url.pathname.slice(API_PREFIX.length);
		if (path === '/me') return route.fulfill({ json: { data: admin } });
		if (path === '/me/unread-counts')
			return route.fulfill({ json: { data: { messages: 0, notifications: 0 } } });
		if (path === '/admin/reports') {
			const status = url.searchParams.get('status');
			return route.fulfill({
				json: {
					data: !status || status === report.status ? [report] : [],
					page: { nextCursor: null }
				}
			});
		}
		if (path === reportPath) return route.fulfill({ json: { data: report } });
		if (httpRequest.method() !== 'POST' || !path.startsWith(reportPath + '/'))
			return route.fulfill({ status: 404 });

		const action = path.slice(reportPath.length + 1);
		const input = httpRequest.postDataJSON();
		actions.push(action);
		if (action === 'remove-content') {
			report.target.status = 'REMOVED';
			record('REMOVE_LISTING', input.note);
		} else if (action === 'restrictions') {
			applied.push(input as RestrictionInput);
			const restrictionId = 'restriction-' + applied.length;
			report.ownerRestrictions.push({
				id: restrictionId,
				userId: input.userId,
				scope: input.scope,
				reason: input.reason,
				startsAt: time,
				endsAt:
					input.durationDays === null
						? null
						: new Date(Date.now() + input.durationDays * 86_400_000).toISOString(),
				revokedAt: null,
				createdBy: admin.id,
				reportId: report.id
			});
			record('RESTRICT_USER', 'Restriction applied.', restrictionId);
		} else if (action.endsWith('/lift')) {
			const restriction = report.ownerRestrictions.find(
				(item) => action === 'restrictions/' + item.id + '/lift'
			);
			if (!restriction) return route.fulfill({ status: 404 });
			restriction.revokedAt = time;
			record('LIFT_RESTRICTION', input.note || 'Restriction lifted.', restriction.id);
		} else if (action === 'resolve') {
			report.status = 'RESOLVED';
			report.resolutionNote = input.note;
			report.resolvedAt = time;
			report.resolvedBy = { id: admin.id, displayName: admin.displayName };
		}
		return route.fulfill({ json: { data: report } });
	});

	await page.goto('/admin/reports');
	await expect(
		page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Reports' })
	).toBeVisible();
	await page.getByRole('link', { name: 'Open', exact: true }).click();
	await expect(page).toHaveURL(/status=OPEN$/);
	await page.getByRole('link', { name: /Chemistry textbook/ }).click();
	await expect(page.getByRole('heading', { name: 'Misleading information' })).toBeVisible();
	await expect(page.getByText(report.details!)).toBeVisible();
	const dialog = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Remove content' }).click();
	await dialog.getByRole('button', { name: 'Close' }).click();
	expect(actions).toHaveLength(0);
	await page.getByRole('button', { name: 'Remove content' }).click();
	await dialog.getByLabel('Note for the record').fill('Description confirmed misleading.');
	await dialog.getByRole('button', { name: 'Confirm removal' }).click();
	await expect(page.getByText('Listing removed', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Remove content' })).toHaveCount(0);

	for (const restriction of [
		{ days: 3, label: '3 days' },
		{ days: null, label: 'Permanent until lifted' }
	]) {
		await page.getByRole('button', { name: 'Restrict account' }).click();
		await dialog.getByLabel('Scope').selectOption('COMMUNICATE');
		await dialog.getByLabel('Duration').selectOption({ label: restriction.label });
		await dialog
			.getByLabel('Reason for the restriction')
			.fill('Repeated reports involving messages.');
		await dialog.getByRole('button', { name: 'Apply restriction' }).click();
		await expect(dialog).toHaveCount(0);
		expect(applied.at(-1)).toEqual({
			userId: owner.id,
			scope: 'COMMUNICATE',
			durationDays: restriction.days,
			reason: 'Repeated reports involving messages.'
		});
		await page.getByRole('button', { name: 'Lift restriction' }).click();
		await dialog.getByRole('button', { name: 'Confirm lift' }).click();
		await expect(page.getByRole('button', { name: 'Lift restriction' })).toHaveCount(0);
		await expect(dialog).toHaveCount(0);
	}

	await page.getByRole('button', { name: 'Resolve report' }).click();
	await dialog.getByLabel('Resolution note').fill('Report reviewed and recorded.');
	await dialog.getByRole('button', { name: 'Confirm resolution' }).click();
	await expect(page.getByText('Report reviewed and recorded.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Resolve report' })).toHaveCount(0);
	expect(actions).toEqual([
		'remove-content',
		'restrictions',
		'restrictions/restriction-1/lift',
		'restrictions',
		'restrictions/restriction-2/lift',
		'resolve'
	]);
	await page.getByRole('link', { name: 'Back to reports' }).click();
	await page.getByRole('link', { name: 'Resolved', exact: true }).click();
	await expect(page.getByRole('link', { name: /Chemistry textbook.*Resolved/ })).toBeVisible();
});
