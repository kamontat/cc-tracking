<script lang="ts">
	import type { GroupColor } from "#lib/domain/group-color"

	/**
	 * Amounts as horizontal bars, one row each (DD-232: _Owed by card_): its name and amount over a
	 * bar as long as its share of the largest, in its group's colour. A row is a button that opens
	 * what it names (`onpick` with its key).
	 */
	type Row = { key: string; label: string; amount: string; share: number; group: GroupColor | null }

	interface Props {
		title: string
		rows: readonly Row[]
		empty: string
		onpick: (key: string) => void
	}

	const { title, rows, empty, onpick }: Props = $props()
</script>

<section class="dash-panel bar-list">
	<h2 class="dash-panel__title">{title}</h2>
	{#if rows.length === 0}
		<p class="dash-empty">{empty}</p>
	{:else}
		<ul>
			{#each rows as row (row.key)}
				<li>
					<button type="button" data-g={row.group ?? undefined} onclick={() => onpick(row.key)}>
						<span class="bar-list__name">{row.label}</span>
						<b>{row.amount}</b>
						<span class="bar-list__track" aria-hidden="true"
							><i class="bar-list__fill" style:inline-size="{Math.round(Math.min(1, row.share) * 100)}%"></i></span
						>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	ul {
		display: flex;
		flex-direction: column;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.bar-list__name {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	/* `.page` outranks app.css's `.page button`. */
	:global(.page) .bar-list button {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--cc-space-1) var(--cc-space-2);
		inline-size: 100%;
		padding: var(--cc-space-2) 0;
		font: inherit;
		font-size: var(--cc-text-sm);
		color: var(--cc-text);
		text-align: start;
		background: transparent;
		border: 0;
		border-radius: var(--cc-radius-xs);
		box-shadow: none;
	}

	:global(.page) .bar-list button:hover .bar-list__name {
		text-decoration: underline;
	}

	:global(.page) .bar-list button:focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring);
	}

	b {
		font-variant-numeric: tabular-nums;
	}

	.bar-list__track {
		display: block;
		grid-column: 1 / -1;
		block-size: var(--cc-dash-bar-track);
		overflow: hidden;
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-pill);
	}

	.bar-list__fill {
		display: block;
		block-size: 100%;
		background: var(--g-fg, var(--cc-text-muted));
		border-radius: var(--cc-radius-pill);
	}

	@media (forced-colors: active) {
		.bar-list__fill {
			forced-color-adjust: none;
			background: CanvasText;
		}
	}
</style>
