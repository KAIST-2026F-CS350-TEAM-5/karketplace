import { describe, expect, it, vi } from 'vitest';
import type { ObjectStorage } from '../../src/infrastructure/storage/object-storage.port.js';
import {
	ImageCleanupService,
	type StaleImageRepository
} from '../../src/modules/jobs/image-cleanup.service.js';

describe('Scheduled image cleanup', () => {
	it('leaves failed objects in the database and retries them on the next run', async () => {
		const rows = new Map([
			['one', 'image-one'],
			['two', 'image-two']
		]);
		const repository: StaleImageRepository = {
			findStale: async (_before, after) => [...rows.keys()].filter((id) => !after || id > after),
			claimStale: async (_before, ids) => ids.map((id) => ({ id, objectKey: rows.get(id)! })),
			deleteClaimed: async (ids) => ids.filter((id) => rows.delete(id)).length
		};
		const deleteMany = vi.fn().mockResolvedValueOnce(['image-two']).mockResolvedValueOnce([]);
		const cleanup = new ImageCleanupService(repository, { deleteMany } as unknown as ObjectStorage);

		expect(await cleanup.run()).toEqual({ rowsDeleted: 1, objectsDeleted: 1, objectsFailed: 1 });
		expect([...rows.keys()]).toEqual(['two']);
		expect(await cleanup.run()).toEqual({ rowsDeleted: 1, objectsDeleted: 1, objectsFailed: 0 });
		expect(deleteMany).toHaveBeenLastCalledWith(['image-two']);
		expect(rows.size).toBe(0);
	});

	it('leaves the object alone if the upload was attached before cleanup could claim it', async () => {
		const repository: StaleImageRepository = {
			findStale: async (_before, after) => (after ? [] : ['one']),
			claimStale: async () => [],
			deleteClaimed: vi.fn()
		};
		const deleteMany = vi.fn();
		const cleanup = new ImageCleanupService(repository, { deleteMany } as unknown as ObjectStorage);

		expect(await cleanup.run()).toEqual({ rowsDeleted: 0, objectsDeleted: 0, objectsFailed: 0 });
		expect(deleteMany).not.toHaveBeenCalled();
	});
});
