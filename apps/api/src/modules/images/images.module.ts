import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { ImageAttachmentsService } from './image-attachments.service.js';
import { ImageRepository } from './image.repository.js';
import { ImageTranscoder, SharpImageTranscoder } from './image-transcoder.js';
import { ImagesController } from './images.controller.js';
import { ImagesService } from './images.service.js';
import { PrismaImageRepository } from './prisma-image.repository.js';
import { UploadSlots } from './upload-slots.js';

/**
 * Uploads (`POST /uploads/images`) and image bytes (`GET /images/:id`). Exports
 * `ImageAttachmentsService` for the listings module, the only other writer-by-proxy of images.
 */
@Module({
	imports: [UsersModule],
	controllers: [ImagesController],
	providers: [
		ImagesService,
		ImageAttachmentsService,
		UploadSlots,
		{ provide: ImageRepository, useClass: PrismaImageRepository },
		{ provide: ImageTranscoder, useClass: SharpImageTranscoder }
	],
	exports: [ImageAttachmentsService]
})
export class ImagesModule {}
