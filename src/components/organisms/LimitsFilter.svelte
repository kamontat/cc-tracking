<script lang="ts">
	import type { LimitsGroup, LimitsSort, LimitsUsed, LimitsView } from "#lib/domain/limits-view"
	import type { SortDir } from "#lib/domain/sort"
	import type { OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { SheetTab } from "#lib/ui/sheet-tab"

	import { onMount } from "svelte"

	import FilterChips from "#components/molecules/FilterChips.svelte"
	import SortChoices from "#components/molecules/SortChoices.svelte"
	import FilterSheet from "#components/organisms/FilterSheet.svelte"
	import { DEFAULT_LIMITS_VIEW, LIMITS_DIRS, LIMITS_GROUPS, LIMITS_SORTS, LIMITS_USED } from "#lib/domain/limits-view"
	import { DEFAULT_OWNERS, sortOwners } from "#lib/domain/owner"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { groupingLabel } from "#lib/ui/group-label"
	import { toggled } from "#lib/ui/toggle"

	/**
	 * The Limits tab's filter sheet (RD-22), drawn like Cards': *Account holder* and *Share used*
	 * (bands, DD-256) on its Filter tab
	 * and *Sort by* (name, room, used, with which way, `SortChoices`) on its Sort tab and *Group by* (account holder, status,
	 * none, DD-255) on its Group tab, under the heading *Filter limits*, then *Clear all* (which keeps the search) and *Show N limits*. It
	 * edits a draft of `view`, counted live by `count`; only the apply button hands it back, once
	 * the sheet has slid away (`onapply`). Close, Escape and the backdrop call `onclose`.
	 */
	interface Props {
		/** The tab to open on: the control that opened the sheet. */
		tab?: SheetTab
		view: LimitsView
		/** The stored owners, every one offered, A to Z by name; the starting three when not given. */
		owners?: readonly OwnerRecord[]
		/** How many groups a view would show. */
		count: (view: LimitsView) => number
		onapply: (view: LimitsView) => void
		onclose: () => void
	}

	const { view, owners = DEFAULT_OWNERS, count, onapply, onclose, tab }: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	// svelte-ignore state_referenced_locally
	let draft = $state.raw<LimitsView>({ ...view })

	const shown = $derived(count(draft))
	const ownerOptions = $derived(sortOwners(owners).map((owner) => ({ value: owner.id, label: owner.name })))
	const showLabel = $derived.by(() => {
		void lang
		if (shown === 0) return t("tx.filter.nothing")
		return t(shown === 1 ? "limits.filter.show.one" : "limits.filter.show.many", { count: shown })
	})

	const usedOptions = $derived.by(() => {
		void lang
		return LIMITS_USED.map((value) => ({ value, label: t(`limits.used.${value}`) }))
	})

	const groupOptions = $derived.by(() => {
		void lang
		return LIMITS_GROUPS.map((value) => ({ value, label: groupingLabel(value) }))
	})

	const set = (patch: Partial<LimitsView>) => {
		draft = { ...draft, ...patch }
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<FilterSheet
	heading={tr("limits.filter.title")}
	{shown}
	label={showLabel}
	onclear={() => {
		draft = { ...DEFAULT_LIMITS_VIEW, q: draft.q }
	}}
	onapply={() => onapply({ ...draft })}
	{tab}
	{onclose}>
	{#snippet filterPart()}
		<FilterChips
			legend={tr("ready.filter.owner")}
			name="owner"
			options={ownerOptions}
			selected={draft.owners}
			ontoggle={(owner: string) => set({ owners: toggled(draft.owners, owner) })} />
		<FilterChips
			legend={tr("limits.filter.used")}
			name="used"
			options={usedOptions}
			selected={draft.used}
			ontoggle={(band: string) => set({ used: toggled(draft.used, band as LimitsUsed) })} />
	{/snippet}
	{#snippet sortPart()}
		<SortChoices
			legend={tr("cards.filter.sortBy")}
			fields={LIMITS_SORTS}
			defaults={LIMITS_DIRS}
			field={draft.sort}
			dir={draft.dir}
			onchange={(pick: { field: LimitsSort; dir: SortDir }) => set({ sort: pick.field, dir: pick.dir })} />
	{/snippet}
	{#snippet groupPart()}
		<FilterChips
			legend={tr("filter.group")}
			name="by"
			options={groupOptions}
			selected={[draft.by]}
			ontoggle={(value: string) => set({ by: value as LimitsGroup })} />
	{/snippet}
</FilterSheet>
