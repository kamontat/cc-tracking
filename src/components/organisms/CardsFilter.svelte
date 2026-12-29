<script lang="ts">
	import type { CardsFee, CardsState, CardsStatus, CardsUsage, CardsView } from "#lib/domain/cards-view"
	import type { LimitGroup, LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { SheetTab } from "#lib/ui/sheet-tab"

	import { onMount } from "svelte"

	import FilterChips from "#components/molecules/FilterChips.svelte"
	import GroupChoices from "#components/molecules/GroupChoices.svelte"
	import CardListFilter from "#components/organisms/CardListFilter.svelte"
	import {
		CARDS_DIRS,
		CARDS_FEES,
		CARDS_SORTS,
		CARDS_STATES,
		CARDS_STATUSES,
		CARDS_USAGES,
		DEFAULT_CARDS_VIEW,
	} from "#lib/domain/cards-view"
	import { groupLabel } from "#lib/domain/owner"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { toggled } from "#lib/ui/toggle"

	/**
	 * The Cards page's filter sheet: the sheet every list of cards shares (`CardListFilter`) under
	 * the heading *Filter cards*, with Cards' sorts, a *Limit group* section (every stored group A
	 * to Z as `name (holder)`, folded past ten and findable past fifteen (`GroupChoices`), left out
	 * with none, DD-257), a *Status* section (*Ready to use*: a card that
	 * can take a purchase now), a *Usage* section (*Used this statement*, *Not used this statement*,
	 * *Used before*, *Never used*) and a *Balance* section (*Owes*, *Owes this statement*, *Overdue*,
	 * *Due in 7 days*, *Has credit*) and an *Annual fee* section (*Waived this year*, *Not waived
	 * yet*, *Can't be waived*, *No fee*); in each, any of the picked ones, and none is any.
	 * Only the apply button hands the draft back, once the sheet has slid away (`onapply`). Close,
	 * Escape and the backdrop call `onclose`.
	 */
	interface Props {
		/** The tab to open on: the control that opened the sheet. */
		tab?: SheetTab
		view: CardsView
		/** The stored locations, every one offered, A to Z by shown name. */
		locations: LocationRecord[]
		/** The stored owners, every one offered, A to Z by name. */
		owners?: readonly OwnerRecord[]
		/** The stored limit groups, every one offered, A to Z by name. */
		groups?: readonly LimitGroup[]
		/** How many cards a view would show. */
		count: (view: CardsView) => number
		/** The draft view, once the sheet has slid away; the page takes the sheet off screen. */
		onapply: (view: CardsView) => void
		/** The reader closed it; the page takes it off screen. */
		onclose: () => void
	}

	const { view, locations, owners, groups = [], count, onapply, onclose, tab }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const groupOptions = $derived.by(() => {
		const locale = lang
		return [...groups]
			.sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }) || a.id.localeCompare(b.id))
			.map((group) => ({ value: group.id, label: groupLabel(group, owners) }))
	})

	const usageOptions = $derived.by(() => {
		void lang
		return CARDS_USAGES.map((value) => ({ value, label: t(`cards.usage.${value}`) }))
	})

	const statusOptions = $derived.by(() => {
		void lang
		return CARDS_STATUSES.map((value) => ({ value, label: t(`cards.status.${value}`) }))
	})

	const stateOptions = $derived.by(() => {
		void lang
		return CARDS_STATES.map((value) => ({ value, label: t(`cards.state.${value}`) }))
	})

	const feeOptions = $derived.by(() => {
		void lang
		return CARDS_FEES.map((value) => ({ value, label: t(`cards.fee.${value}`) }))
	})

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<CardListFilter
	heading={tr("cards.filter.title")}
	{tab}
	{view}
	defaults={DEFAULT_CARDS_VIEW}
	fields={CARDS_SORTS}
	dirs={CARDS_DIRS}
	{locations}
	{owners}
	{count}
	{onapply}
	{onclose}>
	{#snippet filters(draft: CardsView, set: (patch: Partial<CardsView>) => void)}
		{#if groupOptions.length > 0}
			<GroupChoices
				legend={tr("cards.filter.group")}
				options={groupOptions}
				selected={draft.groups}
				ontoggle={(group: string) => set({ groups: toggled(draft.groups, group) })} />
		{/if}
		<FilterChips
			legend={tr("cards.filter.status")}
			name="status"
			options={statusOptions}
			selected={draft.status}
			ontoggle={(status: string) => set({ status: toggled(draft.status, status as CardsStatus) })} />
		<FilterChips
			legend={tr("cards.filter.usage")}
			name="usage"
			options={usageOptions}
			selected={draft.usage}
			ontoggle={(usage: string) => set({ usage: toggled(draft.usage, usage as CardsUsage) })} />
		<FilterChips
			legend={tr("cards.filter.state")}
			name="state"
			options={stateOptions}
			selected={draft.states}
			ontoggle={(state: string) => set({ states: toggled(draft.states, state as CardsState) })} />
		<FilterChips
			legend={tr("cards.filter.fee")}
			name="fee"
			options={feeOptions}
			selected={draft.fee}
			ontoggle={(fee: string) => set({ fee: toggled(draft.fee, fee as CardsFee) })} />
	{/snippet}
</CardListFilter>
