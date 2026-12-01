import type { AppNotification } from '@karketplace/contracts';
import { publicPath } from '../../common/http/public-path.js';
import type { NotificationRecord } from './notification.repository.js';

export function toNotificationView(n: NotificationRecord): AppNotification {
	return {
		id: n.id,
		type: n.type,
		title: n.title,
		body: n.body,
		// Stored app-relative; the browser needs it under the public base path.
		href: publicPath(n.href),
		createdAt: n.createdAt.toISOString(),
		readAt: n.readAt?.toISOString() ?? null
	};
}
