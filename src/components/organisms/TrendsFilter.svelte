<script lang="ts">
	import type { TrendsKind, TrendsView } from "#lib/domain/trends"
	import type { LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import FilterChips from "#components/molecules/FilterChips.svelte"
	import FilterSheet from "#components/organisms/FilterSheet.svelte"
	import { sortOwners } from "#lib/domain/owner"
	import { DEFAULT_TRENDS_VIEW, TRENDS_KINDS, TRENDS_RANGES } from "#lib/domain/trends"
	import { locationName, sortLocations } from "#lib/i18n/format"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { toggled } from "#lib/ui/toggle"

	/**
	 * The _Trends_ tab's filter sheet (DD-232), under *Filter trends*, with no sort and no group:
	 * *Range* (3, 6 or 12 months, or everything), *Kept in*, *Account holder* and *Shows*
	 * (purchases, payments; at least one), then *Clear all* and *Show N months*. It edits a draft of
	 * `view`, counted live by `count`; only the apply button hands it back (`onapply`).
	 */
	interface Props {
		view: TrendsView
		locations: LocationRecord[]
		owners: readonly OwnerRecord[]
		/** How many months a view would show. */
		count: (view: TrendsView) => number
		onapply: (view: TrendsView) => void
		onclose: () => void
	}

	const { view, locations, owners, count, onapply, onclose }: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	// svelte-ignore state_referenced_locally
	let draft = $state.raw<TrendsView>({ ...view })

	const shown = $derived(count(draft))
	const showLabel = $derived.by(() => {
		void lang
		if (shown === 0) return t("tx.filter.nothing")
		return t(shown === 1 ? "trends.filter.show.one" : "trends.filter.show.many", { count: shown })
	})
	const ranges = $derived.by(() => {
		void lang
		return TRENDS_RANGES.map((range) => ({
			value: String(range),
			label: range === "all" ? t("trends.range.all") : t("trends.range.months", { count: range }),
		}))
	})
	const places = $derived.by(() => {
		void lang
		return sortLocations(locations).map((record) => ({ value: record.id, label: locationName(record) }))
	})
	const ownerOptions = $derived(sortOwners(owners).map((owner) => ({ value: owner.id, label: owner.name })))
	const kinds = $derived.by(() => {
		void lang
		return TRENDS_KINDS.map((kind) => ({ value: kind, label: t(`trends.kind.${kind}`) }))
	})

	const set = (patch: Partial<TrendsView>) => {
		draft = { ...draft, ...patch }
	}

	/** Toggles a kind; the last one shown stays, since a chart of nothing says nothing. */
	const toggleKind = (kind: string) => {
		const next = TRENDS_KINDS.filter((k) => toggled(draft.shows, kind as TrendsKind).includes(k))
		if (next.length > 0) set({ shows: next })
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<FilterSheet
	heading={tr("trends.filter.title")}
	{shown}
	label={showLabel}
	onclear={() => {
		draft = { ...DEFAULT_TRENDS_VIEW, q: draft.q }
	}}
	onapply={() => onapply({ ...draft })}
	{onclose}>
	{#snippet filterPart()}
		<FilterChips
			legend={tr("trends.filter.range")}
			name="range"
			options={ranges}
			selected={[String(draft.range)]}
			ontoggle={(value: string) =>
				set({ range: TRENDS_RANGES.find((r) => String(r) === value) ?? DEFAULT_TRENDS_VIEW.range })} />
		<FilterChips
			legend={tr("ready.filter.location")}
			name="location"
			options={places}
			selected={draft.locations}
			ontoggle={(location: string) => set({ locations: toggled(draft.locations, location) })} />
		<FilterChips
			legend={tr("ready.filter.owner")}
			name="owner"
			options={ownerOptions}
			selected={draft.owners}
			ontoggle={(owner: string) => set({ owners: toggled(draft.owners, owner) })} />
		<FilterChips
			legend={tr("trends.filter.shows")}
			name="kind"
			options={kinds}
			selected={draft.shows}
			ontoggle={toggleKind} />
	{/snippet}
</FilterSheet>
