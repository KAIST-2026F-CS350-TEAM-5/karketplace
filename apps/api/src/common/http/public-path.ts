/**
 * The path prefix the app is published under (`PUBLIC_BASE_PATH`, for example `/karketplace`;
 * empty when it is served from the root). The reverse proxy strips the prefix before a request
 * reaches the API, so routes never see it; only the app-relative paths the API hands to the
 * browser (image URLs, notification links, links in emails, the session cookie's path) need it
 * added back.
 *
 * Set once when the configuration is loaded. View functions are pure and have no injector, which
 * is why this is a module value and not a provider.
 */
let basePath = '';

export function setPublicBasePath(value: string): void {
	basePath = value;
}

/** `path` is app-relative and starts with `/`. */
export function publicPath(path: string): string {
	return `${basePath}${path}`;
}
