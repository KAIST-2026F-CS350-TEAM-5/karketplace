<script lang="ts">
	import type { ExchangeArrangement } from '@karketplace/contracts';
	import { messageTime } from './conversation-display.ts';

	let { arrangement }: { arrangement: ExchangeArrangement } = $props();
</script>

<div class="min-w-0 space-y-1 text-sm wrap-anywhere">
	<p class="font-medium">
		<time datetime={arrangement.scheduledAt}>
			{messageTime.format(new Date(arrangement.scheduledAt))} KST
		</time>
	</p>
	<p>{arrangement.location}</p>
	{#if arrangement.note}
		<p class="whitespace-pre-wrap text-muted-foreground">{arrangement.note}</p>
	{/if}
</div>
