import { Controller } from '@nestjs/common';
import { routes } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { UsersService } from './users.service.js';

@Controller()
export class MeController {
	constructor(private readonly users: UsersService) {}

	/** Session restore: the account with the restrictions in force now. */
	@Endpoint(routes.getMe)
	getMe(@CurrentUser() me: Principal): Promise<EndpointReturn<typeof routes.getMe>> {
		return this.users.currentUser(me.id);
	}
}
