import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import {
	API_PREFIX,
	AUTH_PATHS,
	SESSION_COOKIE,
	type ArrangementStatus,
	type ConversationDetail,
	type ConversationSummary,
	type CurrentUser,
	type ExchangeArrangement,
	type Message,
	type ProposalInput,
	type TransactionDetail
} from '@karketplace/contracts';

const createdAt = '2026-11-21T00:00:00Z';
const owner = { id: 'owner', displayName: 'Listing Owner' };
const buyer = { id: 'buyer', displayName: 'Interested Student' };
const student: CurrentUser = {
	...owner,
	email: 'owner@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: createdAt,
	joinedAt: createdAt,
	restrictions: []
};
const id = 'lamp-thread';
const path = `/conversations/${id}`;
const incoming: Message = {
	id: 'first-message',
	conversationId: id,
	senderId: buyer.id,
	body: 'Is the lamp available?',
	createdAt
};
const initialThread: ConversationDetail = {
	id,
	subject: {
		kind: 'LISTING',
		listing: {
			id: 'lamp',
			title: 'Desk lamp',
			status: 'AVAILABLE',
			price: 5000,
			exchangeType: 'SALE',
			imageUrl: null,
			category: 'ELECTRONICS',
			ownerId: owner.id
		}
	},
	owner,
	counterpart: buyer,
	messages: [incoming],
	lock: null,
	transaction: null,
	canStartExchange: true
};

