import type { PageEnvelope, Result } from '@karketplace/contracts';
import { Transport, failure } from './transport';
import type { GatewayRequest, KarketplaceGateway, SessionState } from './types';

export class HttpGateway implements KarketplaceGateway {
	#session: SessionState = $state.raw({ status: 'anonymous' });
	#principal = $state(0);
	#revision = $state(0);
	#disposed = false;
	#transport: Transport;

	constructor(options: ConstructorParameters<typeof Transport>[0] = {}) {
		this.#transport = new Transport(options);
	}
	get session() {
		return this.#session;
	}
	get principal() {
		return this.#principal;
	}
	get revision() {
		return this.#revision;
	}

	/** Session integration calls this only with a server-confirmed view. It is not authorization. */
	protected replaceSession(session: SessionState): void {
		this.#principal++;
		this.#session = session;
		this.#revision++;
	}

	request<T>(options: GatewayRequest): Promise<Result<T>> {
		return this.#run(options, () => this.#transport.request<T>(options));
	}
	page<T>(options: GatewayRequest): Promise<Result<PageEnvelope<T>>> {
		return this.#run(options, () => this.#transport.page<T>(options));
	}
	empty(options: GatewayRequest): Promise<Result<null>> {
		return this.#run(options, () => this.#transport.empty(options));
	}

	async #run<T>(options: GatewayRequest, send: () => Promise<Result<T>>): Promise<Result<T>> {
		if (this.#disposed) return failure('CONFLICT');
		if (options.auth !== 'public' && this.session.status !== 'authenticated')
			return failure('UNAUTHENTICATED');
		const principal = this.principal;
		const result = await send();
		if (principal !== this.principal || this.#disposed)
			return failure('CONFLICT', 'Your account changed. Review this screen and try again.');
		if (!result.ok && result.error.code === 'UNAUTHENTICATED' && options.auth !== 'public')
			this.replaceSession({ status: 'anonymous' });
		if (result.ok && options.method && options.method !== 'GET') this.#revision++;
		return result;
	}

	dispose() {
		this.#disposed = true;
	}
}
