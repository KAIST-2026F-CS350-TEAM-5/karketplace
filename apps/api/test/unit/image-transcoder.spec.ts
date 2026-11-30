/**
 * The sharp adapter of `ImageTranscoder` on small images generated here: what an upload decodes
 * as, and the stored form it is re-encoded to.
 */
import { STORED_IMAGE_MAX_EDGE } from '@karketplace/contracts';
import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { SharpImageTranscoder } from '../../src/modules/images/image-transcoder.js';

const transcoder = new SharpImageTranscoder();

function picture(width: number, height: number) {
	return sharp({
		create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } }
	});
}

const jpeg = (width = 4, height = 3) => picture(width, height).jpeg().toBuffer();
const png = (width = 4, height = 3) => picture(width, height).png().toBuffer();
const webp = (width = 4, height = 3) => picture(width, height).webp().toBuffer();

/**
 * A valid black-and-white PNG of `width` × `height` pixels: a few kilobytes that decode to tens
 * of millions of pixels (a decompression bomb).
 */
function bitmapPng(width: number, height: number): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(body));
		return Buffer.concat([length, body, crc]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([1, 0, 0, 0, 0], 8); // 1 bit per pixel, grayscale
	const rows = Buffer.alloc((1 + Math.ceil(width / 8)) * height); // filter byte + pixels, all 0
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(rows, { level: 9 })),
		chunk('IEND', Buffer.alloc(0))
	]);
}

describe('FR-LIST-09: a JPEG, PNG or WebP photo is stored as WebP', () => {
	it('recognises each accepted format from its bytes', async () => {
		expect(await transcoder.probe(await jpeg())).toEqual({ kind: 'decoded', format: 'jpeg' });
		expect(await transcoder.probe(await png())).toEqual({ kind: 'decoded', format: 'png' });
		expect(await transcoder.probe(await webp())).toEqual({ kind: 'decoded', format: 'webp' });
	});

	it('re-encodes each to WebP at its own size', async () => {
		for (const input of [await jpeg(), await png(), await webp()]) {
			const encoded = await transcoder.encode(input);
			expect(encoded).toMatchObject({ contentType: 'image/webp', width: 4, height: 3 });
			expect((await sharp(encoded!.data).metadata()).format).toBe('webp');
		}
	});

	it('names another image format as what it is', async () => {
		const gif = await picture(4, 3).gif().toBuffer();
		expect(await transcoder.probe(gif)).toEqual({ kind: 'decoded', format: 'gif' });
	});

	it('finds no image in a text file or a truncated photo', async () => {
		const text = Buffer.from('These are my lecture notes, not a photo.');
		expect(await transcoder.probe(text)).toEqual({ kind: 'unreadable' });
		expect(await transcoder.encode(text)).toBeNull();

		const noisy = await sharp(randomBytes(64 * 64 * 3), {
			raw: { width: 64, height: 64, channels: 3 }
		})
			.jpeg()
			.toBuffer();
		expect(await transcoder.encode(noisy.subarray(0, noisy.length / 2))).toBeNull();
	});

	it('refuses to decode a photo of more than 50 million pixels', async () => {
		const bomb = bitmapPng(8000, 8000);
		expect(bomb.length).toBeLessThan(10_000);

		expect(await transcoder.probe(bomb)).toEqual({ kind: 'unreadable' });
		expect(await transcoder.encode(bomb)).toBeNull();
		expect(await transcoder.probe(bitmapPng(7000, 7000))).toEqual({
			kind: 'decoded',
			format: 'png'
		});
	});
});

describe(`SDD 5.6.2: a photo is stored upright, its long side at most ${STORED_IMAGE_MAX_EDGE} px`, () => {
	it('scales a wide or a tall photo down, keeping its proportions', async () => {
		expect(await transcoder.encode(await png(3000, 1500))).toMatchObject({
			width: 2048,
			height: 1024
		});
		expect(await transcoder.encode(await jpeg(600, 2400))).toMatchObject({
			width: 512,
			height: 2048
		});
	});

	it('does not enlarge a small photo', async () => {
		expect(await transcoder.encode(await png(2048, 10))).toMatchObject({ width: 2048, height: 10 });
		expect(await transcoder.encode(await png(30, 20))).toMatchObject({ width: 30, height: 20 });
	});

	it('stores a photo upright: the EXIF orientation is applied, then dropped', async () => {
		const sideways = await picture(20, 10).withMetadata({ orientation: 6 }).jpeg().toBuffer();

		const stored = await transcoder.encode(sideways);
		expect(stored).toMatchObject({ width: 10, height: 20 });
		expect((await sharp(stored!.data).metadata()).orientation).toBeUndefined();
	});
});

// A photo taken at home carries where home is; every student can see a listing's photos.
describe('NFR-SAFE-01: a stored photo does not tell where it was taken, or by whom', () => {
	it('drops EXIF and XMP metadata, location included', async () => {
		const tagged = await picture(8, 6)
			.withExif({
				IFD0: { Artist: 'Kim Student', Copyright: 'Kim Student' },
				IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '36/1 22/1 0/1' }
			})
			.withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><owner>Kim</owner></x:xmpmeta>')
			.jpeg()
			.toBuffer();
		const before = await sharp(tagged).metadata();
		expect(before.exif).toBeDefined();
		expect(before.xmp).toBeDefined();

		const stored = await sharp((await transcoder.encode(tagged))!.data).metadata();
		expect(stored.exif).toBeUndefined();
		expect(stored.xmp).toBeUndefined();
	});
});