test('FR-MSG-01–06: read, retry, live delivery, reconnect and thread closure @compatibility', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'conversation-fixture', url: baseURL, httpOnly: true }
	]);
	const thread = {
		...initialThread,
		messages: [
			{
				...incoming,
				id: 'own-proposal',
				senderId: null,
				actorId: owner.id,
				body: 'You proposed a meeting time.'
			},
			{
				...incoming,
				id: 'other-proposal',
				senderId: null,
				actorId: buyer.id,
				body: 'The other student proposed a meeting time.'
			},
			{
				...incoming,
				id: 'own-withdrawal',
				senderId: null,
				actorId: owner.id,
				body: 'You withdrew your proposal.'
			},
			{
				...incoming,
				id: 'other-withdrawal',
				senderId: null,
				actorId: buyer.id,
				body: 'The other student withdrew their proposal.'
			},
			...initialThread.messages
		]
	};
	const sockets: WebSocketRoute[] = [];
	const sends: { body: string; clientMessageId: string }[] = [];
	let unread = 1;
	let readAttempts = 0;
	await page.routeWebSocket('**/ws', (socket) => {
		sockets.push(socket);
	});
	await context.route(`**${API_PREFIX}/**`, async (route) => {
		const pathname = new URL(route.request().url()).pathname.slice(API_PREFIX.length);
		if (pathname === AUTH_PATHS.getMe) return route.fulfill({ json: { data: student } });
		if (pathname === '/conversations') {
			const summary: ConversationSummary = {
				id,
				subject: thread.subject,
				counterpart: buyer,
				lastMessage: thread.messages.at(-1) ?? null,
				unreadCount: unread,
				updatedAt: createdAt,
				readOnly: !!thread.lock
			};
			return route.fulfill({ json: { data: [summary], page: { nextCursor: null } } });
		}
		if (pathname === path) return route.fulfill({ json: { data: thread } });
		if (pathname === `${path}/read` && route.request().method() === 'PUT') {
			unread = 0;
			readAttempts++;
			return route.fulfill({ status: 204 });
		}
		if (pathname === `${path}/messages` && route.request().method() === 'POST') {
			const input = route.request().postDataJSON() as (typeof sends)[number];
			sends.push(input);
			const message = {
				...incoming,
				id: input.clientMessageId,
				senderId: student.id,
				body: input.body
			};
			if (!thread.messages.some((existing) => existing.id === message.id))
				thread.messages.push(message);
			// Simulate the API storing the message before its response is lost.
			if (sends.length === 1) return route.abort('failed');
			return route.fulfill({ status: 201, json: { data: message } });
		}
		return route.fulfill({ status: 404 });
	});

	await page.goto('/conversations');
	const conversation = page.getByRole('list', { name: 'Conversations' }).getByRole('link');
	await expect(conversation).toContainText('1 unread');
	await expect(conversation).toContainText('Desk lamp');
	await conversation.click();
	await expect(page.getByRole('heading', { name: buyer.displayName })).toBeVisible();
	await expect(
		page.getByRole('link', { name: 'Listing · Desk lamp', exact: true })
	).toHaveAttribute('href', '/listings/lamp');
	const history = page.getByRole('log', { name: 'Message history' });
	await expect(history).toContainText(incoming.body);
	const ownNotice = history.getByText('You proposed a meeting time.', { exact: true });
	const otherNotice = history.getByText('The other student proposed a meeting time.', {
		exact: true
	});
	await expect(ownNotice).toHaveCSS('font-weight', '600');
	await expect(ownNotice).toHaveCSS('color', 'rgb(255, 255, 255)');
	await expect(ownNotice.locator('..')).toHaveAttribute('data-own', 'true');
	await expect(otherNotice.locator('..')).toHaveAttribute('data-own', 'false');
	await expect(otherNotice).toHaveCSS('font-weight', '600');
	const ownWithdrawal = history.getByText('You withdrew your proposal.', { exact: true });
	const otherWithdrawal = history.getByText('The other student withdrew their proposal.', {
		exact: true
	});
	await expect(ownWithdrawal.locator('..')).toHaveAttribute('data-own', 'true');
	await expect(ownWithdrawal).toHaveCSS('font-weight', '600');
	await expect(ownWithdrawal).toHaveCSS('color', 'rgb(255, 255, 255)');
	await expect(otherWithdrawal.locator('..')).toHaveAttribute('data-own', 'false');
	await expect(otherWithdrawal).toHaveCSS('font-weight', '600');
	await expect.poll(() => readAttempts).toBe(1);
	await expect.poll(() => sockets.length).toBe(1);

	const composer = page.getByRole('textbox', { name: 'Message' });
	await page.evaluate(() => document.fonts.ready);
	const panel = page.locator('.market-thread');
	await expect
		.poll(async () => {
			const box = await panel.boundingBox();
			return Math.abs((box ? box.y + box.height : 0) - ((page.viewportSize()?.height ?? 0) - 24));
		})
		.toBeLessThanOrEqual(1);
	const send = page.getByRole('button', { name: 'Send message' });
	await expect(composer).toHaveAccessibleDescription(
		'Keep passwords, verification codes and private contact details out of chat.'
	);
	await send.click();
	await expect(composer).toBeFocused();
	expect(sends).toHaveLength(0);
	await composer.fill('Draft');
	await composer.press('Shift+Enter');
	await expect(composer).toHaveValue('Draft\n');
	expect(sends).toHaveLength(0);
	await composer.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
	expect(sends).toHaveLength(0);
	await composer.fill('  Yes, it is.  ');
	await composer.press('Enter');
	await expect(page.getByRole('alert')).toContainText('cannot be reached');
	await expect(composer).toHaveValue('  Yes, it is.  ');
	await composer.press('Enter');
	await expect(composer).toHaveValue('');
	await expect(history.getByText('Yes, it is.', { exact: true })).toHaveCount(1);
	expect(sends).toHaveLength(2);
	expect(sends[0]).toEqual(sends[1]);

	const reply = { ...incoming, id: 'live-reply', body: 'Can I pick it up today?' };
	thread.messages.push(reply);
	sockets[0].send(
		JSON.stringify({ type: 'message.created', conversationId: id, messageId: reply.id })
	);
	await expect(history).toContainText(reply.body);
	await expect.poll(() => readAttempts).toBe(2);
	thread.lock = 'SUBJECT_INACTIVE';
	sockets[0].close();
	await expect.poll(() => sockets.length).toBe(2);
	await expect(page.getByText('Read-only conversation')).toBeVisible();
	await expect(composer).toHaveCount(0);
	await page.getByRole('link', { name: 'Back to messages' }).click();
	await expect(conversation).toContainText('Read only');
	await expect(conversation).not.toContainText('unread');
});

type ExchangeFixture = {
	thread: ConversationDetail;
	proposals: ProposalInput[];
	replyPaths: string[];
	socket?: WebSocketRoute;
};

