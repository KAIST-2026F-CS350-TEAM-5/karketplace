<script lang="ts">
	import DataProvider from '#lib/components/app/data-provider.svelte';
	import BoundaryDemo from './boundary-demo.svelte';
	import { DemoGateway } from './demo-gateway.svelte.ts';
	const gateway = new DemoGateway();
</script>

<svelte:head><title>Data boundary · Karketplace</title></svelte:head>
<DataProvider {gateway}><BoundaryDemo {gateway} /></DataProvider>
