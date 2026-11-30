<script lang="ts">
	import { AlertDialog } from 'bits-ui';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Button, type ButtonVariant } from '#lib/components/ui/button/index.ts';

	let {
		label,
		title,
		description,
		confirmLabel,
		confirmVariant = 'destructive',
		pending,
		error,
		run,
		reset
	}: {
		label: string;
		title: string;
		description: string;
		confirmLabel: string;
		confirmVariant?: ButtonVariant;
		pending: boolean;
		error?: string;
		run: () => Promise<boolean>;
		reset: () => void;
	} = $props();
	let open = $state(false);

	async function confirm() {
		if (await run()) open = false;
	}
</script>

<AlertDialog.Root
	bind:open
	onOpenChange={(next) => {
		if (next) reset();
	}}
>
	<AlertDialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" size="sm" disabled={pending}>{label}</Button>
		{/snippet}
	</AlertDialog.Trigger>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="fixed inset-0 z-50 bg-black/40" />
		<AlertDialog.Content
			class="market-dialog fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 p-5 shadow-lg"
		>
			<AlertDialog.Title class="font-semibold">{title}</AlertDialog.Title>
			<AlertDialog.Description class="text-sm text-muted-foreground"
				>{description}</AlertDialog.Description
			>
			{#if error}<FormAlert>{error}</FormAlert>{/if}
			<div class="flex flex-wrap justify-end gap-2">
				<AlertDialog.Cancel>
					{#snippet child({ props })}
						<Button {...props} variant="outline" disabled={pending}>Go back</Button>
					{/snippet}
				</AlertDialog.Cancel>
				<Button variant={confirmVariant} disabled={pending} onclick={confirm}>
					{pending ? 'Saving…' : confirmLabel}
				</Button>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
