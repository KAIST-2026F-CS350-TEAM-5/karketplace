import adapter from '@sveltejs/adapter-node';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	// Discover offline icon entry points together, before concurrent first-page requests.
	optimizeDeps: {
		include: [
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
});
