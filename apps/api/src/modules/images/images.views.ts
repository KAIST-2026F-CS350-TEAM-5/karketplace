import { routes, routeUrl, type ListingImage } from '@karketplace/contracts';
import { publicPath } from '../../common/http/public-path.js';
import type { ImageRecord } from './image.repository.js';

/** Same-origin URL of an image's bytes: `/api/v1/images/{id}`, under the public base path. */
export function imageUrl(id: string): string {
	return publicPath(routeUrl(routes.getImage, { id }));
}

export function toListingImageView(image: ImageRecord): ListingImage {
	return { id: image.id, url: imageUrl(image.id), alt: image.alt, position: image.position };
}