function proposedTransaction(
	input: ProposalInput,
	proposedBy: string,
	previous: TransactionDetail | null = null
): TransactionDetail {
	if (initialThread.subject.kind !== 'LISTING') throw new Error('Expected a listing fixture');
	const arrangement: ExchangeArrangement = {
		id: 'meetup-' + ((previous?.history.length ?? 0) + 1),
		transactionId: 'lamp-exchange',
		proposedBy,
		scheduledAt: input.scheduledAt,
		location: input.location,
		note: input.note ?? null,
		status: 'PROPOSED',
		createdAt,
		decidedAt: null
	};
	return {
		id: arrangement.transactionId,
		conversationId: id,
		listing: initialThread.subject.listing,
		provider: owner,
		receiver: buyer,
		status: previous?.agreed ? 'AGREED' : 'PROPOSED',
		agreed: previous?.agreed ?? null,
		pending: arrangement,
		history: [...(previous?.history ?? []), arrangement],
		providerConfirmedAt: null,
		receiverConfirmedAt: null,
		completedAt: null,
		canceledAt: null,
		canceledBy: null,
		createdAt,
		version: (previous?.version ?? 0) + 1,
		reviews: []
	};
}

function finishProposal(tx: TransactionDetail, status: ArrangementStatus): TransactionDetail {
	if (!tx.pending) throw new Error('Expected a pending proposal');
	const arrangement: ExchangeArrangement = { ...tx.pending, status, decidedAt: createdAt };
	const agreed = status === 'ACCEPTED' ? arrangement : tx.agreed;
	return {
		...tx,
		status: agreed ? 'AGREED' : 'CANCELED',
		listing: { ...tx.listing, status: agreed ? 'RESERVED' : 'AVAILABLE' },
		agreed,
		pending: null,
		history: tx.history.map((item) => (item.id === arrangement.id ? arrangement : item)),
		version: tx.version + 1
	};
}

async function mockExchange(
	page: Page,
	baseURL: string | undefined,
	transaction: TransactionDetail | null = null
): Promise<ExchangeFixture> {
	const state: ExchangeFixture = {
		thread: { ...initialThread, transaction },
		proposals: [],
		replyPaths: []
	};
	await page
		.context()
		.addCookies([
			{ name: SESSION_COOKIE, value: 'exchange-fixture', url: baseURL, httpOnly: true }
		]);
	await page.routeWebSocket('**/ws', (socket) => {
		state.socket = socket;
	});
	await page.route('**/api/v1/**', (route) => {
		const request = route.request();
		const pathname = new URL(request.url()).pathname.slice(API_PREFIX.length);
		const tx = state.thread.transaction;
		if (pathname === AUTH_PATHS.getMe) return route.fulfill({ json: { data: student } });
		if (pathname === path) return route.fulfill({ json: { data: state.thread } });
		if (pathname === '/conversations')
			return route.fulfill({ json: { data: [], page: { nextCursor: null } } });
		if (pathname === path + '/read') return route.fulfill({ status: 204 });
		if (pathname === path + '/proposals' && request.method() === 'POST') {
			const input = request.postDataJSON() as ProposalInput;
			state.proposals.push(input);
			if (input.location === 'Closed lobby')
				return route.fulfill({
					status: 400,
					json: {
						error: {
							code: 'VALIDATION',
							message: 'Check the proposal details.',
							fieldErrors: { location: 'Choose another meeting place.' }
						}
					}
				});
			state.thread.transaction = proposedTransaction(input, student.id, tx);
			return route.fulfill({ status: 201, json: { data: state.thread.transaction } });
		}
		if (tx && pathname === '/transactions/' + tx.id) return route.fulfill({ json: { data: tx } });
		if (tx?.pending && request.method() === 'POST') {
			const pendingPath = '/arrangements/' + tx.pending.id;
			const outcome = {
				[pendingPath + '/accept']: 'ACCEPTED',
				[pendingPath + '/reject']: 'REJECTED',
				[pendingPath + '/withdraw']: 'CANCELED'
			} as const;
			const decision = outcome[pathname];
			if (decision) {
				state.replyPaths.push(pathname);
				state.thread.transaction = finishProposal(tx, decision);
				return route.fulfill({ json: { data: state.thread.transaction } });
			}
		}
		return route.fulfill({
			status: 404,
			json: { error: { code: 'NOT_FOUND', message: 'This exchange is unavailable.' } }
		});
	});
	return state;
}

