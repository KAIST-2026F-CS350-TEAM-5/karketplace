/**
 * Port for decoding and re-encoding uploads, and its sharp adapter. Every stored image is WebP,
 * long side at most `STORED_IMAGE_MAX_EDGE`, EXIF orientation applied, metadata stripped (sharp
 * writes no metadata unless asked to).
 */
import { Injectable } from '@nestjs/common';
import { STORED_IMAGE_MAX_EDGE } from '@karketplace/contracts';
import sharp from 'sharp';
import type { DecodeOutcome } from './images.policy.js';

export interface EncodedImage {
	data: Buffer;
	contentType: 'image/webp';
	width: number;
	height: number;
}

export abstract class ImageTranscoder {
	/** What the bytes decode as, without decoding the pixels. */
	abstract probe(input: Buffer): Promise<DecodeOutcome>;
	/** Decode and re-encode to the stored form; `null` when the pixels cannot be decoded. */
	abstract encode(input: Buffer): Promise<EncodedImage | null>;
}

/** Refuse decompression bombs: a 10 MB PNG can declare billions of pixels. */
const MAX_INPUT_PIXELS = 50_000_000;
const WEBP_QUALITY = 82;

@Injectable()
export class SharpImageTranscoder extends ImageTranscoder {
	async probe(input: Buffer): Promise<DecodeOutcome> {
		try {
			const meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
			return meta.format ? { kind: 'decoded', format: meta.format } : { kind: 'unreadable' };
		} catch {
			return { kind: 'unreadable' };
		}
	}

	async encode(input: Buffer): Promise<EncodedImage | null> {
		try {
			const { data, info } = await sharp(input, {
				limitInputPixels: MAX_INPUT_PIXELS,
				failOn: 'error'
			})
				.autoOrient()
				.resize({
					width: STORED_IMAGE_MAX_EDGE,
					height: STORED_IMAGE_MAX_EDGE,
					fit: 'inside',
					withoutEnlargement: true
				})
				.webp({ quality: WEBP_QUALITY })
				.toBuffer({ resolveWithObject: true });
			return { data, contentType: 'image/webp', width: info.width, height: info.height };
		} catch {
			return null;
		}
	}
}
