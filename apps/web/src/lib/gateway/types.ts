import type { CurrentUser, PageEnvelope, Result } from '@karketplace/contracts';
import type { RequestOptions } from './transport';

export type { GatewayError, Result } from '@karketplace/contracts';
export type SessionState =
	| { status: 'checking' }
	| { status: 'anonymous' }
	| { status: 'authenticated'; user: CurrentUser };
export type GatewayRequest = RequestOptions & { auth?: 'public' | 'user' };

/** Common boundary only. Concrete feature methods and session discovery are added with features. */
export interface KarketplaceGateway {
	readonly session: SessionState;
	readonly principal: number;
	readonly revision: number;
	request<T>(options: GatewayRequest): Promise<Result<T>>;
	page<T>(options: GatewayRequest): Promise<Result<PageEnvelope<T>>>;
	empty(options: GatewayRequest): Promise<Result<null>>;
	dispose(): void;
}
