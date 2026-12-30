<script lang="ts">
	import type { TrendsRange, TrendsView } from "#lib/domain/trends"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { AddressBar } from "#lib/ui/address-bar"
	import type { MoneyData } from "#lib/ui/money-data"
	import type { Opened } from "#lib/ui/startup"
	import type { TrendsTab } from "#lib/ui/tx-query"

	import { onMount, untrack } from "svelte"

	import GaugeTile from "#components/atoms/GaugeTile.svelte"
	import BarList from "#components/molecules/BarList.svelte"
	import CategoryBars from "#components/molecules/CategoryBars.svelte"
	import DashGroup from "#components/molecules/DashGroup.svelte"
	import DonutChart from "#components/molecules/DonutChart.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import FilterControls from "#components/molecules/FilterControls.svelte"
	import StatTile from "#components/molecules/StatTile.svelte"
	import TrendsCardsTable from "#components/molecules/TrendsCardsTable.svelte"
	import TrendsChart from "#components/molecules/TrendsChart.svelte"
	import CardPanel from "#components/organisms/CardPanel.svelte"
	import TrendsFilter from "#components/organisms/TrendsFilter.svelte"
	import TrendsMonthPanel from "#components/organisms/TrendsMonthPanel.svelte"
	import { today } from "#lib/domain/date"
	import { toGroupColor } from "#lib/domain/group-color"
	import { formatAmount } from "#lib/domain/money"
	import { ownerName } from "#lib/domain/owner"
	import {
		TRENDS_KINDS,
		TRENDS_RANGES,
		trendsByGroup,
		trendsCardRows,
		trendsMonthDays,
		trendsMonths,
		trendsOwedByCard,
		trendsPace,
		trendsTotals,
		trendsWeekdays,
	} from "#lib/domain/trends"
	import { nameOfLocation } from "#lib/i18n/format"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { browserBar } from "#lib/ui/address-bar"
	import { cardName, groupColor } from "#lib/ui/card-label"
	import { loadMoneyData } from "#lib/ui/money-data"
	import { createPageState } from "#lib/ui/page-state"
	import { RecordPanel } from "#lib/ui/record-panel.svelte"
	import { SidePanels } from "#lib/ui/side-panels.svelte"
	import { openRepository } from "#lib/ui/startup"
	import { trendsPaidOff, trendsStats } from "#lib/ui/trends-words"
	import { readTrendsTab, readTrendsView, TRENDS_ADDRESS, TRENDS_TABS, writeTrendsView } from "#lib/ui/tx-query"

	/**
	 * Transactions' _Trends_ tab (`/transactions/trends`, DD-232), an experiment (DD-231), as a
	 * dashboard: Cards' search and _Filter_ (`TrendsFilter`: places, holders) beside the range
	 * buttons, the key figures (`StatTile`s and the _Paid off_ gauge), then tabs (`?tab=`) of panels
	 * in groups that fold (`DashGroup`). _Overview_: cash flow (purchases against payments a month,
	 * spend by limit group), balance (owed at each month's end, owed by card), the cards table, and
	 * the patterns (by weekday, by day of the month), folded. _Spending_, _Payments_ and _Cards_
	 * each keep the panels about that. A month opens in the panel (`TrendsMonthPanel`, `?period=`);
	 * a card opens its own panel (`?card=`, `CardPanel`). The view is in the address
	 * (`?q=&f.locations=&f.owners=&f.range=&tab=`, rewritten in place).
	 */
	interface Props {
		/** Opens the store; tests pass one over an in-memory repository. */
		open?: () => Promise<Opened>
		/** Today's date, read once. */
		clock?: () => Date
		/** The address bar; tests pass one that records and plays Back and Forward. */
		address?: AddressBar
		/** Makes a payment's id, in the card's panel. */
		newId?: () => string
	}

	const {
		open = () => openRepository(),
		clock = () => new Date(),
		address = browserBar(),
		newId = () => crypto.randomUUID(),
	}: Props = $props()

	let opening: Promise<Opened> | null = null
	const openOnce = () => {
		opening ??= open()
		return opening
	}

	/** The open month, or a card, in the address and history (RD-23). */
	const panel = untrack(() => new RecordPanel({ address, path: TRENDS_ADDRESS, kinds: ["card", "period"] }))

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	/** Monday first, as the patterns count; the catalog's weekdays run from Sunday. */
	const WEEKDAYS = [
		"date.weekday.1",
		"date.weekday.2",
		"date.weekday.3",
		"date.weekday.4",
		"date.weekday.5",
		"date.weekday.6",
		"date.weekday.0",
	] as const

	const now = untrack(() => today(clock()))
	let repo: Repository | null = null
	let data = $state.raw<MoneyData | null>(null)
	let view = $state.raw<TrendsView>(untrack(() => readTrendsView(address.search(), [])))
	let tab = $state<TrendsTab>(untrack(() => readTrendsTab(address.search())))
	// One side panel at a time: the record's or the filter's (DD-194).
	const side = untrack(() => new SidePanels(panel))
	let startupFailure = $state<(() => string) | null>(null)
	let painted = $state(0)

	const readAddress = (money: MoneyData | null) =>
		readTrendsView(
			address.search(),
			money ? money.locations.map((record) => record.id) : [],
			money ? money.owners.map((record) => record.id) : undefined,
		)

	const page = createPageState({
		fetch: async () => {
			if (!repo) return
			const money = await loadMoneyData(repo, now)
			view = readAddress(money)
			data = money
		},
		fallbackKey: "home.error.read",
		paint: () => {
			painted++
		},
	})

	const error = $derived.by(() => {
		void lang
		void painted
		return startupFailure ? startupFailure() : page.error
	})

	const monthsFor = (v: TrendsView) => (data ? trendsMonths(data, v, now) : [])
	const months = $derived(monthsFor(view))
	const anything = $derived(
		data !== null && (data.purchases.length > 0 || data.payments.some((p) => p.status === "paid")),
	)
	const totals = $derived(trendsTotals(months))
	const pace = $derived(trendsPace(months))
	const stats = $derived.by(() => {
		void lang
		return trendsStats(months, view.range)
	})
	const paidOff = $derived.by(() => {
		void lang
		return trendsPaidOff(totals)
	})
	const openPeriod = $derived(panel.record?.kind === "period" ? panel.record.id : null)

	const groups = $derived(data?.groups ?? [])
	const slices = $derived(
		trendsByGroup(months, groups).map((g) => ({
			key: g.group.id,
			label: g.group.name,
			amount: formatAmount(g.amount),
			share: g.share,
			group: toGroupColor(g.group.color),
		})),
	)
	const owedCards = $derived.by(() => {
		const lines = trendsOwedByCard(months)
		const top = lines[0]?.owed ?? 0
		return lines.map((line) => ({
			key: line.card.id,
			label: cardName(line.card.id, line.card),
			amount: formatAmount(line.owed),
			share: top > 0 ? line.owed / top : 0,
			group: groupColor(line.card, groups),
		}))
	})
	const cardRows = $derived(
		trendsCardRows(months).map((row) => ({
			id: row.card.id,
			name: cardName(row.card.id, row.card),
			group: groups.find((g) => g.id === row.card.limitGroupId)?.name ?? "",
			color: groupColor(row.card, groups),
			spent: formatAmount(row.purchases),
			series: row.series,
			paidOff: row.purchases > 0 ? `${Math.round((row.payments / row.purchases) * 100)}%` : "—",
			owed: formatAmount(row.owed),
		})),
	)
	const weekdays = $derived.by(() => {
		void lang
		if (!data) return []
		return trendsWeekdays(data, view, now).map((value, index) => ({
			label: t(WEEKDAYS[index] ?? "date.weekday.1"),
			value,
		}))
	})
	const monthDays = $derived(
		data ? trendsMonthDays(data, view, now).map((value, index) => ({ label: String(index + 1), value })) : [],
	)

	const write = () => {
		address.replace(panel.keep(`${TRENDS_ADDRESS}${writeTrendsView(view, tab)}`))
	}

	const change = (patch: Partial<TrendsView>) => {
		view = { ...view, ...patch }
		write()
	}

	const pickTab = (next: TrendsTab) => {
		tab = next
		write()
	}

	/** Opens a month in the panel; the open one again closes it. */
	const pick = (period: string) => {
		if (openPeriod === period) panel.close()
		else panel.show({ kind: "period", id: period })
	}

	const openCard = (id: string) => {
		panel.show({ kind: "card", id })
	}

	const rangeLabel = (range: TrendsRange) => {
		void lang
		return range === "all" ? t("trends.range.allShort") : t("trends.range.short", { count: range })
	}

	/** The active filters as removable chips; each clears only itself. */
	const chips = $derived.by(() => {
		void lang
		const places = data?.locations ?? []
		return [
			...view.locations.map((location) => ({
				key: `loc:${location}`,
				label: nameOfLocation(places, location),
				clear: () => change({ locations: view.locations.filter((l) => l !== location) }),
			})),
			...view.owners.map((owner) => ({
				key: `owner:${owner}`,
				label: ownerName(owner, data?.owners),
				clear: () => change({ owners: view.owners.filter((o) => o !== owner) }),
			})),
		]
	})

	const onRetry = () => {
		if (startupFailure) location.reload()
		else void page.load()
	}

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		const stopPanel = panel.start()
		const removePop = address.onPop(() => {
			view = readAddress(data)
			tab = readTrendsTab(address.search())
		})
		void (async () => {
			const opened = await openOnce()
			if (!opened.ok) {
				startupFailure = opened.message
				return
			}
			repo = opened.repo
			await page.load()
		})()
		return () => {
			unsubscribe()
			removePop()
			stopPanel()
		}
	})
