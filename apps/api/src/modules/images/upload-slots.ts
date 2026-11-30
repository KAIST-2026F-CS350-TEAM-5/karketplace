/**
 * A bound on how many uploads the process holds at once. Each is read into memory (up to 10 MB)
 * and decoded by sharp; a process re-encoding 49-megapixel photos peaked at about 120 MB with one
 * at a time and about 370 MB with eight at once. Eight, with their bodies, leave room for the rest
 * of the API within the 1 GiB its container may use (`deploy/k3s/api.yaml`); an upload beyond
 * them is refused before its body is read.
 *
 * `UploadSlotsInterceptor` goes before multer on the upload route:
 *
 *   @UseInterceptors(UploadSlotsInterceptor, FileInterceptor(IMAGE_UPLOAD_FIELD, imageUploadOptions))
 *
 * A slot is held until the upload's handling ends (stored, refused or failed). When the
 * connection closes before the whole body arrived, the upload is never processed and its slot
 * is freed at once; when the body had arrived, the slot stays taken until the photo has been
 * processed, since its memory is in use until then.
 */
import {
	Injectable,
	type CallHandler,
	type ExecutionContext,
	type NestInterceptor
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { finalize, type Observable } from 'rxjs';
import { rateLimited } from '../../common/errors/app-error.js';

const MAX_UPLOADS_IN_FLIGHT = 8;
/** An upload takes a few seconds; a refused one is worth retrying after about as long. */
const RETRY_AFTER_SECONDS = 5;

const UPLOADS_BUSY = `Too many photos are being uploaded right now. Try again in ${RETRY_AFTER_SECONDS} seconds.`;

/** The uploads in flight in this process. */
@Injectable()
export class UploadSlots {
	private taken = 0;

	/** Take a slot: the function that frees it (once), or `null` when every slot is taken. */
	take(): (() => void) | null {
		if (this.taken >= MAX_UPLOADS_IN_FLIGHT) return null;
		this.taken += 1;
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			this.taken -= 1;
		};
	}
}

/** Holds an upload slot around the rest of the route; RATE_LIMITED when none is free. */
@Injectable()
export class UploadSlotsInterceptor implements NestInterceptor {
	constructor(private readonly slots: UploadSlots) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const http = context.switchToHttp();
		const req = http.getRequest<Request>();
		const res = http.getResponse<Response>();
		const release = this.slots.take();
		if (!release) throw rateLimited(UPLOADS_BUSY, RETRY_AFTER_SECONDS);
		const releaseIfUnread = () => {
			if (!req.complete) release();
		};
		if (req.destroyed) releaseIfUnread();
		else res.once('close', releaseIfUnread);
		return next.handle().pipe(finalize(release));
	}
}
