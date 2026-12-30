<script lang="ts">
	import type { Snippet } from "svelte"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount, untrack } from "svelte"

	import { getLocale, subscribe, t } from "#lib/i18n/index"

	/**
	 * A group of the _Trends_ dashboard's panels (DD-232), as a dashboard's row: a heading that folds
	 * its panels away and back (`aria-expanded`), and, while folded, how many panels it holds.
	 */
	interface Props {
		/** The panels' region id, for `aria-controls`. */
		id: string
		title: string
		count: number
		/** Whether it starts open; open by default. */
		open?: boolean
		children: Snippet
	}

	const { id, title, count, open = true, children }: Props = $props()

	let expanded = $state(untrack(() => open))
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<section class="dash-group">
	<h2 class="dash-group__title">
		<button
			type="button"
			class="dash-group__head"
			aria-expanded={expanded}
			aria-controls={id}
			onclick={() => {
				expanded = !expanded
			}}>
			{title}
		</button>
		{#if !expanded}
			<small class="dash-group__count">{tr("trends.group.count", { count })}</small>
		{/if}
	</h2>
	<div class="dash-group__body" {id} hidden={!expanded}>
		{#if expanded}
			{@render children()}
		{/if}
	</div>
</section>

<style>
	.dash-group {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		min-inline-size: 0;
	}

	/* Two classes, to outrank app.css's `.page h2`. */
	.dash-group .dash-group__title {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-2);
		align-items: center;
		margin: 0;
		font-size: var(--cc-text-md);
	}

	/* `.page` outranks app.css's `.page button`. */
	:global(.page) .dash-group__head {
		display: inline-flex;
		gap: var(--cc-space-2);
		align-items: center;
		min-block-size: var(--cc-control-size);
		padding: 0;
		font: inherit;
		font-weight: 650;
		color: var(--cc-text);
		background: transparent;
		border: 0;
		box-shadow: none;
	}

	:global(.page) .dash-group__head::before {
		inline-size: var(--cc-space-2);
		block-size: var(--cc-space-2);
		content: "";
		border-block-end: var(--cc-rule-width) solid currentcolor;
		border-inline-end: var(--cc-rule-width) solid currentcolor;
		rotate: 45deg;
		translate: 0 -25%;
		transition: rotate var(--cc-panel-motion);
	}

	:global(.page) .dash-group__head[aria-expanded="false"]::before {
		rotate: -45deg;
		translate: 0 0;
	}

	:global(.page) .dash-group__head:focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring);
	}

	.dash-group__count {
		font-size: var(--cc-text-xs);
		font-weight: 500;
		color: var(--cc-text-muted);
	}

	.dash-group__body[hidden] {
		display: none;
	}
</style>
