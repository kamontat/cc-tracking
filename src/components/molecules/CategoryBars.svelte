<script lang="ts">
	import { formatAmount } from "#lib/domain/money"

	/**
	 * A bar per category, scaled to the largest (DD-232's patterns: a weekday, a day of the month),
	 * each named in words with its amount and shown on hover. With many bars, only every `every`th
	 * label shows, and the first, so they never run together.
	 */
	interface Props {
		title: string
		bars: readonly { label: string; value: number }[]
		/** Name every so many bars; every one by default. */
		every?: number
	}

	const { title, bars, every = 1 }: Props = $props()

	const max = $derived(Math.max(0, ...bars.map((b) => b.value)))
	const shown = (index: number) => every === 1 || index === 0 || (index + 1) % every === 0
</script>

<section class="dash-panel cat-bars">
	<h2 class="dash-panel__title">{title}</h2>
	<ol>
		{#each bars as bar, index (index)}
			{@const name = `${bar.label}: ${formatAmount(bar.value)}`}
			<li aria-label={name} title={name}>
				<span class="cat-bars__plot"
					><i class="cat-bars__bar" style:block-size="{max > 0 ? Math.round((bar.value / max) * 100) : 0}%"></i></span
				>
				<span class="cat-bars__label" aria-hidden="true">{shown(index) ? bar.label : ""}</span>
			</li>
		{/each}
	</ol>
</section>

<style>
	ol {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: var(--cc-border-width);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		min-inline-size: 0;
	}

	.cat-bars__plot {
		display: flex;
		align-items: flex-end;
		block-size: var(--cc-dash-pattern-height);
		border-block-end: var(--cc-border-width) solid var(--cc-border);
	}

	.cat-bars__bar {
		display: block;
		inline-size: 100%;
		background: var(--cc-chart-buy);
		border-radius: var(--cc-radius-xs) var(--cc-radius-xs) 0 0;
	}

	li:hover .cat-bars__bar {
		filter: brightness(1.12);
	}

	.cat-bars__label {
		font-size: var(--cc-text-2xs);
		line-height: 1.3;
		color: var(--cc-text-muted);
		text-align: center;
		white-space: nowrap;
	}

	@media (forced-colors: active) {
		.cat-bars__bar {
			forced-color-adjust: none;
			background: CanvasText;
		}
	}
</style>