const future = () => {
	const instant = new Date(Date.now() + 48 * 60 * 60 * 1000);
	instant.setUTCSeconds(0, 0);
	return {
		utc: instant.toISOString(),
		koreanLocal: new Date(instant.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16)
	};
};

test('the thread fills the available height and keeps its composer visible when history scrolls', async ({
	page,
	baseURL
}) => {
	const fixture = await mockExchange(page, baseURL);
	const composer = page.getByRole('textbox', { name: 'Message', exact: true });
	const history = page.getByRole('log', { name: 'Message history' });
	await page.setViewportSize({ width: 1707, height: 824 });
	await page.goto(path);
	await expect(composer).toBeInViewport({ ratio: 1 });

	const viewportGap = () =>
		page
			.locator('.market-thread')
			.evaluate((panel) => innerHeight - panel.getBoundingClientRect().bottom);
	const initialGap = await viewportGap();
	expect(initialGap).toBeGreaterThanOrEqual(0);
	expect(initialGap).toBeLessThanOrEqual(32);

	fixture.thread.messages = Array.from({ length: 40 }, (_, index) => ({
		...incoming,
		id: `history-${index + 1}`,
		body: `Previous message ${index + 1}`
	}));
	for (const viewport of [
		{ width: 1707, height: 824 },
		{ width: 390, height: 844 }
	]) {
		await page.setViewportSize(viewport);
		await page.reload();
		await expect(history.getByText('Previous message 40', { exact: true })).toBeInViewport();
		await expect(composer).toBeInViewport({ ratio: 1 });
		const gap = await viewportGap();
		expect(gap).toBeGreaterThanOrEqual(0);
		expect(gap).toBeLessThanOrEqual(32);
		await history.evaluate((box) => (box.scrollTop = 0));
		await expect(history.getByText('Previous message 1', { exact: true })).toBeInViewport();
		await expect(composer).toBeInViewport({ ratio: 1 });
	}
});

test('FR-EX-01: propose in Korea time and keep the input after a validation error', async ({
	page,
	baseURL
}) => {
	const fixture = await mockExchange(page, baseURL);
	await page.setViewportSize({ width: 402, height: 844 });
	await page.goto(path);
	await expect(
		page.getByText('Any payment and the item handover take place outside Karketplace.')
	).toBeVisible();
	await page.getByRole('button', { name: 'Propose a meetup' }).click();
	const dialog = page.getByRole('dialog');
	const time = dialog.getByLabel('Date and time (KST)');
	const place = dialog.getByLabel('Meeting place');
	await expect(place).toHaveAccessibleDescription(
		'Choose a public campus spot and leave out room numbers and private addresses.'
	);
	const send = dialog.getByRole('button', { name: 'Send proposal' });
	await send.click();
	await expect(dialog.getByText('Choose a date and time.')).toBeVisible();
	await expect(time).toBeFocused();
	expect(fixture.proposals).toHaveLength(0);

	const date = future();
	await time.fill(date.koreanLocal);
	await place.fill('Closed lobby');
	await send.click();
	await expect(dialog.getByText('Choose another meeting place.')).toBeVisible();
	await expect(place).toBeFocused();
	await expect(time).toHaveValue(date.koreanLocal);
	await expect(place).toHaveValue('Closed lobby');

	await place.fill('  Library entrance  ');
	await send.click();
	await expect(dialog).toHaveCount(0);
	expect(fixture.proposals.at(-1)).toEqual({
		scheduledAt: date.utc,
		location: 'Library entrance',
		note: null
	});
	const exchange = page.getByRole('region', { name: 'Exchange', exact: true });
	await expect(exchange.getByText('Your proposal · waiting for reply')).toBeVisible();
	await expect(exchange.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0);
	await exchange.getByRole('button', { name: 'Withdraw proposal' }).click();
	await expect(exchange.getByText('Canceled', { exact: true })).toBeVisible();
	expect(fixture.replyPaths[0]).toMatch(/\/withdraw$/);
});

