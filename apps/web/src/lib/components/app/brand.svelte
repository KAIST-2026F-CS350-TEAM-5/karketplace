<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { resolve } from '$app/paths';
	import { cn } from '#lib/utils.ts';

	let { class: className, href = resolve('/') }: { class?: string; href?: ResolvedPathname } =
		$props();
</script>

<a {href} class={cn('flex items-center gap-2 font-semibold tracking-tight', className)}>
	<span
		class="flex size-7 items-center justify-center rounded-lg bg-primary text-[13px] font-bold text-primary-foreground"
		aria-hidden="true">K</span
	>
	<span class="text-[15px]">Karketplace</span>
</a>
