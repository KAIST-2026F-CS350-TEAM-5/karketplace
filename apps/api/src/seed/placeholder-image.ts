/**
 * Placeholder photos for the seed: a coloured card per category with a few soft shapes, drawn as
 * SVG and rasterised to PNG with sharp (then uploaded through the image pipeline like any photo).
 * Shapes only, no text, so it renders the same without fonts in the container.
 */
import type { Category } from '@karketplace/contracts';
import sharp from 'sharp';

const PALETTE: Record<Category, [string, string]> = {
	ELECTRONICS: ['#1f4e79', '#7fb3e6'],
	BOOKS: ['#7a3e1d', '#e8b48a'],
	FURNITURE: ['#3d5a3a', '#a8cf9f'],
	STATIONERY: ['#5b2c6f', '#d2a8e6'],
	DORM_ESSENTIALS: ['#7b6a12', '#ecd97c'],
	OTHER: ['#454b54', '#b9c0ca']
};

export async function placeholderPng(category: Category, variant: number): Promise<Buffer> {
	const [dark, light] = PALETTE[category];
	const shift = (variant * 137) % 400;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
	<rect width="1200" height="900" fill="${dark}"/>
	<circle cx="${300 + shift}" cy="${360 + (shift % 120)}" r="240" fill="${light}" fill-opacity="0.55"/>
	<rect x="${620 - shift / 2}" y="420" width="380" height="300" rx="36" fill="${light}" fill-opacity="0.35"/>
	<circle cx="${980 - shift / 3}" cy="200" r="90" fill="#ffffff" fill-opacity="0.25"/>
</svg>`;
	return sharp(Buffer.from(svg)).png().toBuffer();
}
