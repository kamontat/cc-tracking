<script lang="ts">
	import type { ListLine, PurchaseList } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { AddressBar } from "#lib/ui/address-bar"
	import type { ListLeave } from "#lib/ui/list-address"
	import type { MoneyData } from "#lib/ui/money-data"
	import type { MoreItem } from "#lib/ui/more-menu"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, untrack } from "svelte"

	import DetailPanel from "#components/molecules/DetailPanel.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import MoreMenu from "#components/molecules/MoreMenu.svelte"
	import ListElsewhere from "#components/organisms/ListElsewhere.svelte"
	import ListReply from "#components/organisms/ListReply.svelte"
	import { headerDate, today } from "#lib/domain/date"
	import { mergeCandidates } from "#lib/domain/purchase-list"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { browserBar } from "#lib/ui/address-bar"
	import { loadMoneyData } from "#lib/ui/money-data"
	import { createPageState } from "#lib/ui/page-state"
	import { cancelWaitingList, duplicateStoredList, mergeSameDayLists, moveListToDraft } from "#lib/ui/row-actions"
	import { writeListReply } from "#lib/ui/save-list-reply"
	import { openRepository } from "#lib/ui/startup"

	/**
	 * The spender's reply to the waiting list `listId`, a form in the list's panel (RD-26, DD-246),
	 * its head _Spender's reply_ over the list's date with the ⋯ (DD-220): _Duplicate_ (a new draft
	 * dated today, opened on its edit form), _Move back to draft_ (this list, now on the builder) and
	 * _Cancel list_, which asks once more and deletes the waiting list. Saving writes the purchases
	 * and the saved list, then shows the saved list. Each write tells `onleave` where to go
	 * (`ListLeave`). A list in any other state (or none) says so and links to where it can be
	 * opened. Everything here is the reader's data (DD-172).
	 *
	 * A card's sheet is not in the address, as the builder's is not: opening it takes a history
	 * entry of its own (`layer`, the panel's), so Back closes it; ‹ › within it change nothing in
	 * history; *Done* and Close step back over its entry.
	 */
	interface Props {
		/** The waiting list answered. */
		listId: string
		/** Opens the store; tests pass one over an in-memory repository. */
		open?: () => Promise<Opened>
		/** The page's only clock reading: today's date, and when the reply is saved. */
		clock?: () => Date
		/** The address bar, for a card sheet's entry in history. */
		address?: AddressBar
		/** Gives a card's sheet an entry in history (the panel's `layer`). */
		layer?: () => void
		/** Where to go after a write. */
		onleave?: (to: ListLeave) => void
		/** ‹ before the title: back to the list's summary. */
		onback?: (() => void) | undefined
		/** ×, Escape, the backdrop or a swipe down asked to close the panel. */
		onclose?: () => void
		/** A field changed, so closing asks first. */
		ontouch?: () => void
		/** The panel's width and full width, kept across its forms. */
		width?: number | null
		expanded?: boolean
		/** The id a duplicate is stored under. */
		newId?: () => string
	}

	let {
		listId,
		open = () => openRepository(),
		clock = () => new Date(),
		address = browserBar(),
		layer,
		onleave = () => {},
		onback,
		onclose = () => {},
		ontouch,
		width = $bindable(null),
		expanded = $bindable(false),
		newId = () => crypto.randomUUID(),
	}: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const now = untrack(() => today(clock()))
	const id = untrack(() => listId)
	let repo: Repository | null = null
	let data = $state.raw<MoneyData | null>(null)
	// What the form shows: frozen once a write succeeds, so it keeps the reply on its way out
	// rather than flash the list's new state before the next view opens.
	let shown = $state.raw<MoneyData | null>(null)
	let leaving = false
	let startupFailure = $state<(() => string) | null>(null)
	let painted = $state(0)
	/** The card whose sheet is open, in memory only. */
	let sheet = $state<string | null>(null)
	// Whether this form pushed the entry now showing: closing the sheet then steps back, so the
	// reply is not in history twice.
	let pushed = false

	const page = createPageState({
		fetch: async () => {
			if (!repo) return
			data = await loadMoneyData(repo, now)
			if (!leaving) shown = data
		},
		fallbackKey: "purchaseList.error.read",
		paint: () => {
			painted++
		},
	})

	const error = $derived.by(() => {
		void lang
		void painted
		return startupFailure ? startupFailure() : page.error
	})

	const onRetry = () => {
		if (startupFailure) location.reload()
		else void page.load()
	}

	const list = $derived(shown?.lists.find((l) => l.id === id))

	/** Opens, moves or closes a card's sheet, keeping history in step. */
	const onSheet = (next: string | null) => {
		if (next !== null && sheet === null) {
			pushed = true
			// The panel's own entry: Back to the reply must not have the router swap in a fresh page.
			if (layer) layer()
			else address.push(`${location.pathname}${address.search()}`, { ownPage: true })
		} else if (next === null && sheet !== null && pushed) {
			pushed = false
			// The pop that follows closes the sheet.
			address.back()
			return
		}
		sheet = next
	}

	/** Writes the reply (`writeListReply`), then shows the saved list. */
	const saveReply = async ({ lines, moveUnmade }: { lines: ListLine[]; moveUnmade: boolean }) => {
		const store = repo
		if (!store) return
		let saved: PurchaseList | undefined
		await page.guard(async () => {
			saved = await writeListReply(store, id ?? "", { lines, moveUnmade, now: clock() })
			leaving = true
		}, "reply.error.save")
		if (saved) onleave({ to: "list", id: saved.id })
	}

	/** Runs a ⋯ write; on success the form keeps what it shows and leaves for `to()`. */
	const leaveAfter = async (action: (store: Repository) => Promise<void>, key: MessageKey, to: () => ListLeave) => {
		const store = repo
		if (!store) return
		let done = false
		await page.guard(async () => {
			await action(store)
			done = true
			leaving = true
		}, key)
		if (done) onleave(to())
	}

	/** How many other waiting lists share this one's day (DD-187). */
	const others = $derived(list && shown ? mergeCandidates(list, shown.lists).length : 0)

	/** The head's ⋯ menu. */
	const menuItems = $derived.by((): MoreItem[] => {
		void lang
		const listId = id ?? ""
		let copy = ""
		// _Merge_ (DD-220): this list takes in the others of its day, and the reply opens again on it.
		const merge: MoreItem[] =
			others > 0
				? [
						{
							action: "merge",
							label: others === 1 ? t("row.merge.one") : t("row.merge.many", { count: others }),
							icon: "merge",
							onselect: () =>
								void leaveAfter(
									(store) => mergeSameDayLists(store, listId),
									"purchaseList.error.merge",
									() => ({ to: "edit", id: listId }),
								),
						},
					]
				: []
		return [
			{
				action: "duplicate",
				label: t("row.duplicate"),
				icon: "copy",
				onselect: () =>
					void leaveAfter(
						async (store) => {
							copy = await duplicateStoredList(store, listId, { newId, today: now })
						},
						"purchaseList.error.duplicate",
						() => ({ to: "edit", id: copy }),
					),
			},
			...merge,
			{
				action: "to-draft",
				label: t("row.toDraft"),
				icon: "undo",
				onselect: () =>
					void leaveAfter(
						(store) => moveListToDraft(store, listId),
						"purchaseList.error.toDraft",
						() => ({ to: "edit", id: listId }),
					),
			},
			{
				action: "cancel-list",
				label: t("reply.cancel"),
				icon: "cancel",
				variant: "danger",
				ask: t("row.cancelListAsk"),
				// Deletes the waiting list (DD-74), so it stops holding room; nothing was bought.
				onselect: () =>
					void leaveAfter(
						(store) => cancelWaitingList(store, listId),
						"reply.error.cancel",
						() => ({ to: "lists" }),
					),
			},
		]
	})

	const detail = $derived.by(() => {
		void lang
		return list ? t("reply.listFor", { date: headerDate(list.date, getLocale(), false) }) : ""
	})

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		const removePop = address.onPop(
			() => {
				// Back over the sheet's entry closes it; Forward onto it leaves it closed.
				sheet = null
				pushed = false
			},
			{ ownPage: true },
		)
		void (async () => {
			const opened = await open()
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
		}
	})
</script>

{#snippet menu()}
	<MoreMenu items={menuItems} />
{/snippet}

<DetailPanel
	title={tr("reply.title")}
	{detail}
	actions={shown && list?.status === "sent" ? menu : undefined}
	{onback}
	{onclose}
	{ontouch}
	form
	size="lg"
	bind:width
	bind:expanded>
	{#if shown && list?.status === "sent"}
		<ErrorBanner message={error} retryLabel={tr("common.reload")} onretry={onRetry} />
		<ListReply
			{list}
			cards={shown.cards}
			groups={shown.groups}
			owners={shown.owners}
			{sheet}
			onsheet={onSheet}
			onsavereply={saveReply} />
	{:else if shown}
		<ListElsewhere {list} {error} onretry={onRetry} />
	{:else}
		<ErrorBanner message={error} retryLabel={tr("common.reload")} onretry={onRetry} />
	{/if}
</DetailPanel>
