<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { InfoIcon, ShoppingBagIcon } from '#lib/icons.ts';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import Icon from '#lib/components/app/icon.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import * as Card from '#lib/components/ui/card/index.ts';

	let value = $state('');
	let notes = $state('');
	let activations = $state(0);
	let disabledActivations = $state(0);
	const navigation = $derived([
		{ href: resolve('/'), label: 'Home', icon: ShoppingBagIcon },
		{
			href: resolve('/dev/ui#controls'),
			label: 'Controls',
			icon: InfoIcon,
			current: !page.url.hash || page.url.hash === '#controls'
		},
		{
			href: resolve('/dev/ui#forms'),
			label: 'Forms',
			icon: InfoIcon,
			current: page.url.hash === '#forms'
		},
		{
			href: resolve('/dev/ui#states'),
			label: 'States',
			icon: InfoIcon,
			current: page.url.hash === '#states'
		}
	]);
</script>

<svelte:head><title>Shared UI · Karketplace</title></svelte:head>

<AppShell {navigation}>
	<PageHeader
		title="Shared UI"
		description="Development preview of shared controls and layout states."
	/>
	<div class="space-y-10">
		<section id="controls" aria-labelledby="controls-title" class="space-y-4">
			<h2 id="controls-title" class="text-lg font-semibold">Controls</h2>
			<Card.Root>
				<Card.Header><Card.Title>Buttons and badges</Card.Title></Card.Header>
				<Card.Content class="space-y-4">
					<div class="flex flex-wrap gap-2">
						<Button onclick={() => activations++}
							><Icon icon={ShoppingBagIcon} />Primary action</Button
						>
						<Button variant="secondary">Secondary</Button>
						<Button variant="ghost">Ghost</Button>
						<Button variant="destructive">Destructive</Button>
						<Button disabled onclick={() => disabledActivations++}>Disabled button</Button>
						<Button href={resolve('/')} disabled onclick={() => disabledActivations++}
							>Disabled link</Button
						>
					</div>
					<div class="flex flex-wrap gap-2">
						<Badge>Primary</Badge><Badge variant="secondary">Secondary</Badge><Badge
							variant="destructive">Attention</Badge
						>
					</div>
					<p class="text-sm text-muted-foreground" data-testid="activations">
						Activations: {activations}
					</p>
					<p class="text-sm text-muted-foreground" data-testid="disabled-activations">
						Disabled activations: {disabledActivations}
					</p>
				</Card.Content>
			</Card.Root>
		</section>

		<section id="forms" aria-labelledby="forms-title" class="space-y-4">
			<h2 id="forms-title" class="text-lg font-semibold">Forms</h2>
			<Card.Root>
				<Card.Content class="grid gap-6 md:grid-cols-2">
					<FormField
						id="preview-name"
						label="Display name"
						description="The name other students can see."
					>
						{#snippet children({ id, describedBy, invalid })}
							<Input
								{id}
								bind:value
								aria-describedby={describedBy}
								aria-invalid={invalid}
								autocomplete="off"
							/>
						{/snippet}
					</FormField>
					<FormField
						id="preview-email"
						label="Email address"
						description="Use your KAIST address."
						error="Enter a valid KAIST email address."
					>
						{#snippet children({ id, describedBy, invalid })}
							<Input
								{id}
								type="email"
								value="invalid"
								aria-describedby={describedBy}
								aria-invalid={invalid}
								autocomplete="off"
							/>
						{/snippet}
					</FormField>
					<FormField id="preview-notes" label="Notes" optional class="md:col-span-2">
						{#snippet children({ id, describedBy, invalid })}
							<Textarea
								{id}
								bind:value={notes}
								aria-describedby={describedBy}
								aria-invalid={invalid}
							/>
						{/snippet}
					</FormField>
					<p
						class="min-w-0 text-sm break-words text-muted-foreground md:col-span-2"
						data-testid="field-value"
					>
						Field value: {value || 'Empty'}
					</p>
				</Card.Content>
			</Card.Root>
			<FormAlert title="Check the highlighted field"
				>Correct the email address and try again.</FormAlert
			>
			<FormAlert tone="info" title="Shared feedback"
				>Descriptions and errors stay next to their controls.</FormAlert
			>
		</section>

		<section id="states" aria-labelledby="states-title" class="space-y-4">
			<h2 id="states-title" class="text-lg font-semibold">Empty and loading states</h2>
			<StatePanel
				icon={ShoppingBagIcon}
				title="Nothing here yet"
				description="Try a different search or check back later."
			/>
			<PageSkeleton variant="rows" label="Loading activity" />
		</section>
	</div>
</AppShell>
