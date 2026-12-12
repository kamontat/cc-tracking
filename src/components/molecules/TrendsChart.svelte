<script lang="ts">
	import type { TrendsKind, TrendsMonth } from "#lib/domain/trends"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import { monthName, parseDate, shortMonth } from "#lib/domain/date"
	import { formatAmount, formatCompact } from "#lib/domain/money"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { chartScale } from "#lib/ui/trends-words"

	/**
	 * One of the _Trends_ tab's two charts (DD-232), in a panel under its title. `flow`: a pair of
	 * bars a month, purchases (orange) and payments (blue), each only while _Shows_ has it, with a
	 * legend. `owed`: one line through what the cards owed at each month's end, its last point
	 * marked and labelled. Both share one value axis from zero (below it for credit), its round
	 * steps as faint rules labelled at the start, and the months along the foot (the year under the
	 * first and each January). Each month is one button over the whole height, named in words with
	 * every figure, so the chart reads without the picture; pressing it opens the month
	 * (`onpick`), and the open one is marked `aria-pressed` and shaded.
	 */
	interface Props {
		kind: "flow" | "owed"
		months: TrendsMonth[]
		/** What the flow chart draws. */
		shows?: readonly TrendsKind[]
		/** The open month's period, shaded. */
		current?: string | null
		onpick: (period: string) => void
		/** A test hook: `data-testid`. */
		testid?: string | undefined
	}

	const { kind, months, shows = ["purchase", "payment"], current = null, onpick, testid }: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const buys = $derived(kind === "flow" && shows.includes("purchase"))
	const pays = $derived(kind === "flow" && shows.includes("payment"))

	const scale = $derived(
		chartScale(
			kind === "owed"
				? months.map((m) => m.owed)
				: months.flatMap((m) => [...(buys ? [m.purchases] : []), ...(pays ? [m.payments] : [])]),
		),
	)
	/** Where `value` sits up the plot, as a share of 100. */
	const at = (value: number) => ((value - scale.lo) / (scale.hi - scale.lo)) * 100
	const zero = $derived(at(0))
	/** A bar's height, as a share of the room above the zero rule. */
	const bar = (value: number) => `${(Math.max(0, at(value) - zero) / (100 - zero)) * 100}%`

	/** The line through each month's centre, in a box `months.length` wide and 100 high. */
	const points = $derived(months.map((m, i) => `${i + 0.5},${100 - at(m.owed)}`).join(" "))
	const last = $derived(months.at(-1))

	/**
	 * Every label when they fit, else every second, third…, always the last. `thin` marks the ones
	 * a narrow chart leaves out too (every other shown one), the year kept.
	 */
	const every = $derived(Math.max(1, Math.ceil(months.length / 12)))
	const label = (index: number, period: string) => {
		void lang
		const date = `${period}-01`
		const { year, month } = parseDate(date)
		const step = months.length - 1 - index
		const shown = step % every === 0
		return {
			name: shown ? shortMonth(date, lang) : "",
			year: shown && (index === 0 || month === 1) ? String(year) : null,
			thin: shown && step % (2 * every) !== 0,
		}
	}

	const named = (m: TrendsMonth) => {
		void lang
		return tr("trends.month.name", {
			month: `${monthName(m.start, lang)} ${parseDate(m.start).year}`,
			purchases: formatAmount(m.purchases),
			payments: formatAmount(m.payments),
			owed: formatAmount(m.owed),
		})
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<section class="trend" data-kind={kind} data-testid={testid}>
	<div class="trend__head">
		<h2 class="trend__title">{tr(kind === "flow" ? "trends.flow.title" : "trends.owedChart.title")}</h2>
		{#if kind === "flow"}
			<ul class="trend__legend">
				{#if buys}
					<li data-series="purchase">{tr("trends.kind.purchase")}</li>
				{/if}
				{#if pays}
					<li data-series="payment">{tr("trends.kind.payment")}</li>
				{/if}
			</ul>
		{:else}
			<small class="trend__note">{tr("trends.owedChart.note")}</small>
		{/if}
	</div>
	<div class="trend__plot" style:--trend-zero="{zero}%">
		{#each scale.ticks as tick (tick)}
			<span class="trend__tick" data-zero={tick === 0 ? "" : undefined} style:inset-block-end="{at(tick)}%"
				><span aria-hidden="true">{formatCompact(tick)}</span></span
			>
		{/each}
		<div class="trend__cols">
			{#each months as month (month.period)}
				<button
					type="button"
					class="trend__col"
					data-period={month.period}
					aria-label={named(month)}
					title={named(month)}
					aria-pressed={current === month.period ? "true" : "false"}
					onclick={() => onpick(month.period)}>
					{#if kind === "flow"}
						<span class="trend__bars" aria-hidden="true">
							{#if buys}
								<i data-series="purchase" style:block-size={bar(month.purchases)}></i>
							{/if}
							{#if pays}
								<i data-series="payment" style:block-size={bar(month.payments)}></i>
							{/if}
						</span>
					{/if}
				</button>
			{/each}
		</div>
		<!-- After the months, so the open month's shade sits under the line, not over it. -->
		{#if kind === "owed" && months.length > 0}
			<svg class="trend__line" viewBox="0 0 {months.length} 100" preserveAspectRatio="none" aria-hidden="true">
				<polyline {points} />
			</svg>
			{#if last}
				<span
					class="trend__end"
					style:inset-inline-start="{((months.length - 0.5) / months.length) * 100}%"
					style:inset-block-end="{at(last.owed)}%"
					aria-hidden="true"
					><b data-numeric>{formatCompact(last.owed)}</b></span
				>
			{/if}
		{/if}
	</div>
	<ol class="trend__months" aria-hidden="true">
		{#each months as month, index (month.period)}
			{@const words = label(index, month.period)}
			<li data-thin={words.thin ? "" : undefined}>
				<span>{words.name}</span>
				{#if words.year}
					<small>{words.year}</small>
				{/if}
			</li>
		{/each}
	</ol>
</section>

<style>
	.trend {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		container: trend / inline-size;
		min-inline-size: 0;
		padding: var(--cc-space-3) var(--cc-panel-padding) var(--cc-space-4);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-md);
	}

	.trend__head {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: var(--cc-space-1) var(--cc-space-3);
		align-items: baseline;
		justify-content: space-between;
	}

	.trend__title {
		margin: 0;
		font-size: var(--cc-text-md);
	}

	.trend__note {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
	}

	.trend__legend {
		display: flex;
		gap: var(--cc-space-3);
		margin: 0;
		padding: 0;
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		list-style: none;
	}

	.trend__legend li {
		display: flex;
		gap: var(--cc-space-1);
		align-items: center;
	}

	.trend__legend li::before {
		inline-size: var(--cc-space-3);
		block-size: var(--cc-space-3);
		content: "";
		background: var(--series);
		border-radius: var(--cc-radius-xs);
	}

	[data-series="purchase"] {
		--series: var(--cc-chart-buy);
	}

	[data-series="payment"] {
		--series: var(--cc-chart-pay);
	}

	/* The plot: the axis labels in a gutter at its start, the rules and the months across the rest. */
	.trend__plot {
		position: relative;
		block-size: var(--cc-trend-height);
		margin-block-start: var(--cc-space-2);
		margin-inline-start: var(--cc-trend-axis);
	}

	.trend__tick {
		position: absolute;
		inset-inline: 0;
		border-block-start: var(--cc-border-width) solid var(--cc-border);
	}

	.trend__tick[data-zero] {
		border-block-start-color: var(--cc-text-muted);
	}

	.trend__tick > span {
		position: absolute;
		inset-inline-end: calc(100% + var(--cc-space-2));
		font-size: var(--cc-text-2xs);
		font-variant-numeric: tabular-nums;
		line-height: 1;
		color: var(--cc-text-muted);
		white-space: nowrap;
		translate: 0 -50%;
	}

	.trend__line {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		overflow: visible;
		pointer-events: none;
	}

	.trend__line polyline {
		fill: none;
		stroke: var(--cc-text);
		stroke-width: var(--cc-rule-width);
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	/* The last month's point, ringed in the surface, its figure above it. */
	.trend__end {
		position: absolute;
		inline-size: var(--cc-space-3);
		block-size: var(--cc-space-3);
		pointer-events: none;
		background: var(--cc-text);
		border: var(--cc-rule-width) solid var(--cc-surface);
		border-radius: var(--cc-radius-pill);
		translate: -50% 50%;
	}

	.trend__end b {
		position: absolute;
		inset-block-end: calc(100% + var(--cc-space-1));
		inset-inline-end: 0;
		font-size: var(--cc-text-xs);
		color: var(--cc-text);
		white-space: nowrap;
	}

	.trend__cols {
		position: absolute;
		inset: 0;
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
	}

	/* A month: one button the plot's full height, its bars standing on the zero rule. `.page`
	   outranks app.css's `.page button`. */
	:global(.page) .trend__col {
		position: relative;
		display: block;
		min-inline-size: 0;
		block-size: 100%;
		padding: 0;
		background: transparent;
		border: 0;
		border-radius: var(--cc-radius-xs);
		box-shadow: none;
	}

	:global(.page) .trend__col:hover {
		background: color-mix(in oklab, var(--cc-surface-sunken) 70%, transparent);
	}

	:global(.page) .trend__col[aria-pressed="true"] {
		background: var(--cc-accent-surface);
	}

	:global(.page) .trend__col:focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring-inset);
	}

	/* From the zero rule to the top: a bar's height is its share of that. */
	.trend__bars {
		position: absolute;
		inset-block: 0 var(--trend-zero);
		inset-inline: 0;
		display: flex;
		gap: var(--cc-border-width);
		align-items: flex-end;
		justify-content: center;
	}

	.trend__bars i {
		display: block;
		flex: 0 1 var(--cc-trend-bar-max);
		min-inline-size: var(--cc-border-width);
		background: var(--series);
		border-radius: var(--cc-radius-xs) var(--cc-radius-xs) 0 0;
	}

	.trend__months {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		margin: 0;
		margin-inline-start: var(--cc-trend-axis);
		padding: 0;
		list-style: none;
	}

	.trend__months li {
		font-size: var(--cc-text-2xs);
		line-height: 1.3;
		color: var(--cc-text-muted);
		text-align: center;
		white-space: nowrap;
	}

	.trend__months small {
		display: block;
		font-size: inherit;
	}

	/* A narrow chart names every other month, so the short names never run together. */
	@container trend (max-width: 30rem) {
		.trend__months li[data-thin] > span {
			visibility: hidden;
		}
	}

	@media (forced-colors: active) {
		.trend__bars i,
		.trend__legend li::before,
		.trend__end {
			forced-color-adjust: none;
			background: CanvasText;
		}

		.trend__line polyline {
			stroke: CanvasText;
		}
	}
</style>
