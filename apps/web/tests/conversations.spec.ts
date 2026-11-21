import { expect, test, type WebSocketRoute } from '@playwright/test';
import {
	API_PREFIX,
	AUTH_PATHS,
	SESSION_COOKIE,
	type ConversationDetail,
	type ConversationSummary,
	type CurrentUser,
	type Message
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

test('FR-MSG-01–06: read, retry, live delivery, reconnect and thread closure', async ({
	page,
	context,
	baseURL
}) => {
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'conversation-fixture', url: baseURL, httpOnly: true }
	]);
	const thread = { ...initialThread, messages: [...initialThread.messages] };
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
	await expect.poll(() => readAttempts).toBe(1);
	await expect.poll(() => sockets.length).toBe(1);

	const composer = page.getByRole('textbox', { name: 'Message' });
	const send = page.getByRole('button', { name: 'Send message' });
	await send.click();
	await expect(composer).toBeFocused();
	expect(sends).toHaveLength(0);
	await composer.fill('  Yes, it is.  ');
	await send.click();
	await expect(page.getByRole('alert')).toContainText('cannot be reached');
	await expect(composer).toHaveValue('  Yes, it is.  ');
	await send.click();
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
