import { Controller, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IMAGE_UPLOAD_FIELD, routes } from '@karketplace/contracts';
import type { Response } from 'express';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam } from '../../common/http/params.js';
import { imageUploadOptions, type UploadedFileLike } from './bounded-memory.storage.js';
import { ImagesService } from './images.service.js';
import { UploadSlotsInterceptor } from './upload-slots.js';

/** Short private lifetime: a removed listing's photos must stop showing soon after removal. */
const IMAGE_CACHE_CONTROL = 'private, max-age=300';

@Controller()
export class ImagesController {
	constructor(private readonly images: ImagesService) {}

	// In this order: a slot is taken before multer reads the body.
	@Endpoint(routes.uploadImage)
	@UseInterceptors(UploadSlotsInterceptor, FileInterceptor(IMAGE_UPLOAD_FIELD, imageUploadOptions))
	upload(
		@CurrentUser() me: Principal,
		@UploadedFile() file: UploadedFileLike | undefined
	): Promise<EndpointReturn<typeof routes.uploadImage>> {
		return this.images.upload(me, file);
	}

	@Endpoint(routes.getImage)
	async get(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string,
		@Res({ passthrough: true }) res: Response
	): Promise<EndpointReturn<typeof routes.getImage>> {
		const image = await this.images.open(id, me);
		res.setHeader('Cache-Control', IMAGE_CACHE_CONTROL);
		res.setHeader('X-Content-Type-Options', 'nosniff');
		return new StreamableFile(image.body, {
			type: image.contentType,
			...(image.contentLength === undefined ? {} : { length: image.contentLength })
		});
	}
}