test('FR-EX-02: hide the exchange details in chat and still see what needs a reply', async ({
	page,
	baseURL
}) => {
	const date = future();
	const pending = proposedTransaction({ scheduledAt: date.utc, location: 'N1 lobby' }, buyer.id);
	await mockExchange(page, baseURL, pending);
	await page.goto(path);
	const exchange = page.getByRole('region', { name: 'Exchange', exact: true });
	const history = page.getByRole('log', { name: 'Message history' });
	const accept = exchange.getByRole('button', { name: 'Accept', exact: true });
	const hide = exchange.getByRole('button', { name: 'Hide details' });
	const show = exchange.getByRole('button', { name: 'Show details' });
	await expect(accept).toBeVisible();
	await expect(hide).toHaveAttribute('aria-expanded', 'true');
	const expandedHistory = (await history.boundingBox())?.height ?? 0;

	await hide.click();
	await expect(accept).toBeHidden();
	await expect(show).toHaveAttribute('aria-expanded', 'false');
	await expect(exchange.getByText('A meetup proposal is waiting for your reply.')).toBeVisible();
	await expect
		.poll(async () => (await history.boundingBox())?.height ?? 0)
		.toBeGreaterThan(expandedHistory + 100);

	await page.reload();
	await expect(show).toBeVisible();
	await expect(accept).toBeHidden();
	await show.click();
	await accept.click();
	await expect(exchange.getByText('Meetup confirmed', { exact: true })).toBeVisible();
	await hide.click();
	await expect(exchange.getByText(/KST · N1 lobby$/)).toBeVisible();
	await expect(exchange.getByText('Agreed time and place')).toBeHidden();
});

test('FR-EX-02/03: accept, suggest a change and refresh transaction history', async ({
	page,
	baseURL
}) => {
	const date = future();
	const pending = proposedTransaction({ scheduledAt: date.utc, location: 'N1 lobby' }, buyer.id);
	const fixture = await mockExchange(page, baseURL, pending);
	await page.goto(path);
	const exchange = page.getByRole('region', { name: 'Exchange', exact: true });
	await exchange.getByRole('button', { name: 'Accept', exact: true }).click();
	await expect(exchange.getByText('Meetup confirmed', { exact: true })).toBeVisible();
	expect(fixture.replyPaths[0]).toMatch(/\/accept$/);
	await exchange.getByRole('button', { name: 'Suggest another time or place' }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByLabel('Date and time (KST)')).toHaveValue(date.koreanLocal);
	await expect(dialog.getByLabel('Meeting place')).toHaveValue('N1 lobby');
	await dialog.getByLabel('Meeting place').fill('Student Center lobby');
	await dialog.getByRole('button', { name: 'Send proposal' }).click();
	await expect(dialog).toHaveCount(0);
	await exchange.getByRole('link', { name: 'View transaction details' }).click();
	await expect(
		page.getByText('Any payment and the item handover take place outside Karketplace.')
	).toBeVisible();
	const history = page.getByRole('region', { name: 'Arrangement history' });
	await expect(history.getByText('Pending')).toBeVisible();
	await expect(history.getByText('Student Center lobby')).toBeVisible();
	await expect(history.getByText('Accepted')).toBeVisible();
	await expect.poll(() => !!fixture.socket).toBe(true);

	const change = fixture.thread.transaction;
	if (!change) throw new Error('Expected the submitted change');
	fixture.thread.transaction = finishProposal(change, 'REJECTED');
	fixture.socket?.send(
		JSON.stringify({ type: 'transaction.updated', transactionId: change.id, conversationId: id })
	);
	await expect(history.getByText('Declined')).toBeVisible();
	await expect(page.getByRole('region', { name: 'Agreed time and place' })).toContainText(
		'N1 lobby'
	);

	await page.goto('/transactions/unavailable');
	await expect(page.getByRole('heading', { name: 'Transaction unavailable' })).toBeVisible();
	await expect(page.getByText('N1 lobby')).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Back to messages' })).toBeVisible();
});
