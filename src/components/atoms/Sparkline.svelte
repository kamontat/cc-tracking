<script lang="ts">
	import type { GroupColor } from "#lib/domain/group-color"

	/**
	 * A small trend line (DD-232): a point a value, oldest first, scaled from zero (or the lowest
	 * credit) to the largest, over a faint area. It wears a series' colour (`series`: purchases,
	 * payments, or what is owed) or a limit group's (`group`). Only a picture: the figures beside it
	 * carry the same, so it is hidden from screen readers.
	 */
	interface Props {
		values: readonly number[]
		series?: "purchase" | "payment" | "owed" | undefined
		group?: GroupColor | null | undefined
		/** The faint area under the line; on by default. */
		area?: boolean
	}

	const { values, series, group, area = true }: Props = $props()

	const lo = $derived(Math.min(0, ...values))
	const hi = $derived(Math.max(0, ...values))
	const y = (v: number) => (hi === lo ? 100 : Math.round((100 - ((v - lo) / (hi - lo)) * 100) * 100) / 100)
	const line = $derived(values.map((v, i) => `${i + 0.5},${y(v)}`).join(" "))
	const fill = $derived(`${0.5},100 ${line} ${values.length - 0.5},100`)
</script>

{#if values.length > 0}
	<svg
		class="sparkline"
		viewBox="0 0 {values.length} 100"
		preserveAspectRatio="none"
		aria-hidden="true"
		data-series={series}
		data-g={group ?? undefined}>
		{#if area}
			<polygon points={fill} />
		{/if}
		<polyline points={line} />
	</svg>
{/if}

<style>
	.sparkline {
		--line: var(--cc-text-muted);
		display: block;
		inline-size: 100%;
		block-size: 100%;
		overflow: visible;
	}

	.sparkline[data-series="purchase"] {
		--line: var(--cc-chart-buy);
	}

	.sparkline[data-series="payment"] {
		--line: var(--cc-chart-pay);
	}

	.sparkline[data-series="owed"] {
		--line: var(--cc-accent);
	}

	.sparkline[data-g] {
		--line: var(--g-fg);
	}

	polyline {
		fill: none;
		stroke: var(--line);
		stroke-width: var(--cc-rule-width);
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	polygon {
		fill: var(--line);
		opacity: var(--cc-dash-area-opacity);
	}

	@media (forced-colors: active) {
		polyline {
			stroke: CanvasText;
		}

		polygon {
			fill: none;
		}
	}
</style>
