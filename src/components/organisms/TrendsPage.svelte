<script lang="ts">
	import type { TrendsView } from "#lib/domain/trends"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { AddressBar } from "#lib/ui/address-bar"
	import type { MoneyData } from "#lib/ui/money-data"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, untrack } from "svelte"

	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import FilterControls from "#components/molecules/FilterControls.svelte"
	import GlancePanel from "#components/molecules/GlancePanel.svelte"
	import TrendsChart from "#components/molecules/TrendsChart.svelte"
	import CardPanel from "#components/organisms/CardPanel.svelte"
	import TrendsFilter from "#components/organisms/TrendsFilter.svelte"
	import TrendsMonthPanel from "#components/organisms/TrendsMonthPanel.svelte"
	import { today } from "#lib/domain/date"
	import { ownerName } from "#lib/domain/owner"
	import { DEFAULT_TRENDS_VIEW, TRENDS_KINDS, trendsMonths, trendsTotals } from "#lib/domain/trends"
	import { nameOfLocation } from "#lib/i18n/format"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { browserBar } from "#lib/ui/address-bar"
	import { loadMoneyData } from "#lib/ui/money-data"
	import { createPageState } from "#lib/ui/page-state"
	import { RecordPanel } from "#lib/ui/record-panel.svelte"
	import { SidePanels } from "#lib/ui/side-panels.svelte"
	import { openRepository } from "#lib/ui/startup"
	import { trendsGlance, trendsRangeWords } from "#lib/ui/trends-words"
	import { readTrendsView, TRENDS_ADDRESS, writeTrendsView } from "#lib/ui/tx-query"

	/**
	 * Transactions' _Trends_ tab (`/transactions/trends`, DD-232), an experiment (DD-231): month by
	 * month, what was bought on the cards, what was paid off them, and what they owed, laid out as
	 * Home's _Owed_. Cards' search and *Filter* (`TrendsFilter`: range, places, holders, shows), the
	 * glance (`trendsGlance`), then two charts (`TrendsChart`): purchases against payments, and what
	 * was owed at each month's end. A month opens in the panel (`TrendsMonthPanel`, `?period=`) with
	 * its cards; a card opens its panel a step deeper (`?card=`, `CardPanel`). The view is in the
	 * address (`?q=&f.locations=&f.owners=&f.range=&f.shows=`, rewritten in place).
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

	const now = untrack(() => today(clock()))
	let repo: Repository | null = null
	let data = $state.raw<MoneyData | null>(null)
	let view = $state.raw<TrendsView>(untrack(() => readTrendsView(address.search(), [])))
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
	const glance = $derived.by(() => {
		void lang
		return trendsGlance(trendsTotals(months), view)
	})
	const openPeriod = $derived(panel.record?.kind === "period" ? panel.record.id : null)

	const change = (patch: Partial<TrendsView>) => {
		view = { ...view, ...patch }
		address.replace(panel.keep(`${TRENDS_ADDRESS}${writeTrendsView(view)}`))
	}

	/** Opens a month in the panel; the open one again closes it. */
	const pick = (period: string) => {
		if (openPeriod === period) panel.close()
		else panel.show({ kind: "period", id: period })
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
			...(view.range === DEFAULT_TRENDS_VIEW.range
				? []
				: [
						{
							key: "range",
							label: trendsRangeWords(view.range),
							clear: () => change({ range: DEFAULT_TRENDS_VIEW.range }),
						},
					]),
			...TRENDS_KINDS.filter((kind) => !view.shows.includes(kind)).map((kind) => ({
				key: `kind:${kind}`,
				label: t(`trends.hide.${kind}`),
				clear: () => change({ shows: [...TRENDS_KINDS] }),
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
				<GlancePanel title={glance.title} aside={glance.aside} figures={glance.figures} testid="trends-glance" />
				<div class="trends-charts">
					<TrendsChart
						kind="flow"
						{months}
						shows={view.shows}
						current={openPeriod}
						onpick={pick}
						testid="trends-flow" />
					<TrendsChart kind="owed" {months} current={openPeriod} onpick={pick} testid="trends-owed" />
				</div>
				<p class="hint">{tr("trends.hint")}</p>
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
		<TrendsMonthPanel {panel} {months} groups={data.groups} shows={view.shows} today={now} />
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

	/* The two charts side by side once there is room, unless the panel takes it. */
	.trends-charts {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-4);
	}

	@container (min-width: 44rem) {
		.trends-charts {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.hint {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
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
