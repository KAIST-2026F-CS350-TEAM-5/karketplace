import adapter from '@sveltejs/adapter-node';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), ['KARKETPLACE_', 'PUBLIC_BASE_PATH']);
	const target = env.KARKETPLACE_API_PROXY_TARGET;
	const base = (env.PUBLIC_BASE_PATH ?? '').trim().replace(/\/+$/, '');
	if (
		!/^(\/[A-Za-z0-9._~-]+)*$/.test(base) ||
		base.split('/').some((part) => part === '.' || part === '..')
	) {
		throw new Error('PUBLIC_BASE_PATH must be empty or a path such as /karketplace.');
	}
	const rewrite = (path: string) => path.slice(base.length);
	return {
		// The browser sends same-origin requests and the proxy preserves their Origin header.
		server: target
			? {
					proxy: {
						[base + '/api/v1']: { target, rewrite },
						[base + '/ws']: { target, rewrite, ws: true }
					}
				}
			: undefined,
		// Prebundle route-specific controls and offline icons before the first navigation.
		optimizeDeps: {
			include: [
				'@internationalized/date',
				'@iconify/svelte/dist/OfflineIcon.svelte',
				'@iconify-icons/heroicons/exclamation-triangle-solid',
				'@iconify-icons/heroicons/check-circle-solid',
				'@iconify-icons/heroicons/chevron-left-solid',
				'@iconify-icons/heroicons/information-circle-solid',
				'@iconify-icons/heroicons/bars-3-solid',
				'@iconify-icons/heroicons/shopping-bag-solid',
				'@iconify-icons/heroicons/x-mark-solid'
			]
		},
		plugins: [
			tailwindcss(),
			sveltekit({ adapter: adapter(), paths: { base: base as '' | `/${string}` } })
		]
	};
});
