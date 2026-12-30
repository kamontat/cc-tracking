<script lang="ts">
	import type { TrendsStat } from "#lib/ui/trends-words"

	import Sparkline from "#components/atoms/Sparkline.svelte"

	/**
	 * One of the _Trends_ dashboard's key figures (DD-232): its label, the figure, a short note with
	 * an arrow (in the warning tone for more spent or owed, the good one for less), and its trend as
	 * a line along the tile's foot.
	 */
	interface Props {
		stat: TrendsStat
	}

	const { stat }: Props = $props()
</script>

<div class="stat" data-field={stat.field}>
	<span class="stat__label">{stat.label}</span>
	<b class="stat__value">{stat.value}</b>
	{#if stat.note}
		<small class="stat__note" data-dir={stat.dir ?? undefined} data-tone={stat.tone ?? undefined}>{stat.note}</small>
	{/if}
	<span class="stat__spark"><Sparkline values={stat.series} series={stat.kind} /></span>
</div>

<style>
	.stat {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		min-inline-size: 0;
		padding: var(--cc-space-3) var(--cc-space-3) 0;
		overflow: hidden;
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.stat__label {
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	.stat__value {
		font-size: var(--cc-text-xl);
		font-variant-numeric: tabular-nums;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	.stat__note {
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	.stat__note[data-dir="up"]::before {
		content: "▲ ";
	}

	.stat__note[data-dir="down"]::before {
		content: "▼ ";
	}

	.stat__note[data-tone="warn"] {
		color: var(--cc-warning);
	}

	.stat__note[data-tone="good"] {
		color: var(--cc-success);
	}

	/* The line runs the tile's full width, under its padding. */
	.stat__spark {
		display: block;
		block-size: var(--cc-dash-spark-height);
		margin: var(--cc-space-2) calc(-1 * var(--cc-space-3)) 0;
	}
</style>
