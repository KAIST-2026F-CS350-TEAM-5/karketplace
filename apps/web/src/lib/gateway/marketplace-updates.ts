import { parseServerEvent, type ServerEvent } from '@karketplace/contracts';

export function subscribeMarketplaceUpdates(
	path: string,
	onUpdate: (event: ServerEvent) => void,
	refresh: () => void,
	onSessionEnded: () => void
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
			if (typeof message.data !== 'string') return;
			const event = parseServerEvent(message.data);
			if (event) onUpdate(event);
		};
		connection.onclose = (event) => {
			if (event.code === 4001) {
				onSessionEnded();
				return;
			}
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
