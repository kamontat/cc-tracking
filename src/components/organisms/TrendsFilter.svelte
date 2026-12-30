<script lang="ts">
	import type { TrendsView } from "#lib/domain/trends"
	import type { LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import FilterChips from "#components/molecules/FilterChips.svelte"
	import FilterSheet from "#components/organisms/FilterSheet.svelte"
	import { sortOwners } from "#lib/domain/owner"
	import { DEFAULT_TRENDS_VIEW } from "#lib/domain/trends"
	import { locationName, sortLocations } from "#lib/i18n/format"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { toggled } from "#lib/ui/toggle"

	/**
	 * The _Trends_ tab's filter sheet (DD-232), under *Filter trends*, with no sort and no group:
	 * *Kept in* and *Account holder*, then *Clear all* and *Show N months*. The range is the
	 * dashboard's own buttons, so it is kept as it is. It edits a draft of `view`, counted live by
	 * `count`; only the apply button hands it back (`onapply`).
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
	const places = $derived.by(() => {
		void lang
		return sortLocations(locations).map((record) => ({ value: record.id, label: locationName(record) }))
	})
	const ownerOptions = $derived(sortOwners(owners).map((owner) => ({ value: owner.id, label: owner.name })))
	const set = (patch: Partial<TrendsView>) => {
		draft = { ...draft, ...patch }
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
		draft = { ...DEFAULT_TRENDS_VIEW, q: draft.q, range: draft.range }
	}}
	onapply={() => onapply({ ...draft })}
	{onclose}>
	{#snippet filterPart()}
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
	{/snippet}
</FilterSheet>
