import { parseServerEvent, type ServerEvent } from '@karketplace/contracts';

type ConversationUpdate = Extract<
	ServerEvent,
	{
		type:
			| 'message.created'
			| 'conversation.updated'
			| 'transaction.updated'
			| 'unread.changed'
			| 'account.updated'
			| 'session.revoked';
	}
>;

function readUpdate(frame: unknown): ConversationUpdate | null {
	if (typeof frame !== 'string') return null;
	const event = parseServerEvent(frame);
	switch (event?.type) {
		case 'message.created':
		case 'conversation.updated':
		case 'transaction.updated':
		case 'unread.changed':
		case 'account.updated':
		case 'session.revoked':
			return event;
		default:
			return null;
	}
}

export function subscribeConversationUpdates(
	path: string,
	onUpdate: (event: ConversationUpdate) => void,
	refresh: () => void
) {
	const url = new URL(path, location.origin);
	url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
	let socket: WebSocket | undefined;
	let disconnected = false;
	let delay = 1000;
	let retry: ReturnType<typeof setTimeout>;

	function connect() {
		const connection = new WebSocket(url);
		socket = connection;
		connection.onopen = () => {
			if (disconnected) refresh();
			disconnected = false;
			delay = 1000;
		};
		connection.onmessage = (message) => {
			const event = readUpdate(message.data);
			if (event) onUpdate(event);
		};
		connection.onclose = () => {
			disconnected = true;
			retry = setTimeout(connect, delay / 2 + Math.random() * (delay / 2));
			delay = Math.min(delay * 2, 30_000);
		};
	}

	function refreshWhenOffline() {
		if (socket?.readyState !== WebSocket.OPEN && document.visibilityState === 'visible') refresh();
	}

	connect();
	const poll = setInterval(refreshWhenOffline, 30_000);
	document.addEventListener('visibilitychange', refreshWhenOffline);
	return () => {
		clearInterval(poll);
		clearTimeout(retry);
		document.removeEventListener('visibilitychange', refreshWhenOffline);
		if (!socket) return;
		socket.onopen = socket.onmessage = socket.onclose = null;
		socket.close();
	};
}
