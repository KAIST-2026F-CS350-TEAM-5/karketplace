import { Injectable, Logger } from '@nestjs/common';
import { PushSender, type PushMessage } from './push-sender.port.js';

/** Logs that a push would be sent (user id, title, link); no service worker or VAPID in V1. */
@Injectable()
export class LoggingPushSender extends PushSender {
	private readonly logger = new Logger('Push');

	async send(userId: string, message: PushMessage): Promise<void> {
		this.logger.log(`push to user=${userId} title="${message.title}" href=${message.href}`);
	}
}
