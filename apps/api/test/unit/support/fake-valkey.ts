/**
 * In-memory stand-in for the iovalkey client: only the commands the Valkey adapters use, with
 * Valkey's answers (`OK`/`null` for SET, -2/-1 from TTL, `[error, result]` pairs from EXEC) and a
 * clock the test moves with `advance`.
 */
import type { Valkey } from 'iovalkey';

interface Entry {
	value: string;
	/** Milliseconds since the epoch, or `null` for no expiry. */
	expiresAt: number | null;
}

type Command = [name: string, args: unknown[]];

export class FakeValkey {
	/** Starts at the real time, so adapters that read `Date.now()` agree with it. */
	now = Date.now();
	readonly published: { channel: string; message: string }[] = [];
	private readonly data = new Map<string, Entry>();

	/** The fake typed as the client the adapters take. */
	get client(): Valkey {
		return this as unknown as Valkey;
	}

	advance(ms: number): void {
		this.now += ms;
	}

	keys(): string[] {
		return [...this.data.keys()].filter((key) => this.entry(key));
	}

	async set(key: string, value: string, ...options: (string | number)[]): Promise<'OK' | null> {
		let expiresAt: number | null = null;
		let onlyIfAbsent = false;
		for (let i = 0; i < options.length; i++) {
			const option = String(options[i]).toUpperCase();
			if (option === 'NX') onlyIfAbsent = true;
			else if (option === 'EX') expiresAt = this.now + Number(options[++i]) * 1000;
			else if (option === 'PX') expiresAt = this.now + Number(options[++i]);
			else if (option === 'EXAT') expiresAt = Number(options[++i]) * 1000;
			else throw new Error(`FakeValkey: unsupported SET option ${option}`);
		}
		if (onlyIfAbsent && this.entry(key)) return null;
		this.data.set(key, { value, expiresAt });
		return 'OK';
	}

	async get(key: string): Promise<string | null> {
		return this.entry(key)?.value ?? null;
	}

	async mget(...keys: string[]): Promise<(string | null)[]> {
		return keys.map((key) => this.entry(key)?.value ?? null);
	}

	async del(...keys: string[]): Promise<number> {
		let removed = 0;
		for (const key of keys) if (this.entry(key) && this.data.delete(key)) removed++;
		return removed;
	}

	async exists(key: string): Promise<number> {
		return this.entry(key) ? 1 : 0;
	}

	async incr(key: string): Promise<number> {
		const entry = this.entry(key);
		const value = Number(entry?.value ?? 0) + 1;
		this.data.set(key, { value: String(value), expiresAt: entry?.expiresAt ?? null });
		return value;
	}

	async ttl(key: string): Promise<number> {
		const entry = this.entry(key);
		if (!entry) return -2;
		if (entry.expiresAt === null) return -1;
		return Math.ceil((entry.expiresAt - this.now) / 1000);
	}

	async expire(key: string, seconds: number): Promise<number> {
		const entry = this.entry(key);
		if (!entry) return 0;
		entry.expiresAt = this.now + seconds * 1000;
		return 1;
	}

	async call(command: string, ...args: string[]): Promise<unknown> {
		if (command.toUpperCase() !== 'DELIFEQ') throw new Error(`FakeValkey: unsupported ${command}`);
		const [key, value] = args as [string, string];
		if (this.entry(key)?.value !== value) return 0;
		this.data.delete(key);
		return 1;
	}

	async publish(channel: string, message: string): Promise<number> {
		this.published.push({ channel, message });
		return 0;
	}

	multi() {
		const queued: Command[] = [];
		const chain = new Proxy(
			{},
			{
				get: (_target, name: string) => {
					if (name === 'exec') {
						return async () => {
							const results: [null, unknown][] = [];
							for (const [command, args] of queued) {
								const run = (this as unknown as Record<string, (...a: unknown[]) => unknown>)[
									command
								]!;
								results.push([null, await run.apply(this, args)]);
							}
							return results;
						};
					}
					return (...args: unknown[]) => {
						queued.push([name, args]);
						return chain;
					};
				}
			}
		);
		return chain;
	}

	private entry(key: string): Entry | undefined {
		const entry = this.data.get(key);
		if (entry && entry.expiresAt !== null && entry.expiresAt <= this.now) {
			this.data.delete(key);
			return undefined;
		}
		return entry;
	}
}
