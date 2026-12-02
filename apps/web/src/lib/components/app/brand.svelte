<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { asset, resolve } from '$app/paths';
	import { cn } from '#lib/utils.ts';

	let { class: className, href = resolve('/') }: { class?: string; href?: ResolvedPathname } =
		$props();
</script>

<a {href} class={cn('flex items-center gap-2 font-semibold tracking-tight', className)}>
	<img src={asset('karketplace-logo.png')} alt="" class="size-7 shrink-0 rounded-lg" />
	<span class="text-[15px]">Karketplace</span>
</a>
