import type { CurrentUser } from '@karketplace/contracts';
import { HttpGateway } from '#lib/gateway/http-gateway.svelte.ts';

// Development fixture only: this simulates session views, not authentication or authorization.
export class DemoGateway extends HttpGateway {
	select(id: 'alice' | 'bob' | null) {
		if (!id) {
			this.replaceSession({ status: 'anonymous' });
			return;
		}
		const user: CurrentUser = {
			id,
			displayName: id,
			email: `${id}@example.invalid`,
			role: 'STUDENT',
			verifiedAt: null,
			joinedAt: '2026-11-17T00:00:00Z',
			restrictions: []
		};
		this.replaceSession({ status: 'authenticated', user });
	}
}
