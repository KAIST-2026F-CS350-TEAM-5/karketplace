<script lang="ts">
	import { untrack } from 'svelte';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import type { DemoGateway } from './demo-gateway.svelte.ts';

	let { gateway: providedGateway }: { gateway: DemoGateway } = $props();
	const gateway = untrack(() => providedGateway);
	let resource = $state('first');
	let confirmed = $state(0);
	const account = $derived(
		gateway.session.status === 'authenticated' ? gateway.session.user.id : 'anonymous'
	);
	const query = createQuery(
		gateway,
		() => ['preview', resource],
		(signal) =>
			gateway.request<{ value: string }>({ path: `/_preview/${account}/${resource}`, signal }),
		{ keepPrevious: true }
	);
	const action = createAction(gateway, () =>
		gateway.request<null>({
			path: `/_preview/${account}/write`,
			method: 'POST',
			body: { value: resource }
		})
	);
	async function submitTwice() {
		const first = action.submit();
		void action.submit();
		const result = await first;
		if (result?.ok) confirmed++;
	}
</script>

<AppShell>
	<PageHeader
		title="Data boundary"
		description="Development fixture. Requests are intercepted by the browser tests."
	/>
	<div class="flex flex-wrap gap-2">
		<Button onclick={() => gateway.select('alice')}>Use Alice</Button>
		<Button onclick={() => gateway.select('bob')}>Use Bob</Button>
		<Button onclick={() => gateway.select(null)}>Sign out</Button>
		<Button onclick={() => (resource = resource === 'first' ? 'second' : 'first')}
			>Change resource</Button
		>
		<Button onclick={() => void query.refetch()}>Refetch</Button>
		<Button onclick={() => void submitTwice()} disabled={action.pending}>Submit twice</Button>
	</div>
	<div class="mt-6 space-y-2">
		<p data-testid="account">{account}</p>
		<p data-testid="query-status">{query.current.status}</p>
		<p data-testid="query-value">
			{query.current.status === 'ready' ? query.current.data.value : 'No private data'}
		</p>
		<p data-testid="confirmations">Confirmed: {confirmed}</p>
		<p data-testid="pending">{action.pending ? 'pending' : 'idle'}</p>
		{#if query.current.status === 'error'}<FormAlert>{query.current.error.message}</FormAlert>{/if}
		{#if action.error}<FormAlert>{action.error.message}</FormAlert>{/if}
	</div>
</AppShell>
