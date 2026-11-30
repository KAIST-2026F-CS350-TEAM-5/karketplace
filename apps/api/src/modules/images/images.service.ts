import { Injectable, Logger } from '@nestjs/common';
import { ACCEPTED_IMAGE_TYPES, type UploadedImage } from '@karketplace/contracts';
import { randomUUID } from 'node:crypto';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { notFound, storageFull, validation } from '../../common/errors/app-error.js';
import {
	ObjectStorage,
	StorageWriteError,
	type StoredObject
} from '../../infrastructure/storage/object-storage.port.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import type { UploadedFileLike } from './bounded-memory.storage.js';
import { ImageRepository } from './image.repository.js';
import { ImageTranscoder } from './image-transcoder.js';
import {
	canViewImage,
	displayFileName,
	IMAGE_NOT_FOUND,
	UPLOAD_MESSAGES,
	uploadVerdict
} from './images.policy.js';
import { imageUrl } from './images.views.js';

/** Image bytes ready to stream. */
export interface ImageContent {
	body: StoredObject['body'];
	contentType: string;
	contentLength: number | undefined;
}

/** Upload and read use cases behind `ImagesController`. */
@Injectable()
export class ImagesService {
	private readonly logger = new Logger('Images');

	constructor(
		private readonly images: ImageRepository,
		private readonly transcoder: ImageTranscoder,
		private readonly storage: ObjectStorage,
		private readonly restrictions: RestrictionPolicy
	) {}

	/**
	 * `POST /uploads/images`: verify by decoding, re-encode to WebP, store under an opaque key and
	 * record an unattached upload owned by the uploader. No transaction: the object is written
	 * first and deleted again if the row cannot be created.
	 */
	async upload(me: Principal, file: UploadedFileLike | undefined): Promise<UploadedImage> {
		await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');
		if (!file?.buffer) throw validation(UPLOAD_MESSAGES.missing);
		const name = displayFileName(file.originalname);

		const verdict = uploadVerdict(
			name,
			file.mimetype ?? '',
			await this.transcoder.probe(file.buffer),
			ACCEPTED_IMAGE_TYPES
		);
		if (!verdict.ok) throw validation(verdict.message);
		const encoded = await this.transcoder.encode(file.buffer);
		if (!encoded) throw validation(UPLOAD_MESSAGES.unreadable(name));

		const objectKey = `images/${randomUUID()}.webp`;
		try {
			await this.storage.put(objectKey, encoded.data, encoded.contentType);
		} catch (error) {
			if (error instanceof StorageWriteError) throw storageFull(undefined, error.cause);
			throw error;
		}
		try {
			const record = await this.images.create({
				uploaderId: me.id,
				objectKey,
				mimeType: encoded.contentType,
				sizeBytes: encoded.data.length,
				width: encoded.width,
				height: encoded.height
			});
			return { id: record.id, url: imageUrl(record.id) };
		} catch (error) {
			await this.storage.delete(objectKey).catch((cleanup: unknown) => {
				this.logger.warn(`Could not delete orphaned object: ${(cleanup as Error).message}`);
			});
			throw error;
		}
	}

	/** `GET /images/:id`: the bytes, if the viewer may see them (see `canViewImage`). */
	async open(id: string, viewer: Principal): Promise<ImageContent> {
		const image = await this.images.findWithListing(id);
		if (!image || !canViewImage(image, viewer)) throw notFound(IMAGE_NOT_FOUND);
		const object = await this.storage.get(image.objectKey);
		if (!object) {
			this.logger.warn(`Image ${image.id} has no stored object`);
			throw notFound(IMAGE_NOT_FOUND);
		}
		return {
			body: object.body,
			contentType: image.mimeType,
			contentLength: object.contentLength
		};
	}
}
