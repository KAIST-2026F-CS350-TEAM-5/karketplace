# Shared frontend presentation

Routes compose the shared UI and supply navigation, selected states and action snippets. The
application shell handles layout and menu interaction. Feature routes own session data, API calls
and permissions.

The initial controls and light theme are adapted from `karketplace_draft`, branch `impl/backend`
at `7a0f24a`. Only the controls needed for this presentation foundation are included.

| Location                    | Responsibility                                                  |
| --------------------------- | --------------------------------------------------------------- |
| `src/lib/styles/tokens.css` | Shared semantic colors and base corner radius                   |
| `src/routes/layout.css`     | Tailwind theme mapping, typography and focus appearance         |
| `src/lib/components/ui/`    | Button, input, textarea, label, badge, card, skeleton and sheet |
| `src/lib/components/app/`   | Brand, icons, shell, headers, forms and shared page states      |
| `src/routes/dev/ui/`        | Development review page; returns 404 in production              |

## Visual rules

Use Pretendard, neutral paper and charcoal colors, and spacing or fills to distinguish surfaces.
Keep focus indicators and validation states visible. Use semantic tokens instead of choosing a
new color in each screen. Icons use bundled Heroicons data with Iconify's offline renderer.
Decorative icons are hidden from assistive technology by default; pass an `Icon` label when an
icon conveys meaning independently. Fonts and icons are served locally.

## Shell and navigation

`AppShell` accepts a children snippet, optional actions, an optional main-content class and a list
of `NavigationItem` values. Each item supplies a resolved `href`, label, optional icon, current
state and unread count. Parent routes filter the list for the current user.

The shell uses a content width of 72rem, with route-level overrides for narrower screens. Desktop
navigation starts at 48rem. Smaller viewports use a modal menu and bottom navigation for up to four
items. Main padding includes the bottom safe area. The menu traps focus, restores focus on Escape
and closes when a destination is selected or the viewport crosses into desktop layout.

Pass links built with SvelteKit's `resolve()`, including hash links. The shell includes a skip link
to its main region. Keep route titles in `PageHeader`; render actions through its actions snippet.

## Forms and feedback

`FormField` owns the label, description and inline error. Its children snippet receives `id`,
`describedBy` and `invalid`; forward these to the control:

```svelte
<FormField id="display-name" label="Display name" error={nameError}>
	{#snippet children({ id, describedBy, invalid })}
		<Input {id} bind:value={name} aria-describedby={describedBy} aria-invalid={invalid} />
	{/snippet}
</FormField>
```

Use `FormAlert` for operation-level feedback and `StatePanel` for empty or unavailable pages.
`Button` supports native actions and resolved links. A disabled link removes its destination,
leaves the tab order and suppresses click callbacks, including programmatic clicks.
Buttons with JavaScript click callbacks stay disabled until hydration attaches their handlers.

`PageSkeleton` provides grid, detail, form, row, profile and table shapes. Loading wrappers expose
their busy state and text label. Skeletons stop pulsing when the user requests reduced motion;
the sheet also removes its transition animations.

## Review and validation

Run `pnpm dev`, then open <http://localhost:5173/dev/ui> to review the shared components.
Production requests to that route return 404.

From the repository root:

```sh
pnpm lint
pnpm check
pnpm build
pnpm --filter @karketplace/web exec playwright install chromium
pnpm --filter @karketplace/web test:e2e
```

The browser suite starts a development server on port 4178 and the built Node server on port 4179.
It checks layout overflow, keyboard and resize behavior, form associations, disabled controls,
reduced motion and production exclusion of the review page. CI retains the report and screenshots
for seven days.
