import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput, type RouteQueryOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, ValidBody, ValidQuery } from '../../common/http/params.js';
import { NotificationsService } from './notifications.service.js';

@Controller()
export class NotificationsController {
	constructor(private readonly notifications: NotificationsService) {}

	@Endpoint(routes.listNotifications)
	list(
		@CurrentUser() me: Principal,
		@ValidQuery() query: RouteQueryOutput<typeof routes.listNotifications>
	): Promise<EndpointReturn<typeof routes.listNotifications>> {
		return this.notifications.list(me, query.limit, query.cursor);
	}

	@Endpoint(routes.markNotificationRead)
	markRead(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.markNotificationRead>> {
		return this.notifications.markRead(me, id);
	}

	@Endpoint(routes.markAllNotificationsRead)
	markAllRead(
		@CurrentUser() me: Principal
	): Promise<EndpointReturn<typeof routes.markAllNotificationsRead>> {
		return this.notifications.markAllRead(me);
	}

	@Endpoint(routes.getNotificationPreferences)
	preferences(
		@CurrentUser() me: Principal
	): Promise<EndpointReturn<typeof routes.getNotificationPreferences>> {
		return this.notifications.preferencesOf(me);
	}

	@Endpoint(routes.updateNotificationPreferences)
	updatePreferences(
		@CurrentUser() me: Principal,
		@ValidBody() body: RouteBodyOutput<typeof routes.updateNotificationPreferences>
	): Promise<EndpointReturn<typeof routes.updateNotificationPreferences>> {
		return this.notifications.updatePreferences(me, body);
	}

	@Endpoint(routes.getUnreadCounts)
	unreadCounts(
		@CurrentUser() me: Principal
	): Promise<EndpointReturn<typeof routes.getUnreadCounts>> {
		return this.notifications.unreadCounts(me);
	}
}
