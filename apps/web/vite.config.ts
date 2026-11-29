import adapter from '@sveltejs/adapter-node';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	const { KARKETPLACE_API_PROXY_TARGET: target } = loadEnv(mode, process.cwd(), 'KARKETPLACE_');
	return {
		// The browser sends same-origin requests and the proxy preserves their Origin header.
		server: target ? { proxy: { '/api/v1': { target }, '/ws': { target, ws: true } } } : undefined,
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
		plugins: [tailwindcss(), sveltekit({ adapter: adapter() })]
	};
});
