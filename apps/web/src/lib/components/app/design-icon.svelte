<script lang="ts" module>
	const icons = {
		listing: ['design/listing.svg', 24, 24, 'design/listing-active.svg'],
		request: ['design/request.svg', 24, 24],
		chat: ['design/chat.svg', 24, 24, 'design/chat-active.svg'],
		profile: ['design/profile.svg', 24, 24, 'design/profile-active.svg'],
		avatar: ['design/avatar.svg', 44, 44],
		add: ['design/add.svg', 40, 40],
		filters: ['design/filters.svg', 36, 36],
		search: ['design/search.svg', 48, 48]
	} as const;

	export type DesignIconName = keyof typeof icons;
</script>

<script lang="ts">
	import { asset } from '$app/paths';

	let { name, active = false }: { name: DesignIconName; active?: boolean } = $props();
	const graphic = $derived(icons[name]);
	const activeSource = $derived(graphic[3]);
</script>

<img
	src={asset(active && activeSource ? activeSource : graphic[0])}
	width={graphic[1]}
	height={graphic[2]}
	alt=""
	class:market-active-icon={active && !activeSource}
/>

<style>
	.market-active-icon {
		filter: brightness(0) invert(1);
	}
</style>