</script>

{#snippet flowChart()}
	<div class="dash-cell" data-span="wide">
		<TrendsChart kind="flow" {months} current={openPeriod} onpick={pick} testid="trends-flow" />
	</div>
{/snippet}

{#snippet seriesChart(kind: "purchase" | "payment")}
	<div class="dash-cell" data-span={kind === "purchase" ? "wide" : "full"}>
		<TrendsChart
			kind="flow"
			{months}
			shows={[kind]}
			average={kind === "purchase" ? pace.purchases : pace.payments}
			current={openPeriod}
			onpick={pick}
			testid={kind === "purchase" ? "trends-purchases" : "trends-payments"} />
	</div>
{/snippet}

{#snippet donut()}
	<div class="dash-cell">
		<DonutChart title={tr("trends.groups.title")} {slices} empty={tr("trends.groups.none")} />
	</div>
{/snippet}

{#snippet owedChart()}
	<div class="dash-cell" data-span="wide">
		<TrendsChart kind="owed" {months} current={openPeriod} onpick={pick} testid="trends-owed" />
	</div>
{/snippet}

{#snippet owedList()}
	<div class="dash-cell">
		<BarList
			title={tr("trends.owedCards.title")}
			rows={owedCards}
			empty={tr("trends.owedCards.none")}
			onpick={openCard} />
	</div>
{/snippet}

{#snippet cardsTable(span: "wide" | "full")}
	<div class="dash-cell" data-span={span}>
		<TrendsCardsTable rows={cardRows} onpick={openCard} />
	</div>
{/snippet}

{#snippet patterns()}
	<div class="dash-cell" data-span="half">
		<CategoryBars title={tr("trends.weekdays.title")} bars={weekdays} />
	</div>
	<div class="dash-cell" data-span="half">
		<CategoryBars title={tr("trends.monthDays.title")} bars={monthDays} every={5} />
	</div>
{/snippet}

<div class="panel-layout" data-panel={side.open ? "" : undefined}>
	<div class="trends-main">
		<ErrorBanner message={error} retryLabel={tr("common.reload")} onretry={onRetry} />
		{#if data}
			{#if !anything}
				<p class="empty">{tr("trends.empty")}</p>
			{:else}
				<FilterControls
					q={view.q}
					placeholder={tr("cards.searchPlaceholder")}
					onsearch={(q: string) => change({ q })}
					onopen={() => {
						side.toggleFilter(true)
					}}
					count={chips.length}
					{chips} />
				<fieldset class="trends-range" aria-label={tr("trends.filter.range")}>
					{#each TRENDS_RANGES as range (range)}
						<button
							type="button"
							aria-pressed={view.range === range ? "true" : "false"}
							onclick={() => change({ range })}>
							{rangeLabel(range)}
						</button>
					{/each}
				</fieldset>
				<div class="trends-stats">
					{#each stats as stat (stat.field)}
						<StatTile {stat} />
					{/each}
					<GaugeTile label={tr("trends.paidOff.title")} pct={paidOff.pct} text={paidOff.text} note={paidOff.note} />
				</div>
				<div class="trends-tabs" role="tablist" aria-label={tr("trends.tabs")}>
					{#each TRENDS_TABS as name (name)}
						<button
							type="button"
							role="tab"
							id="trends-tab-{name}"
							aria-selected={tab === name ? "true" : "false"}
							aria-controls="trends-tabpanel"
							tabindex={tab === name ? 0 : -1}
							onclick={() => pickTab(name)}>
							{tr(`trends.tab.${name}`)}
						</button>
					{/each}
				</div>
				<div class="trends-tabpanel" id="trends-tabpanel" role="tabpanel" aria-labelledby="trends-tab-{tab}">
					{#key tab}
						{#if tab === "overview"}
							<DashGroup id="trends-flow-group" title={tr("trends.group.flow")} count={2}>
								<div class="dash-grid">{@render flowChart()}{@render donut()}</div>
							</DashGroup>
							<DashGroup id="trends-balance-group" title={tr("trends.group.balance")} count={2}>
								<div class="dash-grid">{@render owedChart()}{@render owedList()}</div>
							</DashGroup>
							<DashGroup id="trends-cards-group" title={tr("trends.group.cards")} count={1}>
								<div class="dash-grid">{@render cardsTable("full")}</div>
							</DashGroup>
							<DashGroup id="trends-patterns-group" title={tr("trends.group.patterns")} count={2} open={false}>
								<div class="dash-grid">{@render patterns()}</div>
							</DashGroup>
						{:else if tab === "spending"}
							<DashGroup id="trends-flow-group" title={tr("trends.group.flow")} count={2}>
								<div class="dash-grid">{@render seriesChart("purchase")}{@render donut()}</div>
							</DashGroup>
							<DashGroup id="trends-patterns-group" title={tr("trends.group.patterns")} count={2}>
								<div class="dash-grid">{@render patterns()}</div>
							</DashGroup>
						{:else if tab === "payments"}
							<DashGroup id="trends-flow-group" title={tr("trends.group.flow")} count={1}>
								<div class="dash-grid">{@render seriesChart("payment")}</div>
							</DashGroup>
							<DashGroup id="trends-balance-group" title={tr("trends.group.balance")} count={2}>
								<div class="dash-grid">{@render owedChart()}{@render owedList()}</div>
							</DashGroup>
						{:else}
							<DashGroup id="trends-cards-group" title={tr("trends.group.cards")} count={2}>
								<div class="dash-grid">{@render cardsTable("wide")}{@render owedList()}</div>
							</DashGroup>
						{/if}
					{/key}
				</div>
			{/if}
			{#if side.filter}
				<TrendsFilter
					{view}
					locations={data.locations}
					owners={data.owners}
					count={(draft: TrendsView) => monthsFor(draft).length}
					onapply={(next: TrendsView) => {
						side.closeFilter()
						change(next)
					}}
					onclose={() => {
						side.closeFilter()
					}} />
			{/if}
		{/if}
	</div>
	{#if data}
		<TrendsMonthPanel {panel} {months} groups={data.groups} shows={TRENDS_KINDS} today={now} />
	{/if}
	<CardPanel {panel} open={openOnce} {clock} {newId} onchange={() => void page.load()} />
</div>

<style>
	.trends-main {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
		min-inline-size: 0;
		container-type: inline-size;
	}

	.trends-tabs {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-1);
		overflow-x: auto;
		border-block-end: var(--cc-border-width) solid var(--cc-border);
	}

	:global(.page) .trends-tabs button {
		min-block-size: var(--cc-control-size);
		padding: 0 var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-text-muted);
		white-space: nowrap;
		background: transparent;
		border: 0;
		border-block-end: var(--cc-rule-width) solid transparent;
		border-radius: 0;
		box-shadow: none;
	}

	/* The range: a segmented control, the one on show raised. `.page` outranks app.css's `.page button`. */
	.trends-range {
		display: flex;
		flex-direction: row;
		align-self: flex-start;
		min-inline-size: 0;
		margin: 0;
		padding: var(--cc-space-1);
		border: 0;
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	:global(.page) .trends-range button {
		min-inline-size: var(--cc-space-7);
		min-block-size: var(--cc-control-size);
		padding: 0 var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-text-muted);
		background: transparent;
		border: 0;
		border-radius: var(--cc-radius-xs);
		box-shadow: none;
	}

	:global(.page) .trends-range button[aria-pressed="true"] {
		color: var(--cc-text);
		background: var(--cc-surface);
	}

	:global(.page) .trends-range button:focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring);
	}

	:global(.page) .trends-tabs button[aria-selected="true"] {
		color: var(--cc-text);
		border-block-end-color: var(--cc-accent);
	}

	:global(.page) .trends-tabs button:focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring-inset);
	}

	.trends-stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(var(--cc-dash-tile-min), 1fr));
		gap: var(--cc-space-2);
	}

	.trends-tabpanel {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
		min-inline-size: 0;
	}

	/* One column of panels until there is room for three; a wide one takes two, a full one all. */
	.dash-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-2);
	}

	.dash-cell {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}

	.dash-cell > :global(*) {
		flex: 1;
	}

	@container (min-width: 44rem) {
		.dash-grid {
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}

		.dash-cell {
			grid-column: span 2;
		}

		.dash-cell[data-span="wide"] {
			grid-column: span 4;
		}

		.dash-cell[data-span="half"] {
			grid-column: span 3;
		}

		.dash-cell[data-span="full"] {
			grid-column: 1 / -1;
		}
	}

	.empty {
		margin: 0;
		color: var(--cc-text-muted);
		padding: var(--cc-space-4);
		text-align: center;
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-md);
	}
</style>
