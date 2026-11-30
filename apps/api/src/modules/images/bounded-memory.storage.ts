/**
 * Multer storage engine that keeps the upload in memory and stops at `maxBytes`, failing with the
 * contract's "{file name}: the file is larger than 10 MB." (multer's own `fileSize` limit loses the
 * file name and becomes a bare 413). Multer drains the rest of the request after the error.
 */
import { MAX_IMAGE_BYTES } from '@karketplace/contracts';
import type { Request } from 'express';
import type { Readable } from 'node:stream';
import { validation } from '../../common/errors/app-error.js';
import { displayFileName, UPLOAD_MESSAGES } from './images.policy.js';

/** The fields of multer's file object this module reads. */
export interface UploadedFileLike {
	originalname: string;
	mimetype: string;
	size: number;
	buffer: Buffer;
}

interface IncomingFile {
	originalname: string;
	mimetype: string;
	stream: Readable;
}

type Done = (error: unknown, info?: Partial<UploadedFileLike>) => void;

export class BoundedMemoryStorage {
	constructor(private readonly maxBytes: number) {}

	_handleFile(_req: Request, file: IncomingFile, done: Done): void {
		const chunks: Buffer[] = [];
		let size = 0;
		let settled = false;
		const settle = (error: unknown, info?: Partial<UploadedFileLike>) => {
			if (settled) return;
			settled = true;
			done(error, info);
		};
		file.stream.on('data', (chunk: Buffer) => {
			if (settled) return;
			size += chunk.length;
			if (size > this.maxBytes) {
				chunks.length = 0;
				settle(
					validation(
						UPLOAD_MESSAGES.tooLarge(
							displayFileName(file.originalname),
							Math.round(this.maxBytes / 1024 / 1024)
						)
					)
				);
				file.stream.resume();
				return;
			}
			chunks.push(chunk);
		});
		file.stream.on('error', (error) => settle(error));
		file.stream.on('end', () => settle(null, { buffer: Buffer.concat(chunks), size }));
	}

	_removeFile(_req: Request, file: Partial<UploadedFileLike>, done: (error: null) => void): void {
		delete file.buffer;
		done(null);
	}
}

/** `FileInterceptor` options for `POST /uploads/images`: one file, a few small fields. */
export const imageUploadOptions = {
	storage: new BoundedMemoryStorage(MAX_IMAGE_BYTES),
	// File names are UTF-8 in every current browser (multer's default is latin1).
	defParamCharset: 'utf8',
	limits: { files: 1, fields: 5, fieldSize: 1024, parts: 6 }
};
