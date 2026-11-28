import { Controller, Get, Inject } from '@nestjs/common';
import type { Valkey } from 'iovalkey';
import { Public } from '../../common/auth/auth.decorators.js';
import { withStatus } from '../../common/http/with-status.js';
import { PrismaService } from '../../common/persistence/prisma.service.js';
import { ObjectStorage } from '../../infrastructure/storage/object-storage.port.js';
import { VALKEY } from '../../infrastructure/valkey/valkey.providers.js';

type Check = 'up' | 'down';

export interface HealthReport {
	status: 'ok' | 'degraded';
	database: Check;
	valkey: Check;
	storage: Check;
}

/**
 * `GET /api/v1/health`, public: an operational endpoint for container health checks and people,
 * outside the contract's route table. 200 when every dependency answers, else 503; the body is
 * `{ data: HealthReport }` either way (not the error envelope), so a 503 still says which one is
 * down. Health is not a feature module: it probes the infrastructure directly (`PrismaService`,
 * the `VALKEY` client, `ObjectStorage`) and holds the probe logic itself.
 */
@Public()
@Controller()
export class HealthController {
	constructor(
		private readonly prisma: PrismaService,
		@Inject(VALKEY) private readonly valkey: Valkey,
		private readonly storage: ObjectStorage
	) {}

	@Get('health')
	async health() {
		const [database, valkey, storage] = await Promise.all([
			probe(() => this.prisma.$queryRaw`SELECT 1`),
			probe(() => this.valkey.ping()),
			probe(() => this.storage.ping())
		]);
		const report: HealthReport = {
			status: database === 'up' && valkey === 'up' && storage === 'up' ? 'ok' : 'degraded',
			database,
			valkey,
			storage
		};
		return withStatus(report.status === 'ok' ? 200 : 503, report);
	}
}

async function probe(check: () => Promise<unknown>, timeoutMs = 2000): Promise<Check> {
	try {
		await Promise.race([
			check(),
			new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs).unref())
		]);
		return 'up';
	} catch {
		return 'down';
	}
}
