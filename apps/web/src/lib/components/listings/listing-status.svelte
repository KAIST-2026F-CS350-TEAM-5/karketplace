<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { ListingStatus } from '@karketplace/contracts';
	import { Badge } from '#lib/components/ui/badge/index.ts';

	let { status }: { status: ListingStatus } = $props();
	const labels: Record<ListingStatus, string> = {
		AVAILABLE: 'Available',
		RESERVED: 'Reserved',
		COMPLETED: 'Completed',
		REMOVED: 'Removed'
	};
	const variants: Record<ListingStatus, ComponentProps<typeof Badge>['variant']> = {
		AVAILABLE: 'outline',
		RESERVED: 'default',
		COMPLETED: 'secondary',
		REMOVED: 'destructive'
	};
</script>

<Badge variant={variants[status]}>{labels[status]}</Badge>
