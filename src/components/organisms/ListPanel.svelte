<script lang="ts">
	import type { Card, Purchase, PurchaseList } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { ListLeave } from "#lib/ui/list-address"
	import type { ShareApi } from "#lib/ui/list-share"
	import type { MoneyData } from "#lib/ui/money-data"
	import type { MoreItem } from "#lib/ui/more-menu"
	import type { RecordPanel } from "#lib/ui/record-panel.svelte"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, untrack } from "svelte"

	import CardIdLabel from "#components/atoms/CardIdLabel.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ActionRow from "#components/molecules/ActionRow.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import MoreMenu from "#components/molecules/MoreMenu.svelte"
	import SidePanel from "#components/molecules/SidePanel.svelte"
	import TwoStepButtons from "#components/molecules/TwoStepButtons.svelte"
	import ListBuilder from "#components/organisms/ListBuilder.svelte"
	import ListReplyForm from "#components/organisms/ListReplyForm.svelte"
	import { shopName } from "#lib/domain/annual-fee"
	import { displayDate, headerDate, today } from "#lib/domain/date"
	import { formatAmount } from "#lib/domain/money"
	import { bought, listCount, listTotal, mergeCandidates } from "#lib/domain/purchase-list"
	import { creditShift, listPurchasesOf } from "#lib/domain/saved-list"
	import { messageOf } from "#lib/i18n/error"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { cardName, groupColor, groupPattern } from "#lib/ui/card-label"
	import { NEW_LIST } from "#lib/ui/list-address"
	import { browserShare, imageName, shareTable, shareText } from "#lib/ui/list-share"
	import { loadMoneyData } from "#lib/ui/money-data"
	import { OpenRows } from "#lib/ui/open-row.svelte"
	import { createPageState } from "#lib/ui/page-state"
	import {
		cancelWaitingList,
		confirmWaitingList,
		deleteDraftList,
		duplicateStoredList,
		mergeSameDayLists,
		moveListToDraft,
		sendDraftList,
	} from "#lib/ui/row-actions"
	import { deletePurchaseRecord, deleteSavedList } from "#lib/ui/saved-list-actions"
	import { openRepository } from "#lib/ui/startup"
	import { TwoStep } from "#lib/ui/two-step.svelte"

	/**
	 * The list panel (PRD RD-23, RD-26): a purchase list in the detail panel, over whichever page
	 * holds `panel` (`?list=<id>`). The head is the list's date over its status and how many cards
	 * it has. The body is its lines as a row list (the card, its note, and what it is for, or for a
	 * saved list what was bought, or _Moved_ when its unmade lines went to the next day's draft,
	 * else _Not made_), each opening its card's panel a step deeper (`panel.deeper`), so Back
	 * returns here; then the total; a saved list's summary (DD-212). Under them the next step: a
	 * draft's _Edit_ opens the builder (`ListBuilder`) and a waiting list's _Record reply_ the reply
	 * (`ListReplyForm`), each a form in this panel (`panel.openForm`, DD-246) whose ‹ returns here;
	 * a waiting list's two-step _Confirm_ saves it as is (DD-108). `?list=new` is a new list's
	 * builder, its cards the address's `cards`. The rest is in the head's ⋯ menu (DD-220):
	 * _Duplicate_ (any list: a new draft dated today, opened on its edit form); _Merge_ when other
	 * lists of its status share its day (DD-187); a waiting list's _Move back to draft_ (opened on
	 * its edit form); a draft's _Delete draft_ and a waiting
	 * list's _Cancel list_, each asking once more, then closing the panel. A saved list reads
	 * through its purchases (DD-225): a line shows its purchase's amount, note and day, or _Deleted
	 * · was ฿X_ when the purchase is gone. It is locked (DD-224) unless Developer mode is on; then
	 * each line opens in place (`ActionRow`) to _Open card_, _Edit purchase_ and a two-step _Delete_,
	 * and ⋯ adds _Delete list_, each ask naming paid money that turns to credit (DD-226). Every write calls
	 * `onchange`, so the page behind reads its lists again. A list the store does not hold opens
	 * nothing (`panel.drop`). It reads the store itself, so any page can hold it.
	 */
	interface Props {
		/** The page's panel: which record is open, and the way through history. */
		panel: RecordPanel
		/** Opens the store; tests pass one over an in-memory repository. */
		open?: () => Promise<Opened>
		/** Today's date, read once, and when a waiting list is confirmed. */
		clock?: () => Date
		/** A write landed: the page behind reads its records again. */
		onchange?: () => void
		/** Copy text and Save image on a draft; tests pass a recording one. */
		share?: ShareApi
		/** The id a duplicate is stored under. */
		newId?: () => string
	}

	const {
		panel,
		open = () => openRepository(),
		clock = () => new Date(),
		onchange = () => {},
		newId = () => crypto.randomUUID(),
		share = browserShare(),
	}: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const now = untrack(() => today(clock()))
	let repo = $state.raw<Repository | null>(null)
	const view = $derived(panel.view?.kind === "list" ? panel.view : null)
	const wanted = $derived(view?.id ?? null)
	/** The id the data below was read for; undefined once the panel turned to another kind. */
	let readFor = $state<string | null | undefined>(undefined)
	let data = $state.raw<MoneyData | null>(null)
	let busy = $state(false)
	let startupFailure = $state<(() => string) | null>(null)
	let painted = $state(0)
	let root = $state<HTMLElement | undefined>()
	/** The panel's width and full width, kept as it swaps between the list and its forms. */
	let width = $state<number | null>(null)
	let expanded = $state(false)
	/** A new list's builder (`?list=new`), which names no stored list. */
	const building = $derived(view?.id === NEW_LIST)
	/** The form open over a stored list: its builder or its reply. */
	const formName = $derived(view && !building ? (view.form?.name ?? null) : null)

	/** The two-step _Confirm_ and a line's _Delete_ swaps, shared with the ledger's Upcoming. */
	const steps = new TwoStep(() => root)
	/** In Developer mode, the one saved line open in place; its _Delete_ swap ends when it closes. */
	const rows = new OpenRows(
		"cc-list-panel",
		() => root,
		() => steps.reset(),
	)

	const page = createPageState({
		fetch: async () => {
			const store = repo
			if (!store) return
			const id = untrack(() => wanted)
			data = await loadMoneyData(store, now)
			readFor = id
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

	// Read the store again whenever the panel turns to another list, and when it comes back from
	// a card a step deeper, whose writes may have changed what the list holds room against.
	$effect(() => {
		const id = wanted
		const store = repo
		if (!view) {
			untrack(() => {
				readFor = undefined
			})
			return
		}
		if (!store) return
		untrack(() => {
			if (id === readFor && data) return
			steps.reset()
			sendAsk = null
			shareStatus = null
			page.clear()
			void page.load()
		})
	})

	const list = $derived(wanted !== null && data ? (data.lists.find((l) => l.id === wanted) ?? null) : null)

	// A list the store does not hold opens nothing, and leaves the address.
	$effect(() => {
		if (view && !building && wanted !== null && readFor === wanted && data && !list && !startupFailure)
			untrack(() => panel.drop())
	})

	/** Runs a write; on success the page reads again and `then` runs, else the reason shows. */
	const write = async (action: (store: Repository) => Promise<void>, key: MessageKey, then = () => {}) => {
		const store = repo
		if (busy || !store) return
		busy = true
		let done = false
		await page.guard(async () => {
			await action(store)
			done = true
		}, key)
		busy = false
		if (!done) return
		onchange()
		then()
		if (panel.view?.kind === "list") await page.load()
	}

	const remove = (target: PurchaseList) =>
		write(
			(store) => deleteDraftList(store, target.id),
			"purchaseList.error.delete",
			() => panel.close({ ask: false }),
		)

	const merge = (target: PurchaseList) =>
		write((store) => mergeSameDayLists(store, target.id, data?.developerMode === true), "purchaseList.error.merge")

	const cancel = (target: PurchaseList) =>
		write(
			(store) => cancelWaitingList(store, target.id),
			"reply.error.cancel",
			() => panel.close({ ask: false }),
		)

	const duplicate = (target: PurchaseList) => {
		let copy = ""
		return write(
			async (store) => {
				copy = await duplicateStoredList(store, target.id, { newId, today: now })
			},
			"purchaseList.error.duplicate",
			() => leave({ to: "edit", id: copy }),
		)
	}

	/**
	 * Where a form (or the ⋯ menu) goes after a write: away (the panel closed), a list straight on
	 * its edit form, or a list's summary (a new list's address written over the builder's, its
	 * `cards` gone; a stored list's form stepped back over). The page behind reads again.
	 */
	function leave(to: ListLeave) {
		panel.dirty = false
		if (to.to === "lists") {
			panel.close({ ask: false })
		} else if (to.to === "edit") {
			panel.show({ kind: "list", id: to.id }, { name: "edit" })
		} else if (building) {
			panel.setKey("cards", [])
			panel.created({ kind: "list", id: to.id })
		} else if (view?.form && to.id === wanted) {
			panel.back()
		} else {
			panel.show({ kind: "list", id: to.id })
		}
	}

	/** A form's write landed: the page behind reads again, and so does this panel. */
	const leaveForm = (to: ListLeave) => {
		onchange()
		leave(to)
		if (panel.view?.kind === "list") void page.load()
	}

	/** Paid money a delete turns to credit, one sentence per card (DD-226). */
	const creditNote = (going: Purchase[]): string => {
		const money = data
		if (!money || going.length === 0) return ""
		return creditShift(money.cards, money.purchases, money.payments, money.dates, going, now)
			.map((shift) =>
				t("card.purchase.creditAsk", {
					amount: formatAmount(shift.amount),
					card: cardName(
						shift.cardId,
						money.cards.find((c) => c.id === shift.cardId),
					),
				}),
			)
			.join(" ")
	}

	/** Developer mode's _Delete list_: its purchases, then the list (DD-226). */
	const removeSaved = (target: PurchaseList) => {
		const developerMode = data?.developerMode === true
		return write(
			(store) => deleteSavedList(store, target.id, developerMode),
			"purchaseList.error.deleteSaved",
			() => panel.close({ ask: false }),
		)
	}

	/** Developer mode's _Delete_ on a saved line: records what it cost on the line, then deletes it. */
	const removePurchase = (purchase: Purchase) => {
		const developerMode = data?.developerMode === true
		return write(
			(store) => deletePurchaseRecord(store, purchase, developerMode),
			"card.error.deletePurchase",
			() => steps.reset(),
		)
	}

	const toDraft = (target: PurchaseList) =>
		write(
			(store) => moveListToDraft(store, target.id),
			"purchaseList.error.toDraft",
			() => leave({ to: "edit", id: target.id }),
		)

	/** The head's ⋯ menu: what the list's status allows besides its next step. */
	const menuItems = $derived.by((): MoreItem[] => {
		void lang
		const current = list
		if (!current) return []
		const items: MoreItem[] = [
			{ action: "duplicate", label: t("row.duplicate"), icon: "copy", onselect: () => void duplicate(current) },
		]
		if (others > 0)
			items.push({
				action: "merge",
				label: others === 1 ? t("row.merge.one") : t("row.merge.many", { count: others }),
				icon: "merge",
				// Saved lists can't be pulled apart again, so their merge asks once more (DD-227).
				...(current.status === "saved"
					? {
							ask:
								others === 1
									? t("purchaseList.mergeSavedAsk.one")
									: t("purchaseList.mergeSavedAsk.many", { count: others }),
						}
					: {}),
				onselect: () => void merge(current),
			})
		if (current.status === "draft")
			items.push({
				action: "delete-draft",
				label: t("purchaseList.deleteDraft"),
				icon: "trash",
				variant: "danger",
				ask: t("row.deleteDraftAsk"),
				onselect: () => void remove(current),
			})
		if (current.status === "sent")
			items.push(
				{ action: "to-draft", label: t("row.toDraft"), icon: "undo", onselect: () => void toDraft(current) },
				{
					action: "cancel-list",
					label: t("reply.cancel"),
					icon: "cancel",
					variant: "danger",
					ask: t("row.cancelListAsk"),
					onselect: () => void cancel(current),
				},
			)
		if (current.status === "saved" && data?.developerMode) {
			const going = listPurchasesOf(current, data.purchases)
			const total = formatAmount(going.reduce((sum, p) => sum + p.amount, 0))
			const ask =
				going.length === 0
					? t("purchaseList.deleteSavedAsk.none")
					: going.length === 1
						? t("purchaseList.deleteSavedAsk.one", { total })
						: t("purchaseList.deleteSavedAsk.many", { count: going.length, total })
			items.push({
				action: "delete-list",
				label: t("purchaseList.deleteSaved"),
				icon: "trash",
				variant: "danger",
				ask: [ask, creditNote(going)].filter(Boolean).join(" "),
				onselect: () => void removeSaved(current),
			})
		}
		return items
	})

	const confirm = (target: PurchaseList) =>
		write(
			(store) => confirmWaitingList(store, target.id, clock()),
			"tx.error.confirmList",
			() => steps.reset(),
		)

	/**
	 * A draft's _Mark as sent_, asking once more (DD-228): `send` asks to confirm; `merge` asks
	 * whether to add its orders to the list already waiting on its day, or keep it separate.
	 */
	let sendAsk = $state<"send" | "merge" | null>(null)

	/** Whether the draft has an amount to send; its orders with none are dropped on sending. */
	const canSend = $derived(list?.status === "draft" && list.lines.some((line) => line.amount > 0))

	/** The lists already waiting for the spender on the draft's day. */
	const waitingSameDay = $derived(
		list && data ? data.lists.filter((l) => l.status === "sent" && l.date === list.date).length : 0,
	)

	const startSend = (target: PurchaseList) =>
		steps.swap(
			() => {
				sendAsk = waitingSameDay > 0 ? "merge" : "send"
			},
			waitingSameDay > 0 ? "merge-send" : "confirm-send",
			target.id,
		)

	const cancelSend = (target: PurchaseList) =>
		steps.swap(
			() => {
				sendAsk = null
			},
			"send-list",
			target.id,
		)

	/** Sends the draft; after a merge the panel shows the waiting list that took its orders. */
	const send = (target: PurchaseList, merge: boolean) => {
		let landed = target.id
		return write(
			async (store) => {
				landed = await sendDraftList(store, target.id, { now: clock().toISOString(), merge })
			},
			"purchaseList.error.send",
			() => {
				sendAsk = null
				if (landed !== target.id) panel.show({ kind: "list", id: landed })
			},
		)
	}

	/** How the last Copy text or Save image went, kept raw so it re-translates on a switch. */
	type ShareStatus =
		| { kind: "copied" }
		| { kind: "copy-failed" }
		| { kind: "image-saved" }
		| { kind: "image-shared" }
		| { kind: "image-failed"; failure: unknown }
	let shareStatus = $state.raw<ShareStatus | null>(null)

	/** What Copy text and Save image share: the draft as _Mark as sent_ would send it. */
	const shareWords = (target: PurchaseList) =>
		data ? shareTable({ date: target.date, lines: target.lines.filter((line) => line.amount > 0) }, data.cards) : null

	const copyText = async (target: PurchaseList) => {
		const words = shareWords(target)
		if (!share.copy || !words) return
		try {
			await share.copy(shareText(words))
			shareStatus = { kind: "copied" }
		} catch {
			shareStatus = { kind: "copy-failed" }
		}
	}

	const saveImage = async (target: PurchaseList) => {
		const words = shareWords(target)
		if (!share.saveImage || !words) return
		try {
			const outcome = await share.saveImage(words, imageName(target.date))
			// Closing the share sheet is the reader changing their mind, not a failure.
			shareStatus = outcome === "cancelled" ? null : { kind: outcome === "shared" ? "image-shared" : "image-saved" }
		} catch (failure) {
			shareStatus = { kind: "image-failed", failure }
		}
	}

	const shareSaid = $derived.by(() => {
		void lang
		switch (shareStatus?.kind) {
			case undefined:
				return ""
			case "copied":
				return t("purchaseList.copied")
			case "copy-failed":
				return t("backup.error.copy")
			case "image-saved":
				return t("purchaseList.imageSaved")
			case "image-shared":
				return t("purchaseList.imageShared")
			case "image-failed":
				return messageOf(shareStatus.failure, "purchaseList.error.image")
		}
	})

	const sendText = $derived.by(() => {
		void lang
		if (!list || !sendAsk) return ""
		if (sendAsk === "send") return t("purchaseList.sendAsk")
		const params = { count: waitingSameDay, date: displayDate(list.date, getLocale()) }
		return t(waitingSameDay === 1 ? "purchaseList.merge.sent.one" : "purchaseList.merge.sent.many", params)
	})

	/** The question a step asks while it waits for its second press: Mark as sent's, or All bought's. */
	const ask = $derived.by(() => {
		void lang
		if (!list) return ""
		if (list.status === "draft") return sendText
		if (list.status !== "sent" || steps.list !== list.id) return ""
		const count = list.lines.length
		return count === 1 ? t("row.confirmAsk.one") : t("row.confirmAsk.many", { count })
	})

	const ready = $derived(view !== null && data !== null && readFor === wanted && list !== null)

	/** The head: the list's date over its status and how many cards are on it. */
	const head = $derived.by((): { title: string; detail: string } => {
		void lang
		if (!list) return { title: "", detail: "" }
		const { cards } = listCount(list.lines)
		const count = t(cards === 1 ? "cards.page.count.one" : "cards.page.count.many", { count: cards })
		return {
			title: t("listPanel.title", { date: headerDate(list.date, getLocale(), true) }),
			detail: `${t(`tx.lists.status.${list.status}`)} · ${count}`,
		}
	})

	/** "at <shop>" for a line at one of its card's shops (DD-238), in the reader's language. */
	const shopOf = (card: Card | undefined, id: string | undefined) => {
		const name = shopName(card, id)
		return name ? t("merchant.at", { name }) : undefined
	}

	/** The lines, in the reader's language: each card, its shop and note, and its figure or _Not made_. */
	const lines = $derived.by(() => {
		void lang
		if (!list || !data) return []
		const money = data
		const byId = new Map(money.cards.map((card) => [card.id, card]))
		const saved = list.status === "saved"
		const listId = list.id
		return list.lines.map((line, index) => {
			const card = byId.get(line.cardId)
			const real = line.actual ?? line.amount
			const purchase =
				saved && bought(line) && line.purchaseId
					? money.purchases.find((p) => p.id === line.purchaseId && p.listId === listId)
					: undefined
			return {
				key: `${line.cardId}:${index}`,
				rowId: `line:${listId}:${index}`,
				purchase,
				gone: line.gone === true,
				was: line.gone ? t("reply.was", { amount: formatAmount(real) }) : undefined,
				boughtOn: line.on ? t("reply.boughtOn", { date: headerDate(line.on, getLocale(), false) }) : undefined,
				cardId: line.cardId,
				last4: card?.last4,
				color: groupColor(card, money.groups) ?? undefined,
				pattern: groupPattern(card, money.groups),
				card,
				shop: shopOf(card, line.shopId),
				note: line.note,
				planned:
					saved && bought(line) && real !== line.amount
						? t("reply.was", { amount: formatAmount(line.amount) })
						: undefined,
				amount: saved
					? bought(line)
						? formatAmount(real)
						: undefined
					: line.amount > 0
						? formatAmount(line.amount)
						: undefined,
				missing: line.gone
					? t("reply.deletedWas", { amount: formatAmount(real) })
					: saved
						? t(list.movedTo ? "reply.moved" : "reply.notMade")
						: t("purchaseList.row.noAmount"),
			}
		})
	})

	/** A saved list's summary: how many purchases it saved, and their total. */
	const saved = $derived.by(() => {
		void lang
		if (list?.status !== "saved") return null
		const made = list.lines.filter(bought).length
		const total = formatAmount(listTotal(list))
		return made === 1 ? t("saved.summary.one", { total }) : t("saved.summary.many", { count: made, total })
	})

	/** A saved list's lines open in place, with their purchase's buttons, only in Developer mode (DD-224). */
	const developer = $derived(list?.status === "saved" && data?.developerMode === true)

	// Before the repaint: forget an open line that is gone, and hand on its focus.
	$effect.pre(() => {
		const ids = developer ? lines.map((line) => line.rowId) : []
		untrack(() => rows.prune(ids))
	})

	/** What deleting a line's purchase does besides: the paid money it turns to credit. */
	const lineSay = (purchase: Purchase | undefined): string => {
		void lang
		if (!purchase || steps.plan !== `buy:${purchase.cardId}:${purchase.id}`) return ""
		return creditNote([purchase])
	}

	/** Lists that can merge into this one; a saved list merges only in Developer mode (DD-227). */
	const others = $derived(
		list && data && (list.status !== "saved" || data.developerMode) ? mergeCandidates(list, data.lists).length : 0,
	)

	const onRetry = () => {
		if (startupFailure) location.reload()
		else void page.load()
	}

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		void (async () => {
			const opened = await open()
			if (!opened.ok) {
				startupFailure = opened.message
				return
			}
			repo = opened.repo
		})()
		return unsubscribe
	})
</script>

{#snippet menu()}
	<MoreMenu items={menuItems} {busy} />
{/snippet}

{#if view && building}
	<ListBuilder
		mode="new"
		cards={panel.values("cards")}
		{open}
		{clock}
		{share}
		{newId}
		address={panel.address}
		layer={() => panel.layer()}
		oncards={(ids) => panel.setKey("cards", ids)}
		onleave={leaveForm}
		onclose={() => panel.close()}
		ontouch={() => panel.touch()}
		bind:width
		bind:expanded />
{:else if view && wanted !== null && formName === "edit"}
	{#key wanted}
		<ListBuilder
			mode="draft"
			listId={wanted}
			{open}
			{clock}
			{share}
			{newId}
			address={panel.address}
			layer={() => panel.layer()}
			onleave={leaveForm}
			onback={() => panel.back()}
			onclose={() => panel.close()}
			ontouch={() => panel.touch()}
			bind:width
			bind:expanded />
	{/key}
{:else if view && wanted !== null && formName === "reply"}
	{#key wanted}
		<ListReplyForm
			listId={wanted}
			{open}
			{clock}
			{newId}
			address={panel.address}
			layer={() => panel.layer()}
			onleave={leaveForm}
			onback={() => panel.back()}
			onclose={() => panel.close()}
			ontouch={() => panel.touch()}
			bind:width
			bind:expanded />
	{/key}
{:else if view && (ready || startupFailure)}
	<SidePanel
		title={head.title}
		detail={head.detail}
		onclose={() => panel.close()}
		actions={list ? menu : undefined}
		size="lg"
		bind:width
		bind:expanded>
		<ErrorBanner message={error} retryLabel={tr("common.reload")} onretry={onRetry} />
		{#if list}
			{@const current = list}
			<div class="list-detail" bind:this={root}>
				{#if saved}
					<p class="note" data-tone="ok" data-place="start">{saved}</p>
				{/if}
				<section class="list-lines">
					<h3>{tr("listPanel.lines")}</h3>
					<div class="row-panel">
						{#each lines as line (line.key)}
							{#snippet chip()}
								{#if line.last4 === undefined}
									<span class="mini" aria-hidden="true"></span>
								{:else}
									<span class="mini" data-g={line.color} data-p={line.pattern}>{line.last4}</span>
								{/if}
							{/snippet}
							{#if developer}
								{@const purchase = line.purchase}
								<ActionRow
									kind="purchase"
									id={line.rowId}
									detailsId={rows.detailsId(line.rowId)}
									expanded={rows.isOpen(line.rowId)}
									ontoggle={() => rows.toggle(line.rowId)}
									lead={chip}
									amount={line.amount
										? { text: line.amount, tone: "plain" }
										: { text: line.gone ? tr("reply.deleted") : line.missing, tone: "muted" }}
									say={lineSay(purchase)}>
									{#snippet title()}
										<CardIdLabel id={line.cardId} card={line.card} groups={data?.groups} owners={data?.owners} />
									{/snippet}
									{#snippet subtitle()}
										{#each [line.was, line.planned, line.boughtOn, line.shop, line.note].filter(Boolean) as part, i (i)}
											<span>{part}</span>
										{/each}
									{/snippet}
									{#snippet actions()}
										<!-- While Delete asks, only its Delete and Cancel show. -->
										{@const deleting = !!purchase && steps.plan === `buy:${purchase.cardId}:${purchase.id}`}
										{#if !deleting}
											<button
												type="button"
												data-variant="quiet"
												data-action="open-card"
												onclick={() => panel.deeper({ kind: "card", id: line.cardId })}>
												{tr("row.openCard")}
											</button>
										{/if}
										{#if purchase}
											{#if !deleting}
												<button
													type="button"
													data-variant="quiet"
													data-action="edit-purchase"
													onclick={() =>
														panel.deeper(
															{ kind: "card", id: purchase.cardId },
															{ name: "purchase", arg: purchase.id },
														)}>
													{tr("common.edit")}
												</button>
											{/if}
											<TwoStepButtons
												{steps}
												kind="buy"
												{purchase}
												card={line.card}
												onremove={() => void removePurchase(purchase)} />
										{/if}
									{/snippet}
								</ActionRow>
							{:else}
								<button
									type="button"
									class="set-row"
									data-card={line.cardId}
									onclick={() => panel.deeper({ kind: "card", id: line.cardId })}>
									{@render chip()}
									<span class="set-row__text">
										<CardIdLabel id={line.cardId} card={line.card} groups={data?.groups} owners={data?.owners} />
										{#if line.planned}
											<small class="set-row__sub">{line.planned}</small>
										{/if}
										{#if line.boughtOn}
											<small class="set-row__sub">{line.boughtOn}</small>
										{/if}
										{#if line.shop}
											<small class="set-row__sub" data-field="merchant">{line.shop}</small>
										{/if}
										{#if line.note}
											<small class="set-row__sub">{line.note}</small>
										{/if}
									</span>
									{#if line.amount}
										<b class="list-amount" data-numeric>{line.amount}</b>
									{:else}
										<span class="list-missing">{line.missing}</span>
									{/if}
								</button>
							{/if}
						{/each}
						<div class="set-row list-total">
							<b>{tr("listPanel.total")}</b>
							<b class="list-amount" data-numeric>{formatAmount(listTotal(current))}</b>
						</div>
					</div>
				</section>
				{#if current.status !== "saved"}
					<div class="list-next">
						{#if current.status === "draft" && (share.copy || share.saveImage)}
							<div class="list-share-block">
								<div class="list-share">
									{#if share.copy}
										<button
											type="button"
											data-variant="quiet"
											data-action="copy"
											disabled={!canSend}
											onclick={() => void copyText(current)}>
											<SvgIcon name="copy" />{tr("backup.copy")}
										</button>
									{/if}
									{#if share.saveImage}
										<button
											type="button"
											data-variant="quiet"
											data-action="save-image"
											disabled={!canSend}
											onclick={() => void saveImage(current)}>
											<SvgIcon name="image" />{tr("purchaseList.saveImage")}
										</button>
									{/if}
								</div>
								<p
									class="list-share-status"
									role="status"
									data-failed={shareStatus?.kind === "copy-failed" || shareStatus?.kind === "image-failed"
										? ""
										: undefined}>
									{shareSaid}
								</p>
							</div>
						{/if}
						<div class="list-actions">
							{#if current.status === "draft"}
								{#if sendAsk}
									<div class="send-ask">
										{#if sendAsk === "merge"}
											<button
												type="button"
												data-action="merge-send"
												data-for={current.id}
												disabled={busy}
												onclick={() => void send(current, true)}>
												{tr("purchaseList.merge")}
											</button>
											<button
												type="button"
												data-variant="quiet"
												data-action="keep-separate"
												disabled={busy}
												onclick={() => void send(current, false)}>
												{tr("purchaseList.keepSeparate")}
											</button>
										{:else}
											<button
												type="button"
												data-action="confirm-send"
												data-for={current.id}
												disabled={busy}
												onclick={() => void send(current, false)}>
												{tr("purchaseList.markSent")}
											</button>
										{/if}
										<button
											type="button"
											data-variant="quiet"
											data-action="cancel-send"
											onclick={() => cancelSend(current)}>
											{tr("common.cancel")}
										</button>
									</div>
								{:else}
									<!-- Editing leads; Mark as sent moves the list on, so it is the quiet one. -->
									<button type="button" data-action="edit" onclick={() => panel.openForm({ name: "edit" })}>
										{tr("purchaseList.editList")}
									</button>
									<button
										type="button"
										data-variant="quiet"
										data-action="send-list"
										data-for={current.id}
										disabled={!canSend || busy}
										onclick={() => startSend(current)}>
										{tr("purchaseList.markSent")}
									</button>
								{/if}
							{:else}
								<!-- Record reply leads; All bought saves at once and can't be undone, so it is quiet.
								     While All bought asks, only its Save and Cancel show. -->
								{#if steps.list !== current.id}
									<button type="button" data-action="record-reply" onclick={() => panel.openForm({ name: "reply" })}>
										{tr("row.recordReply")}
									</button>
								{/if}
								<TwoStepButtons {steps} kind="list" list={current} onconfirm={() => void confirm(current)} />
							{/if}
						</div>
						<!-- While a step asks, its question is a warning banner under its buttons. -->
						{#if ask}
							<p class="ask-banner" role="alert"><SvgIcon name="alert" /><span>{ask}</span></p>
						{/if}
						{#if current.status === "draft" && !canSend}
							<p class="send-hint">{tr("purchaseList.sendNeedsAmount")}</p>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</SidePanel>
{/if}

<style>
	.list-detail {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
		min-inline-size: 0;
	}

	.list-lines {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}

	.list-lines h3 {
		margin: 0;
		font-size: var(--cc-text-md);
		font-weight: 700;
	}

	/* Two classes, to outrank app.css's `.page .set-row`, which spreads the row's parts apart. */
	.list-lines .set-row {
		justify-content: flex-start;
	}

	.list-lines .set-row__text {
		flex: 1;
	}

	.list-amount {
		font-weight: 650;
		white-space: nowrap;
	}

	.list-missing {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
		white-space: nowrap;
	}

	.list-lines .list-total {
		justify-content: space-between;
	}

	/* The actions, in a row that wraps. */
	.list-actions {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: var(--cc-space-2);
	}

	/* _Mark as sent_'s second step: its question over its buttons, in place of the actions. */
	.send-ask {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--cc-space-2);
	}

	/* A draft's Copy text and Save image, under its next step. */
	/* The next step: a draft's share row, ruled off, over its buttons, closer than the sections. */
	.list-next {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	.list-share-block {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		padding-block-end: var(--cc-space-3);
		border-block-end: var(--cc-border-width) solid var(--cc-border);
	}

	/* Copy text and Save image across the full width, each half of it. */
	.list-share {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: var(--cc-space-2);
	}

	.list-share button {
		justify-content: center;
	}

	.list-share-status {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-success);
	}

	.list-share-status[data-failed] {
		color: var(--cc-danger);
	}

	/* Empty, the live region stays in the tree (so its first message is announced) but takes no room. */
	.list-share-status:empty {
		display: block;
		block-size: 0;
		overflow: hidden;
	}

	/* What All bought asks, under its Save and Cancel, as the draft's question is. */
	/* A step's question (Mark as sent, All bought): a warning banner, the alert icon at its start. */
	.ask-banner {
		display: flex;
		flex-direction: row;
		align-items: flex-start;
		gap: var(--cc-space-2);
		margin: 0;
		padding: var(--cc-space-3);
		font-size: var(--cc-text-sm);
		font-weight: 600;
		line-height: var(--cc-leading);
		color: var(--cc-text);
		background: var(--cc-warning-surface);
		border: var(--cc-border-width) solid var(--cc-warning);
		border-radius: var(--cc-radius-md);
	}

	.ask-banner :global(.icon) {
		flex: none;
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
		margin-block-start: calc(var(--cc-space-1) / 2);
		color: var(--cc-warning);
	}

	.send-hint {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}
</style>
