/** Web Push. V1 stores the user's `webPush` preference; delivery is a logging adapter. */
export interface PushMessage {
	title: string;
	body: string;
	/** Same-origin app path to open. */
	href: string;
}

export abstract class PushSender {
	abstract send(userId: string, message: PushMessage): Promise<void>;
}
