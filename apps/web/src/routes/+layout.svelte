<script lang="ts">
	import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
	import './layout.css';
	import type { LayoutProps } from './$types';
	import { resolve } from '$app/paths';
	import { API_PREFIX } from '@karketplace/contracts';
	import DataProvider from '#lib/components/app/data-provider.svelte';
	import { HttpGateway } from '#lib/gateway/http-gateway.svelte.ts';

	let { children }: LayoutProps = $props();
	const gateway = new HttpGateway({ prefix: () => resolve('/').replace(/\/$/, '') + API_PREFIX });
</script>

<DataProvider {gateway}>{@render children()}</DataProvider>
