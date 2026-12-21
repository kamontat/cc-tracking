<script lang="ts">
	import type { GroupRoom } from "#lib/domain/room"
	import type { Card, ListLine, PlainDate, PurchaseList } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { AddressBar } from "#lib/ui/address-bar"
	import type { ListLeave, ListSheet } from "#lib/ui/list-address"
	import type { ShareApi } from "#lib/ui/list-share"
	import type { MoneyData } from "#lib/ui/money-data"
	import type { MoreItem } from "#lib/ui/more-menu"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, tick, untrack } from "svelte"

	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import ModalPanel from "#components/molecules/ModalPanel.svelte"
	import MoreMenu from "#components/molecules/MoreMenu.svelte"
	import SidePanel from "#components/molecules/SidePanel.svelte"
	import ListAmounts from "#components/organisms/ListAmounts.svelte"
	import ListElsewhere from "#components/organisms/ListElsewhere.svelte"
	import { displayDate, headerDate, isValidDate, today } from "#lib/domain/date"
	import { isReady, readyRows, roomFor } from "#lib/domain/home"
	import { composeList, keptLines, lineAmount, listLines } from "#lib/domain/list-entry"
	import { formatAmount, formatAmountInput } from "#lib/domain/money"
	import { plannedOf } from "#lib/domain/pay"
	import { mergeCandidates, mergeLists } from "#lib/domain/purchase-list"
	import { messageOf } from "#lib/i18n/error"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { browserBar } from "#lib/ui/address-bar"
	import { cardLines } from "#lib/ui/card-label"
	import { browserShare, countWords, imageName, shareTable, shareText } from "#lib/ui/list-share"
	import { loadMoneyData } from "#lib/ui/money-data"
	import { createPageState } from "#lib/ui/page-state"
	import { deleteDraftList, duplicateStoredList, mergeSameDayLists, storedDraft } from "#lib/ui/row-actions"
	import { openRepository } from "#lib/ui/startup"

	/**
	 * Writing a purchase list in its panel (DD-221, DD-246): the builder is a form in the list's
	 * `SidePanel` (`lg`), its head the list's title over its date and count, with a draft's ⋯. The
	 * body is the cards and their amounts, the share block (Copy text, Save image: the list's
	 * table, built from what is typed now) and the bar with _Save as draft_ (amounts optional,
	 * DD-187) and _Mark as sent_. Saving on a day that already has a list of the same kind asks first
	 * whether to merge into it. `new` starts from `cards` (the address's, `?list=new&cards=…`) and
	 * tells `oncards` as cards are added and removed; `draft` reopens the stored draft `listId`, whose
	 * own lines hold no room, with the head's ⋯ (DD-220): _Duplicate_ (the stored draft, copied to a
	 * new one dated today, opened on its edit form) and _Delete draft_, which asks once more. A
	 * failed save keeps everything typed on screen under the banner. After a write it tells
	 * `onleave` where to go (`ListLeave`): the list saved (or merged into), a copy's edit form, or
	 * away once the draft is deleted.
	 *
	 * The add-a-card sheet is not in the address: opening it takes a history entry of its own
	 * (`layer`, the panel's), so Back closes it; moving within it changes nothing in history;
	 * closing it steps back over its entry.
	 */
	interface Props {
		mode: "new" | "draft"
		/** The stored draft a `draft` builder reopens. */
		listId?: string | undefined
		/** The cards a `new` builder starts with, in order; those that cannot take purchases drop. */
		cards?: readonly string[] | undefined
		/** Opens the store; tests pass one over an in-memory repository. */
		open?: () => Promise<Opened>
		/** The page's only clock reading: today's date, and when a list is marked sent. */
		clock?: () => Date
		/** The address bar, for the add-a-card sheet's entry in history. */
		address?: AddressBar
		/** A `new` list's cards changed (the panel writes them into the address). */
		oncards?: (cardIds: string[]) => void
		/** Gives the add-a-card sheet an entry in history (the panel's `layer`). */
		layer?: () => void
		/** Where to go after a write. */
		onleave?: (to: ListLeave) => void
		/** ‹ before the title: back to the list's summary. None for a new list. */
		onback?: (() => void) | undefined
		/** ×, Escape, the backdrop or a swipe down asked to close the panel. */
		onclose?: () => void
		/** A field changed, so closing asks first. */
		ontouch?: () => void
		/** The panel's width and full width, kept across its forms. */
		width?: number | null
		expanded?: boolean
		/** What this browser can do with the list's table (Copy text, Save image). */
		share?: ShareApi
		/** The id a new list is stored under. */
		newId?: () => string
	}

	let {
		mode,
		listId,
		cards: startCards = [],
		open = () => openRepository(),
		clock = () => new Date(),
		address = browserBar(),
		oncards = () => {},
		layer,
		onleave = () => {},
		onback,
		onclose = () => {},
		ontouch,
		width = $bindable(null),
		expanded = $bindable(false),
		share = browserShare(),
		newId = () => crypto.randomUUID(),
	}: Props = $props()

	/** `elsewhere` is a draft builder opened on an id that is not stored, or not a draft. */
	type View = "loading" | "amounts" | "elsewhere"

	/** How the last Copy text or Save image went, kept raw so it re-translates on a switch. */
	type ShareStatus =
		| { kind: "copied" }
		| { kind: "copy-failed" }
		| { kind: "image-saved" }
		| { kind: "image-shared" }
		| { kind: "image-failed"; failure: unknown }

	const unique = (ids: string[]): string[] => [...new Set(ids)]

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const now = untrack(() => today(clock()))
	let repo: Repository | null = null
	let data = $state.raw<MoneyData | null>(null)
	let view = $state<View>("loading")
	// The stored draft being edited, if any; its id is kept and its own lines hold no room.
	let editingId = $state<string | undefined>(undefined)
	// What a draft builder found instead of a draft: nothing, or a list in another state.
	let elsewhere = $state.raw<PurchaseList | undefined>(undefined)
	// The id this builder saves under, fixed on the first save so a retry overwrites, not doubles.
	let saveId: string | undefined
	let cardIds = $state.raw<string[]>([])
	// Cards a reopened draft (or this builder) had that can no longer take purchases, left out.
	let dropped = $state.raw<string[]>([])
	let date = $state<PlainDate>(now)
	// What was typed, by card, one text per order.
	let entries = $state.raw<Record<string, string[]>>({})
	let notes = $state.raw<Record<string, string[]>>({})
	// Each order's shop, by the card's shop id (DD-238); "" for none.
	let shopIds = $state.raw<Record<string, string[]>>({})
	let status = $state.raw<ShareStatus | null>(null)
	// A save waiting on its answer: the day already has `count` lists of the kind it would be.
	let asking = $state.raw<{
		list: { date: PlainDate; lines: ListLine[] }
		send: boolean
		count: number
		others: PurchaseList[]
	} | null>(null)
	let askRoot = $state<HTMLElement | undefined>()
	let startupFailure = $state<(() => string) | null>(null)
	let painted = $state(0)
	/** The open add-a-card sheet, in memory only. */
	let sheet = $state<ListSheet>(null)
	// Whether this builder pushed the entry now showing: closing the sheet then steps back, so the
	// list is not in history twice.
	let pushed = false

	const readyCards = (from: MoneyData): Card[] =>
		from.cards.filter((card) => isReady(card, from.groups, from.locations))

	// Reads the address once, against the first data that loads.
	const start = (from: MoneyData) => {
		const ready = new Set(readyCards(from).map((card) => card.id))
		if (mode === "new") {
			cardIds = unique(untrack(() => [...startCards])).filter((c) => ready.has(c))
			view = "amounts"
			return
		}
		const id = untrack(() => listId)
		const list = from.lists.find((l) => l.id === id)
		if (list?.status !== "draft") {
			elsewhere = list
			view = "elsewhere"
			return
		}
		editingId = list.id
		date = list.date
		const onList = unique(list.lines.map((line) => line.cardId))
		const kept = onList.filter((c) => ready.has(c))
		cardIds = kept
		dropped = onList.filter((c) => !ready.has(c))
		// Each of a card's lines is one of its orders, in the order stored.
		const typed: Record<string, string[]> = {}
		const noted: Record<string, string[]> = {}
		const shops: Record<string, string[]> = {}
		for (const line of list.lines) {
			if (!kept.includes(line.cardId)) continue
			// A draft's 0 is a card with no amount yet: its field opens blank.
			typed[line.cardId] = [...(typed[line.cardId] ?? []), line.amount > 0 ? formatAmountInput(line.amount) : ""]
			noted[line.cardId] = [...(noted[line.cardId] ?? []), line.note ?? ""]
			shops[line.cardId] = [...(shops[line.cardId] ?? []), line.shopId ?? ""]
		}
		entries = typed
		notes = noted
		shopIds = shops
		view = "amounts"
	}

	const page = createPageState({
		fetch: async () => {
			if (!repo) return
			const loaded = await loadMoneyData(repo, now)
			data = loaded
			if (view === "loading") start(loaded)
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

	/** The sub-header's muted line: the list's date and how many cards (and orders) are on it. */
	const subtitle = (count: { cards: number; orders: number }, on: PlainDate): string | undefined => {
		void lang
		return isValidDate(on)
			? countWords("purchaseList.subtitle", count, { date: headerDate(on, getLocale(), true) })
			: undefined
	}

	/** The amounts step's count: every card on the list, and every order typed or opened on it. */
	const entryCount = (ids: string[]) => ({
		cards: ids.length,
		orders: ids.reduce(
			(n, id) => n + Math.max(1, entries[id]?.length ?? 0, notes[id]?.length ?? 0, shopIds[id]?.length ?? 0),
			0,
		),
	})

	// A new list's address names its cards, so a reload or shared link shows the same ones; a
	// draft's cards come from the stored draft, so its address stays as it is.
	const syncAddress = () => {
		if (mode !== "new") return
		oncards([...cardIds])
	}

	/** Opens, moves or closes the add-a-card sheet, keeping history in step. */
	const onSheet = (next: ListSheet) => {
		if (next !== null && sheet === null) {
			pushed = true
			// The panel's own entry: Back to the list must not have the router swap in a fresh page.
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

	const onEntryChange = (next: {
		date: PlainDate
		entries: Record<string, string[]>
		notes?: Record<string, string[]>
		shopIds?: Record<string, string[]>
	}) => {
		date = next.date
		entries = { ...next.entries }
		notes = { ...next.notes }
		shopIds = { ...next.shopIds }
		asking = null
		// What was copied or saved no longer matches the list once it changes.
		status = null
	}

	/** What was typed, in satang by card; blank and not-money text read as 0. */
	const typedAmounts = () => {
		const out: Record<string, number[]> = {}
		for (const id of cardIds) out[id] = (entries[id] ?? []).map((text) => lineAmount(text) ?? 0)
		return out
	}

	/**
	 * The list as it goes to the spender: the lines with an amount, from the cards on the list now
	 * (the typed amounts can still hold a key for a card that was removed).
	 */
	const sendable = (): { date: PlainDate; lines: ListLine[] } => ({
		date,
		lines: listLines(cardIds, typedAmounts(), notes, shopIds),
	})

	/** *Mark as sent*. */
	const onSend = (next: { date: PlainDate }) => {
		date = next.date
		void save(sendable(), true)
	}

	/** *Save as draft*: every card stays, with or without an amount. */
	const onDraft = (next: { date: PlainDate }) => {
		date = next.date
		void save({ date, lines: keptLines(cardIds, typedAmounts(), notes, shopIds) }, false)
	}

	const onRemove = (cardId: string) => {
		cardIds = cardIds.filter((id) => id !== cardId)
		syncAddress()
	}

	const onAdd = (cardId: string) => {
		if (!cardIds.includes(cardId)) cardIds = [...cardIds, cardId]
		syncAddress()
	}

	/**
	 * The amounts step's cards, every ready card (the sheet's picker) and each one's room; a card
	 * no longer ready drops off and says so.
	 */
	const amounts = $derived.by(() => {
		if (!data) return null
		const from = data
		const rows = readyRows(from, now)
		const byId = new Map(rows.map((row) => [row.card.id, row.card]))
		const cards = cardIds.flatMap((id) => byId.get(id) ?? [])
		const rooms = new Map<string, GroupRoom>()
		for (const row of rows) {
			const room = roomFor(row.card, from, editingId)
			if (room) rooms.set(row.card.id, room)
		}
		return { rows, cards, rooms, gone: cardIds.filter((id) => !byId.has(id)) }
	})

	// A card that stopped being ready since the page opened leaves the list, and says so.
	$effect(() => {
		const gone = amounts?.gone ?? []
		if (gone.length === 0) return
		dropped = unique([...dropped, ...gone])
		cardIds = cardIds.filter((id) => !gone.includes(id))
	})

	const droppedNote = $derived.by(() => {
		void lang
		if (!data || dropped.length === 0) return ""
		return t(dropped.length === 1 ? "purchaseList.dropped.one" : "purchaseList.dropped.many", {
			cards: cardLines(dropped, data.cards),
		})
	})

	/** What Copy text and Save image share: the list as it would be sent now. */
	const table = () => (data ? shareTable(sendable(), data.cards) : null)

	const copy = async () => {
		const words = table()
		if (!share.copy || !words) return
		try {
			await share.copy(shareText(words))
			status = { kind: "copied" }
		} catch {
			status = { kind: "copy-failed" }
		}
	}

	const saveImage = async () => {
		const words = table()
		if (!share.saveImage || !words) return
		try {
			const outcome = await share.saveImage(words, imageName(date))
			// Closing the share sheet is the reader changing their mind, not a failure.
			status = outcome === "cancelled" ? null : { kind: outcome === "shared" ? "image-shared" : "image-saved" }
		} catch (failure) {
			status = { kind: "image-failed", failure }
		}
	}

	/** The other lists on `on` of the kind this save makes: drafts, or lists waiting for the spender. */
	const sameDay = (lists: PurchaseList[], on: PlainDate, send: boolean) =>
		lists.filter((l) => l.id !== editingId && l.date === on && l.status === (send ? "sent" : "draft"))

	/**
	 * Saves `list` as a draft or sent. When the day already has a list of that kind, it asks first
	 * (`asking`); `merge` is the answer: true adds this list to the first of them, taking in the
	 * rest, and removes this draft if it was stored; false saves it on its own.
	 */
	const save = async (list: { date: PlainDate; lines: ListLine[] }, send: boolean, merge?: boolean) => {
		const store = repo
		if (!store || !data) return
		if (merge === undefined) {
			const others = sameDay(data.lists, list.date, send)
			if (others.length > 0) {
				asking = { list, send, count: others.length, others }
				await tick()
				askRoot?.querySelector<HTMLElement>('[data-action="merge"]')?.focus()
				return
			}
		}
		asking = null
		let saved = false
		let landed: string | undefined
		await page.guard(
			async () => {
				if (editingId) await storedDraft(store, editingId)
				saveId ??= editingId ?? newId()
				const composed = composeList({
					id: saveId,
					date: list.date,
					lines: list.lines,
					send,
					now: clock().toISOString(),
				})
				const [into, ...rest] = merge ? sameDay(await store.listPurchaseLists(), list.date, send) : []
				if (!into) {
					await store.savePurchaseList(composed)
					landed = composed.id
				} else {
					landed = into.id
					// Written before anything goes, so a failure part-way leaves a line twice, never lost.
					await store.savePurchaseList(mergeLists(into, [composed, ...rest]))
					if (editingId) await store.deletePurchaseList(editingId)
					for (const other of rest) await store.deletePurchaseList(other.id)
				}
				saved = true
			},
			merge ? "purchaseList.error.merge" : "purchaseList.error.save",
		)
		if (saved && landed) onleave({ to: "list", id: landed })
	}

	/** The merge sheet's heading: the day that already has lists of this kind. */
	const askHeading = $derived.by(() => {
		void lang
		return asking ? t("purchaseList.merge.heading", { date: displayDate(asking.list.date, getLocale()) }) : ""
	})

	/** A same-day list in the merge sheet: how many cards it holds. */
	const otherCards = (other: PurchaseList) => {
		void lang
		const count = new Set(other.lines.map((line) => line.cardId)).size
		return count === 1 ? t("counts.cards.one") : t("counts.cards.many", { count })
	}

	const askText = $derived.by(() => {
		void lang
		if (!asking) return ""
		const kind = asking.send ? "sent" : "draft"
		const params = { count: asking.count, date: displayDate(asking.list.date, getLocale()) }
		return t(asking.count === 1 ? `purchaseList.merge.${kind}.one` : `purchaseList.merge.${kind}.many`, params)
	})

	/**
	 * Deletes the stored draft, once the ⋯ menu has asked again (DD-74): it holds nothing that was
	 * bought. A draft sent or saved since is refused, like a save.
	 */
	const deleteDraft = async () => {
		const id = editingId
		const store = repo
		if (!id || !store) return
		let deleted = false
		await page.guard(async () => {
			await deleteDraftList(store, id)
			deleted = true
		}, "purchaseList.error.delete")
		if (deleted) onleave({ to: "lists" })
	}

	/** _Duplicate_: the stored draft (not what is typed since), copied to a new draft dated today. */
	const duplicate = async () => {
		const id = editingId
		const store = repo
		if (!id || !store) return
		let copy: string | undefined
		await page.guard(async () => {
			copy = await duplicateStoredList(store, id, { newId, today: now })
		}, "purchaseList.error.duplicate")
		if (copy) onleave({ to: "edit", id: copy })
	}

	/**
	 * _Merge_ (DD-220): the stored draft takes in the other drafts of its day, as the list panel's
	 * does, then this builder opens again on it. What was typed since it was stored is not part of it.
	 */
	const mergeStored = async () => {
		const id = editingId
		const store = repo
		if (!id || !store) return
		let merged = false
		await page.guard(async () => {
			await mergeSameDayLists(store, id)
			merged = true
		}, "purchaseList.error.merge")
		if (merged) onleave({ to: "edit", id })
	}

	/** How many other drafts share the stored draft's day. */
	const others = $derived.by(() => {
		const stored = data?.lists.find((l) => l.id === editingId)
		return stored && data ? mergeCandidates(stored, data.lists).length : 0
	})

	/** A draft's ⋯ menu in the head. */
	const menuItems = $derived.by((): MoreItem[] => {
		void lang
		const merge: MoreItem[] =
			others > 0
				? [
						{
							action: "merge",
							label: others === 1 ? t("row.merge.one") : t("row.merge.many", { count: others }),
							icon: "merge",
							onselect: () => void mergeStored(),
						},
					]
				: []
		return [
			{ action: "duplicate", label: t("row.duplicate"), icon: "copy", onselect: () => void duplicate() },
			...merge,
			{
				action: "delete-draft",
				label: t("purchaseList.deleteDraft"),
				icon: "trash",
				variant: "danger",
				ask: t("row.deleteDraftAsk"),
				onselect: () => void deleteDraft(),
			},
		]
	})

	const statusText = $derived.by(() => {
		void lang
		if (!status) return ""
		switch (status.kind) {
			case "copied":
				return t("purchaseList.copied")
			case "copy-failed":
				return t("backup.error.copy")
			case "image-saved":
				return t("purchaseList.imageSaved")
			case "image-shared":
				return t("purchaseList.imageShared")
			case "image-failed":
				return messageOf(status.failure, "purchaseList.error.image")
		}
		return ""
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
				syncAddress()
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

{#snippet mergeAsk()}
	{#if asking}
		<ModalPanel heading={askHeading} onclose={() => (asking = null)}>
			<div class="merge-ask" data-merge-ask bind:this={askRoot}>
				<p>{askText}</p>
				<ul class="row-panel merge-lists">
					{#each asking.others as other (other.id)}
						<li row>
							<span>{otherCards(other)}</span>
							<b>{formatAmount(other.lines.reduce((sum, line) => sum + line.amount, 0))}</b>
						</li>
					{/each}
				</ul>
				<button type="button" data-action="merge" onclick={() => asking && save(asking.list, asking.send, true)}>
					{tr("purchaseList.merge")}
				</button>
				<button
					type="button"
					data-variant="quiet"
					data-action="keep-separate"
					onclick={() => asking && save(asking.list, asking.send, false)}>
					{tr("purchaseList.keepSeparate")}
				</button>
			</div>
		</ModalPanel>
	{/if}
{/snippet}

{#snippet sendBlock(ready: boolean)}
	<div class="list-send">
		<h2>{tr("purchaseList.sendTitle")}</h2>
		{#if share.copy || share.saveImage}
			<div class="list-share">
				{#if share.copy}
					<button type="button" data-variant="quiet" data-action="copy" disabled={!ready} onclick={copy}>
						<SvgIcon name="copy" />{tr("backup.copy")}
					</button>
				{/if}
				{#if share.saveImage}
					<button type="button" data-variant="quiet" data-action="save-image" disabled={!ready} onclick={saveImage}>
						<SvgIcon name="image" />{tr("purchaseList.saveImage")}
					</button>
				{/if}
			</div>
		{/if}
		<p
			class="status"
			role="status"
			data-failed={status?.kind === "copy-failed" || status?.kind === "image-failed" ? "" : undefined}>
			{statusText}
		</p>
		<p class="note">{tr("purchaseList.sendHint")}</p>
	</div>
{/snippet}

{#snippet menu()}
	<MoreMenu items={menuItems} />
{/snippet}

<SidePanel
	title={tr(editingId || mode === "draft" ? "purchaseList.draft" : "purchaseList.new")}
	detail={data && amounts && view === "amounts"
		? subtitle(entryCount(amounts.cards.map((card) => card.id)), date)
		: undefined}
	actions={editingId ? menu : undefined}
	{onback}
	{onclose}
	{ontouch}
	form={mode === "draft"}
	size="lg"
	bind:width
	bind:expanded>
	{#if view === "elsewhere"}
		<ListElsewhere list={elsewhere} {error} onretry={onRetry} />
	{:else if data && amounts && view === "amounts"}
		<ErrorBanner message={error} retryLabel={tr("common.reload")} onretry={onRetry} />
		{#if droppedNote}
			<p class="note" data-dropped>{droppedNote}</p>
		{/if}
		<ListAmounts
			cards={amounts.cards}
			allCards={data.cards}
			groups={data.groups}
			owners={data.owners}
			planned={plannedOf(data.payments)}
			ready={amounts.rows}
			rooms={amounts.rooms}
			{sheet}
			onsheet={onSheet}
			ledgers={data.ledgers}
			today={now}
			{date}
			{entries}
			{notes}
			{shopIds}
			onentrychange={onEntryChange}
			onsend={onSend}
			ondraft={onDraft}
			onremove={onRemove}
			onadd={onAdd}
			share={sendBlock}
			side={mergeAsk} />
	{:else}
		<ErrorBanner message={error} retryLabel={tr("common.reload")} onretry={onRetry} />
	{/if}
</SidePanel>

<style>
	/* Copy text and Save image, what they did, and the hint, above the total and Mark as sent. */
	.list-send {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	/* The share block's name: the step it is, small, as a section's label. */
	.list-send h2 {
		margin: 0;
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	/* The question before a save that could merge: its words, the lists it would merge, then
	   Merge and Keep separate, each the sheet's width. */
	.merge-ask {
		display: grid;
		gap: var(--cc-space-3);
	}

	.merge-ask p {
		margin: 0;
		color: var(--cc-text-muted);
	}

	.merge-lists {
		margin: 0;
		list-style: none;
	}

	.merge-lists li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--cc-space-3);
		padding-block: var(--cc-space-2);
		font-size: var(--cc-text-sm);
	}

	.merge-lists b {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.merge-ask button {
		justify-content: center;
		padding-block: var(--cc-space-3);
	}

	/* Copy text and Save image share one row, each half its width. */
	.list-send .list-share {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: var(--cc-space-2);
	}

	.list-send .list-share button {
		justify-content: center;
	}
</style>
