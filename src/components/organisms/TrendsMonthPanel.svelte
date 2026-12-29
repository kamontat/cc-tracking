<script lang="ts">
	import type { TrendsKind, TrendsMonth } from "#lib/domain/trends"
	import type { LimitGroup, PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { RecordPanel } from "#lib/ui/record-panel.svelte"

	import { onMount } from "svelte"

	import SidePanel from "#components/molecules/SidePanel.svelte"
	import { dayMonth, monthName, parseDate } from "#lib/domain/date"
	import { formatAmount, MINUS } from "#lib/domain/money"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { cardLine, groupColor, groupPattern } from "#lib/ui/card-label"
	import { rangeText } from "#lib/ui/glance"
	import { trendsLedgerLink } from "#lib/ui/tx-query"

	/**
	 * The _Trends_ tab's month panel (`?period=YYYY-MM`, DD-232), beside the charts from 900px and
	 * over them below, as a day opens on _Owed_: the month and its dates (_So far, to 12 Dec_ for this
	 * month), what was bought and paid in it (as _Shows_ has them) and what was owed at its end, then
	 * each card that moved, a row list: its chip and name, what it bought and paid, and what it owed.
	 * A card opens its panel a step deeper (`panel.deeper`), so Back returns to the month. _Open in
	 * Ledger_ goes to the Ledger over the month's dates. A month the range no longer holds says so.
	 */
	interface Props {
		panel: RecordPanel
		months: TrendsMonth[]
		groups: LimitGroup[]
		shows: readonly TrendsKind[]
		today: PlainDate
	}

	const { panel, months, groups, shows, today }: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const id = $derived(panel.view?.kind === "period" && !panel.view.form ? panel.view.id : null)
	const month = $derived(id ? (months.find((m) => m.period === id) ?? null) : null)
	const thisMonth = $derived(month !== null && month.end === today)
	const buys = $derived(shows.includes("purchase"))
	const pays = $derived(shows.includes("payment"))

	const head = $derived.by(() => {
		void lang
		if (!id) return { title: "", detail: "" }
		const start = `${id}-01`
		const title = `${monthName(start, lang)} ${parseDate(start).year}`
		if (!month) return { title, detail: "" }
		return {
			title,
			detail: thisMonth
				? tr("trends.panel.soFar", { date: dayMonth(month.end, lang) })
				: rangeText({ from: month.start, to: month.end }, lang),
		}
	})

	const owes = (amount: number) =>
		amount < 0
			? tr("trends.panel.credit", { amount: formatAmount(-amount) })
			: tr("trends.panel.owes", { amount: formatAmount(amount) })

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

{#if id}
	<SidePanel title={head.title} detail={head.detail} onclose={() => panel.close()}>
		<div class="trend-month">
			{#if month}
				<dl class="trend-month__figures">
					{#if buys}
						<div data-field="purchases">
							<dt>{tr("trends.kind.purchase")}</dt>
							<dd data-numeric>{formatAmount(month.purchases)}</dd>
						</div>
					{/if}
					{#if pays}
						<div data-field="payments">
							<dt>{tr("trends.kind.payment")}</dt>
							<dd data-numeric>{formatAmount(month.payments)}</dd>
						</div>
					{/if}
					<div data-field="owed">
						<dt>{tr(thisMonth ? "trends.panel.owedSoFar" : "trends.panel.owed")}</dt>
						<dd data-numeric>
							{month.owed < 0
								? tr("trends.panel.credit", { amount: formatAmount(-month.owed) })
								: formatAmount(month.owed)}
						</dd>
					</div>
				</dl>
				{#if month.cards.length > 0}
					<div class="row-panel">
						{#each month.cards as line (line.card.id)}
							<button
								type="button"
								class="set-row"
								data-card={line.card.id}
								onclick={() => panel.deeper({ kind: "card", id: line.card.id })}>
								<span
									class="mini"
									data-g={groupColor(line.card, groups) ?? undefined}
									data-p={groupPattern(line.card, groups)}
									>{line.card.last4}</span
								>
								<span class="set-row__text">
									<span>{cardLine(line.card.id, line.card, { short: true })}</span>
									<small class="set-row__sub trend-month__moves">
										{#if buys && line.purchaseCount > 0}
											<span data-series="purchase">+{formatAmount(line.purchases)}</span>
										{/if}
										{#if pays && line.paymentCount > 0}
											<span data-series="payment">{MINUS}{formatAmount(line.payments)}</span>
										{/if}
									</small>
								</span>
								<span class="trend-month__owed" data-numeric>{owes(line.owed)}</span>
							</button>
						{/each}
					</div>
				{:else}
					<p class="trend-month__none">{tr("trends.panel.none")}</p>
				{/if}
				<a class="btn" data-variant="quiet" href={trendsLedgerLink(month)}>{tr("trends.panel.ledger")}</a>
			{:else}
				<p class="trend-month__none">{tr("trends.panel.none")}</p>
			{/if}
		</div>
	</SidePanel>
{/if}

<style>
	.trend-month {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
	}

	/* The month's figures, one a line: the label, then the amount at the end. */
	.trend-month__figures {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		margin: 0;
	}

	.trend-month__figures > div {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-3);
		align-items: baseline;
		justify-content: space-between;
	}

	.trend-month__figures dt {
		color: var(--cc-text-muted);
	}

	.trend-month__figures dd {
		margin: 0;
		font-weight: 700;
		white-space: nowrap;
	}

	.trend-month__figures [data-field="owed"] dd {
		font-size: var(--cc-text-lg);
	}

	.trend-month__moves {
		display: flex;
		flex-wrap: wrap;
		gap: var(--cc-space-2);
	}

	.trend-month__moves span::before {
		display: inline-block;
		inline-size: var(--cc-space-2);
		block-size: var(--cc-space-2);
		margin-inline-end: var(--cc-space-1);
		content: "";
		background: var(--series);
		border-radius: var(--cc-radius-pill);
	}

	[data-series="purchase"] {
		--series: var(--cc-chart-buy);
	}

	[data-series="payment"] {
		--series: var(--cc-chart-pay);
	}

	.trend-month__owed {
		margin-inline-start: auto;
		font-size: var(--cc-text-sm);
		white-space: nowrap;
	}

	.trend-month__none {
		margin: 0;
		color: var(--cc-text-muted);
	}

	.trend-month > .btn {
		align-self: flex-start;
	}
</style>
