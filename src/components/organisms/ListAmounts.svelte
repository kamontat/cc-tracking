<script lang="ts">
	import type { Snippet } from "svelte"
	import type { AmountWarning, DraftLine } from "#lib/domain/amount-warnings"
	import type { ReadyRow } from "#lib/domain/home"
	import type { GroupRoom } from "#lib/domain/room"
	import type { Card, CardLedger, CardPayment, LimitGroup, OwnerRecord, PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { ListSheet } from "#lib/ui/list-address"

	import { onMount, tick, untrack } from "svelte"

	import CardIdLabel from "#components/atoms/CardIdLabel.svelte"
	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ModalPanel from "#components/molecules/ModalPanel.svelte"
	import UsageChart from "#components/molecules/UsageChart.svelte"
	import ListCardPicker from "#components/organisms/ListCardPicker.svelte"
	import { datePassed, lineWarnings } from "#lib/domain/amount-warnings"
	import { shopName, shopsOf } from "#lib/domain/annual-fee"
	import { dayMonth, displayDate, headerDate, isValidDate } from "#lib/domain/date"
	import { draftLines, lineAmount, roomAfter } from "#lib/domain/list-entry"
	import { formatAmount, formatAmountInput } from "#lib/domain/money"
	import { cardUsage } from "#lib/domain/usage"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { cardName, groupColor, groupPattern } from "#lib/ui/card-label"
	import { tileTone } from "#lib/ui/card-tile"
	import { FormCheck, type Problem, problemError, problemWarning } from "#lib/ui/form-check.svelte"
	import { countWords } from "#lib/ui/list-share"
	import { withRecord } from "#lib/ui/record-panel.svelte"

	/**
	 * Writing a purchase list (DD-195): the list first, one row per card with what its orders add
	 * up to, then *+ Add a card*. The add-a-card sheet (`sheet`) is the picker (every ready card
	 * with its last 12 statements) or one card: its figures and statement chart over its orders,
	 * each an amount, an optional note (DD-186) and, for a card whose annual fee names shops, the
	 * shop it is bought at (DD-238), with the card's warnings. A card being added
	 * joins the list only on *Add to list* or *Add & pick another*; leaving the sheet first drops
	 * what was typed for it. A row opens its card's sheet again, to change it or take it off.
	 * The sheet lives in the page's address, so the page moves it: every change asks `onsheet`.
	 *
	 * The warnings inform and never block (RD-10); only text that is not money does. Every change
	 * calls `onentrychange` with the date and what was typed. There is no review step (DD-221): the
	 * side panel holds the page's `share` block (Copy text, Save image, told whether the list can be
	 * shared yet) above the bar, whose *Mark as sent* calls `onsend`; *Save as draft* calls
	 * `ondraft`, which needs no amount at all, only a card and no text that is not money (DD-187).
	 * The `side` snippet takes the page's own actions, after them (the question before a merge).
	 *
	 * Both saves start enabled (UI-23, `FormCheck`). A card whose text is not money marks its row
	 * (`card:<id>`) as it is typed and holds both saves until fixed; a list with nothing to send, or
	 * no card to keep, says so by the bar (`list`) on the press and holds that save until fixed. A row's warnings and a passed
	 * date (`date`) show as they arise, so *Mark as sent* already reads "anyway" and sends on the
	 * press; *Save as draft* never asks about warnings.
	 */
	interface Props {
		/** The list's cards, in order. */
		cards: Card[]
		/** Every card, so a planned payment on a group-mate not on the list still counts. */
		allCards: Card[]
		/** The stored limit groups, in order: a card's chip takes its group's colour. */
		groups: LimitGroup[]
		/** The stored owners, to name a holder by its record (RD-30). */
		owners?: readonly OwnerRecord[]
		/** Planned payments (`plannedOf`). */
		planned: CardPayment[]
		/** Every ready card: the picker's tiles, and where a card being added finds its dates. */
		ready: ReadyRow[]
		/** Each ready card's room, the list's own cards among them. */
		rooms: Map<string, GroupRoom>
		ledgers: Map<string, CardLedger>
		today: PlainDate
		/** The date's first value; a new value replaces what was picked. */
		date: PlainDate
		/** The amounts' first texts, by card, one per order; a card's new value replaces what was typed. */
		entries: Record<string, string[]>
		/** The notes' first texts, by card, one per order; a card's new value replaces what was typed. */
		notes: Record<string, string[]>
		/** The shops' first picks, by card, one per order (the card's shop id, "" for none); a card's new value replaces what was picked. */
		shopIds?: Record<string, string[]>
		/** The open sheet: the picker, one card, or none. */
		sheet: ListSheet
		/** Asks the page to open, change or close the sheet. */
		onsheet: (next: ListSheet) => void
		onentrychange: (detail: {
			date: PlainDate
			entries: Record<string, string[]>
			notes: Record<string, string[]>
			shopIds: Record<string, string[]>
		}) => void
		/** *Mark as sent*, once every amount is money and one is more than 0. */
		onsend: (detail: { date: PlainDate }) => void
		/** *Save as draft*, shown only when given. */
		ondraft?: (detail: { date: PlainDate }) => void
		onremove: (cardId: string) => void
		onadd: (cardId: string) => void
		/** Before the bar: the page's share block, given whether the list can be sent (and so shared). */
		share?: Snippet<[boolean]>
		side?: Snippet
	}

	const {
		cards,
		allCards,
		groups,
		owners = [],
		planned,
		ready,
		rooms,
		ledgers,
		today,
		date,
		entries,
		notes,
		shopIds = {},
		sheet,
		onsheet,
		onentrychange,
		onsend,
		share,
		ondraft,
		onremove,
		onadd,
		side,
	}: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	// What the reader typed lives here, so a parent re-render keeps it.
	let typed = $state<Record<string, string[]>>(untrack(() => ({ ...entries })))
	let typedNotes = $state<Record<string, string[]>>(untrack(() => ({ ...notes })))
	let typedShops = $state<Record<string, string[]>>(untrack(() => ({ ...shopIds })))
	let dateText = $state<string>(untrack(() => date))
	let sheetRef = $state<ReturnType<typeof ModalPanel> | undefined>()
	let stepRoot = $state<HTMLElement | undefined>()

	/** The keys of `next` whose value differs from `seen`. */
	const changedKeys = (next: Record<string, string[]>, seen: Record<string, string[]>) => {
		const out: Record<string, string[]> = {}
		for (const [key, value] of Object.entries(next)) {
			if (seen[key]?.join("\n") !== value.join("\n") || seen[key]?.length !== value.length) out[key] = [...value]
		}
		return out
	}

	// Each prop refills its own field only when its value really changes: the page hands a fresh
	// copy of the same values after every reload, and that must keep what was typed.
	let seenEntries = untrack(() => ({ ...entries }))
	let seenNotes = untrack(() => ({ ...notes }))
	let seenShops = untrack(() => ({ ...shopIds }))
	let seenDate = untrack(() => date)
	$effect.pre(() => {
		const next = entries
		untrack(() => {
			const changed = changedKeys(next, seenEntries)
			seenEntries = { ...next }
			if (Object.keys(changed).length > 0) typed = { ...typed, ...changed }
		})
	})
	$effect.pre(() => {
		const next = notes
		untrack(() => {
			const changed = changedKeys(next, seenNotes)
			seenNotes = { ...next }
			if (Object.keys(changed).length > 0) typedNotes = { ...typedNotes, ...changed }
		})
	})
	$effect.pre(() => {
		const next = shopIds
		untrack(() => {
			const changed = changedKeys(next, seenShops)
			seenShops = { ...next }
			if (Object.keys(changed).length > 0) typedShops = { ...typedShops, ...changed }
		})
	})
	$effect.pre(() => {
		const next = date
		if (next === seenDate) return
		seenDate = next
		untrack(() => {
			dateText = next
		})
	})

	/** The purchase date; an emptied or impossible field reads as today. */
	const effectiveDate = $derived(isValidDate(dateText) ? dateText : today)

	const changed = () => {
		onentrychange({
			date: effectiveDate,
			entries: { ...typed },
			notes: { ...typedNotes },
			shopIds: { ...typedShops },
		})
	}

	/** How many orders a card has: at least one, else as many as anything typed for it. */
	const orderCount = (cardId: string) =>
		Math.max(1, typed[cardId]?.length ?? 0, typedNotes[cardId]?.length ?? 0, typedShops[cardId]?.length ?? 0)

	/** A card's texts, one per order, blanks filling in what was never typed. */
	const padded = (texts: string[] | undefined, count: number) =>
		Array.from({ length: count }, (_, i) => texts?.[i] ?? "")

	const setAmount = (cardId: string, order: number, text: string) => {
		const next = padded(typed[cardId], orderCount(cardId))
		next[order] = text
		typed = { ...typed, [cardId]: next }
		changed()
	}

	const setNote = (cardId: string, order: number, text: string) => {
		const next = padded(typedNotes[cardId], orderCount(cardId))
		next[order] = text
		typedNotes = { ...typedNotes, [cardId]: next }
		changed()
	}

	const setShop = (cardId: string, order: number, id: string) => {
		const next = padded(typedShops[cardId], orderCount(cardId))
		next[order] = id
		typedShops = { ...typedShops, [cardId]: next }
		changed()
	}

	/** An order's shop choices: the card's shops while it has a fee, and the one it holds if not among them. */
	const shopChoices = (card: Card, held: string) => {
		const listed = shopsOf(card)
		const own = card.shops?.find((shop) => shop.id === held)
		return own && !listed.includes(own) ? [...listed, own] : listed
	}

	const addOrder = async (cardId: string) => {
		const count = orderCount(cardId)
		typed = { ...typed, [cardId]: [...padded(typed[cardId], count), ""] }
		typedNotes = { ...typedNotes, [cardId]: [...padded(typedNotes[cardId], count), ""] }
		if (cardId in typedShops) typedShops = { ...typedShops, [cardId]: [...padded(typedShops[cardId], count), ""] }
		changed()
		await tick()
		stepRoot?.querySelector<HTMLInputElement>(`[data-order="${count}"] [data-field="amount"]`)?.focus()
	}

	const removeOrder = (cardId: string, order: number) => {
		const count = orderCount(cardId)
		const without = (texts: string[] | undefined) => padded(texts, count).filter((_, i) => i !== order)
		typed = { ...typed, [cardId]: without(typed[cardId]) }
		typedNotes = { ...typedNotes, [cardId]: without(typedNotes[cardId]) }
		if (cardId in typedShops) typedShops = { ...typedShops, [cardId]: without(typedShops[cardId]) }
		changed()
	}

	/** Forgets what was typed for a card: one that left the list, or was never added. */
	const forget = (cardId: string) => {
		if (!(cardId in typed) && !(cardId in typedNotes) && !(cardId in typedShops)) return
		const { [cardId]: _amounts, ...keptAmounts } = typed
		const { [cardId]: _notes, ...keptNotes } = typedNotes
		const { [cardId]: _shops, ...keptShops } = typedShops
		typed = keptAmounts
		typedNotes = keptNotes
		typedShops = keptShops
		changed()
	}

	const setDate = (text: string) => {
		dateText = text
		changed()
	}

	/** The date box is drawn over the chip, unseen: a click anywhere on it opens the browser's picker. */
	const openPicker = (input: HTMLInputElement) => {
		try {
			input.showPicker?.()
		} catch {
			// A browser that refuses (no user gesture, or no picker) still has the box itself.
		}
	}

	const known = $derived(allCards.length > 0 ? allCards : cards)
	const readyById = $derived(new Map(ready.map((row) => [row.card.id, row])))

	/** Every ready card's last 12 statements, from its ledger, as of today. */
	const usage = $derived(
		new Map(ready.map((row) => [row.card.id, cardUsage(row.card, ledgers.get(row.card.id), today)])),
	)

	/** The sheet's card, on the list or being added; undefined for the picker or an unknown card. */
	const sheetCard = $derived.by(() => {
		if (sheet?.kind !== "card") return undefined
		const id = sheet.cardId
		return cards.find((c) => c.id === id) ?? readyById.get(id)?.card
	})
	const adding = $derived(sheetCard !== undefined && !cards.some((c) => c.id === sheetCard.id))

	// A card left in the sheet without being added takes what was typed for it with it.
	let lastPending: string | null = null
	$effect(() => {
		const pending = adding && sheetCard ? sheetCard.id : null
		untrack(() => {
			const left = lastPending
			lastPending = pending
			if (left && left !== pending && !cards.some((c) => c.id === left)) forget(left)
		})
	})

	// Opening a card puts the cursor in its first amount.
	$effect(() => {
		if (sheet?.kind !== "card") return
		void sheet.cardId
		void tick().then(() => stepRoot?.querySelector<HTMLInputElement>('[data-field="amount"]')?.focus())
	})

	/** Cards' names for a notice, comma separated (the name form, UI-14). */
	const names = (ids: string[]) =>
		ids
			.map((id) =>
				cardName(
					id,
					known.find((c) => c.id === id),
				),
			)
			.join(", ")

	/** The cards whose orders count: the list's, and a card being added while its sheet is open. */
	const counted = $derived(adding && sheetCard ? [...cards, sheetCard] : cards)

	/** Each card's orders in satang, null for one whose text is not money. */
	const amounts = $derived.by(() => {
		const out: Record<string, (number | null)[]> = {}
		for (const card of counted) out[card.id] = padded(typed[card.id], orderCount(card.id)).map(lineAmount)
		return out
	})

	const sum = (orders: (number | null)[]) => orders.reduce<number>((n, a) => n + (a ?? 0), 0)

	// A card's line is all its orders together: the room and the warnings are the card's.
	const linesOf = (of: Card[]) => {
		const money: Record<string, number> = {}
		for (const card of of) money[card.id] = sum(amounts[card.id] ?? [])
		return draftLines(of, money, rooms, ledgers, planned, effectiveDate, known)
	}
	const lines = $derived(linesOf(cards))
	// With a card being added, its sheet reads the list as if it were on it.
	const sheetLines = $derived(adding ? linesOf(counted) : lines)

	const passed = $derived(datePassed(effectiveDate, today))

	/**
	 * A card's line, warnings, which orders' text is not money, whether any is, what its orders
	 * add up to and its room after.
	 */
	const viewOf = (card: Card, among: DraftLine[]) => {
		void lang
		const line = among.find((l) => l.card.id === card.id)
		const warnings = line ? lineWarnings(line, among, effectiveDate, today) : []
		const orders = (amounts[card.id] ?? [0]).map((amount) => amount === null)
		const bad = orders.some(Boolean)
		const after = line && !bad ? formatAmount(roomAfter(line, among)) : tr("common.none")
		return {
			card,
			line,
			warnings,
			orders,
			bad,
			warn: bad || warnings.length > 0,
			after,
			total: sum(amounts[card.id] ?? []),
		}
	}

	const views = $derived(cards.map((card) => viewOf(card, lines)))
	const sheetView = $derived(sheetCard ? viewOf(sheetCard, sheetLines) : null)

	const all = $derived(cards.flatMap((card) => amounts[card.id] ?? [0]))
	const total = $derived(sum(all))
	const hasAmount = $derived(all.some((a) => a !== null && a > 0))
	/** Whether the list can be shared as it is: Copy text and Save image wait for it. */
	const canSend = $derived(hasAmount && all.every((a) => a !== null))

	/** A row is `card:<id>`, the list date `date`, and the message by the bar `list`. */
	type Field = `card:${string}` | "date" | "list"
	const uid = $props.id()
	let layoutRoot = $state<HTMLElement | undefined>()
	const check = new FormCheck<Field>(uid, () => layoutRoot)

	/** The warnings, which show as they arise: each warned row, and a passed date. */
	const warnings = $derived.by(() => {
		const out: Partial<Record<Field, Problem>> = {}
		for (const view of views) {
			const count = view.warnings.length
			if (count > 0) {
				out[`card:${view.card.id}`] =
					count === 1
						? problemWarning("purchaseList.row.warn.one")
						: problemWarning("purchaseList.row.warn.many", { count })
			}
		}
		if (passed) out.date = problemWarning("purchaseList.warn.datePassed")
		return out
	})

	/** Each row with text that is not money: an error the moment it is typed, as in its sheet. */
	const rowErrors = $derived.by(() => {
		const out: Partial<Record<Field, Problem>> = {}
		for (const view of views) if (view.bad) out[`card:${view.card.id}`] = problemError("quickAdd.error.badAmount")
		return out
	})

	/** What the list as a whole lacks for a save, checked only on the press. */
	const listProblem = (send: boolean): Problem | undefined => {
		if (send && !hasAmount) return problemError("purchaseList.error.noAmount")
		if (!send && cards.length === 0) return problemError("purchaseList.noCards")
		return undefined
	}

	/** Every problem a save finds: the live ones, then the list's own. */
	const found = (send: boolean) => {
		const list = listProblem(send)
		return { ...live, ...(list ? { list } : {}) }
	}

	const sameProblem = (a: Problem | undefined, b: Problem | undefined) =>
		a?.level === b?.level && a?.key === b?.key && JSON.stringify(a?.params) === JSON.stringify(b?.params)

	/** What shows as it is typed: a row's error over its warnings, and a passed date. */
	const live = $derived({ ...warnings, ...rowErrors })

	// The live check follows what is typed; the list's own message, shown by a press, stays until
	// it is fixed.
	$effect(() => {
		const now = live
		const shownList = check.problems.list
		const listStays = shownList ? listProblem(shownList.key === "purchaseList.error.noAmount") : undefined
		untrack(() => {
			const fields = new Set([...Object.keys(check.problems), ...Object.keys(now)] as Field[])
			for (const field of fields) {
				const shown = check.problems[field]
				const next = field === "list" ? (listStays ? shown : undefined) : now[field]
				if (!sameProblem(shown, next)) check.set(field, next ?? null)
			}
		})
	})

	/** Whether *Save as draft* is held: a row's error, or no card; a list with no amount is not. */
	const draftBlocked = $derived(
		Object.values(check.problems).some(
			(problem) => problem?.level === "error" && problem.key !== "purchaseList.error.noAmount",
		),
	)

	const send = () => {
		if (check.submit(found(true))) onsend({ date: effectiveDate })
	}

	/** A draft is work in progress: it saves with warnings, only an error holds it. */
	const draft = () => {
		const all = found(false)
		if (Object.values(all).some((problem) => problem.level === "error")) check.submit(all)
		else ondraft?.({ date: effectiveDate })
	}

	const warned = $derived(views.filter((v) => v.warn).length)
	const summary = $derived.by(() => {
		const parts: string[] = []
		if (warned === 1) parts.push(tr("purchaseList.warn.lines.one"))
		if (warned > 1) parts.push(tr("purchaseList.warn.lines.many", { count: warned }))
		if (passed) parts.push(tr("purchaseList.warn.datePassedShort"))
		return parts.join(" · ")
	})

	const countText = $derived.by(() => {
		void lang
		return countWords("purchaseList.total", { cards: cards.length, orders: all.length })
	})

	/** A row's muted line: its orders, then what is wrong or its room after, then its shops and notes. */
	const detail = (view: ReturnType<typeof viewOf>) => {
		const parts: string[] = []
		if (view.orders.length > 1) parts.push(tr("purchaseList.row.orders", { count: view.orders.length }))
		if (view.bad) parts.push(tr("purchaseList.row.bad"))
		else if (view.warnings.length === 1) parts.push(tr("purchaseList.row.warn.one"))
		else if (view.warnings.length > 1) parts.push(tr("purchaseList.row.warn.many", { count: view.warnings.length }))
		else parts.push(tr("purchaseList.row.after", { amount: view.after }))
		const picked = padded(typedShops[view.card.id], view.orders.length).map((id) => shopName(view.card, id) ?? "")
		const shops = [...new Set(picked)].filter(Boolean)
		if (shops.length > 0) parts.push(tr("merchant.at", { name: shops.join(", ") }))
		const noted = padded(typedNotes[view.card.id], view.orders.length)
			.map((n) => n.trim())
			.filter(Boolean)
		if (noted.length > 0) parts.push(noted.join(", "))
		return parts.join(" · ")
	}

	const facts = (cardId: string) => {
		void lang
		const row = readyById.get(cardId)
		return row ? tr("cards.page.dates", { close: dayMonth(row.closeDate, lang), due: dayMonth(row.dueDate, lang) }) : ""
	}

	const shown = (day: PlainDate) => {
		void lang
		return displayDate(day, getLocale())
	}

	/** The cards on the list, for the picker: what each holds and how many orders. */
	const onList = $derived(
		new Map(views.map((view) => [view.card.id, { amount: view.total, orders: view.orders.length }])),
	)

	/** Plays the sheet's exit, then runs `then` (which should close it); at once with no sheet. */
	const leaveSheet = (then: () => void) => {
		if (sheetRef) sheetRef.leave(then)
		else then()
	}

	const addCard = (cardId: string, next: boolean) => {
		if (next) {
			onadd(cardId)
			onsheet({ kind: "pick" })
			return
		}
		leaveSheet(() => {
			onadd(cardId)
			onsheet(null)
		})
	}

	const removeCard = (cardId: string) =>
		leaveSheet(() => {
			forget(cardId)
			onremove(cardId)
			onsheet(null)
		})

	/** Enter in a card's sheet: adds it and goes on to the next, or closes when it is on the list. */
	const onEnter = (event: KeyboardEvent, card: Card) => {
		if (event.key !== "Enter" || event.isComposing) return
		event.preventDefault()
		if (adding) addCard(card.id, true)
		else leaveSheet(() => onsheet(null))
	}

	const at = $derived(sheetCard ? cards.findIndex((c) => c.id === sheetCard.id) : -1)

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

{#snippet chip(card: Card)}
	<span class="mini" data-g={groupColor(card, groups) ?? undefined} data-p={groupPattern(card, groups)}
		>{card.last4}</span
	>
{/snippet}

{#snippet note(card: Card, warning: AmountWarning, line: DraftLine, single: boolean)}
	{#if warning.kind === "over-room"}
		<p class="note" data-warning="over-room">
			<span>{tr("purchaseList.warn.overRoom", { over: formatAmount(warning.over) })}</span>
			{#if warning.held > 0}
				<span>
					{tr("purchaseList.warn.held", { room: formatAmount(warning.room), held: formatAmount(warning.held) })}
				</span>
			{/if}
			{#if warning.plannedBefore > 0}
				<span data-part="planned">
					{tr("purchaseList.warn.planned", { amount: formatAmount(warning.plannedBefore) })}
				</span>
			{/if}
			<!-- With several orders it is not clear which one to lower, so it is left to the reader. -->
			{#if warning.room > 0 && single}
				<button
					type="button"
					data-variant="quiet"
					data-action="lower"
					onclick={() => setAmount(card.id, 0, formatAmountInput(warning.room))}>
					{tr("purchaseList.warn.lowerTo", { room: formatAmount(warning.room) })}
				</button>
			{/if}
		</p>
	{:else if warning.kind === "shared-limit"}
		<p class="note" data-warning="shared-limit">
			{tr("purchaseList.warn.shared", {
				cards: names(warning.cardIds),
				group: line.room.group.name,
				over: formatAmount(warning.over),
				room: formatAmount(line.room.room),
			})}
		</p>
	{:else if warning.kind === "overdue-bill"}
		<p class="note" data-warning="overdue-bill">
			<span>
				{tr("purchaseList.warn.overdue", {
					card: cardName(card.id, card),
					date: shown(warning.dueDate),
					remaining: formatAmount(warning.remaining),
				})}
			</span>
			<a data-action="see-card" href={withRecord("/cards", { kind: "card", id: card.id })}
				>{tr("purchaseList.warn.seeCard")}</a
			>
		</p>
	{:else if warning.kind === "close-date"}
		<p class="note" data-warning="close-date">
			{tr("purchaseList.warn.closeDate", { card: cardName(card.id, card), date: shown(warning.closeDate) })}
		</p>
	{/if}
{/snippet}

{#snippet cardStep(card: Card, view: ReturnType<typeof viewOf>)}
	{@const many = view.orders.length > 1}
	{@const of = usage.get(card.id)}
	<div class="card-step" data-card={card.id} data-adding={adding ? "" : undefined} bind:this={stepRoot}>
		{#if adding}
			<button
				type="button"
				class="to-pick"
				data-variant="quiet"
				data-action="to-pick"
				onclick={() => onsheet({ kind: "pick" })}>
				<SvgIcon name="back" />{tr("purchaseList.toPicker")}
			</button>
		{/if}
		<div class="card-title" row>
			<span class="card-panel">
				{@render chip(card)}
				<span class="what">
					<CardIdLabel id={card.id} {card} {groups} {owners} />
					<small>{facts(card.id)}</small>
				</span>
			</span>
			{#if !adding && cards.length > 1}
				<span class="steps" row>
					<button
						type="button"
						data-variant="quiet"
						data-action="prev-card"
						aria-label={tr("purchaseList.prevCard")}
						disabled={at <= 0}
						onclick={() => {
							const prev = cards[at - 1]
							if (prev) onsheet({ kind: "card", cardId: prev.id })
						}}>
						<SvgIcon name="back" />
					</button>
					<button
						type="button"
						data-variant="quiet"
						data-action="next-card"
						aria-label={tr("purchaseList.nextCard")}
						disabled={at >= cards.length - 1}
						onclick={() => {
							const next = cards[at + 1]
							if (next) onsheet({ kind: "card", cardId: next.id })
						}}>
						<SvgIcon name="back" />
					</button>
				</span>
			{/if}
		</div>
		{#if of}
			<UsageChart usage={of} room={rooms.get(card.id)?.room} tone={tileTone(card, groups)} />
		{/if}
		<div class="orders">
			{#each view.orders as bad, order (order)}
				{@const named = { card: cardName(card.id, card), n: order + 1 }}
				{@const shop = typedShops[card.id]?.[order] ?? ""}
				{@const choices = shopChoices(card, shop)}
				<div class="order" data-order={order}>
					<div
						class="order-fields amount-box"
						data-bad={bad ? "" : undefined}
						data-shops={choices.length > 0 ? "" : undefined}>
						<label class="amount-in">
							<span aria-hidden="true">฿</span>
							<input
								inputmode="decimal"
								enterkeyhint={adding ? "next" : "done"}
								data-field="amount"
								placeholder="0"
								aria-label={many ? tr("purchaseList.amountForOrder", named) : tr("purchaseList.amountFor", named)}
								value={typed[card.id]?.[order] ?? ""}
								oninput={(e) => setAmount(card.id, order, e.currentTarget.value)}
								onkeydown={(e) => onEnter(e, card)}>
						</label>
						{#if choices.length > 0}
							<select
								class="shop-in"
								data-field="merchant"
								aria-label={many ? tr("merchant.forOrder", named) : tr("merchant.for", named)}
								value={shop}
								onchange={(e) => setShop(card.id, order, e.currentTarget.value)}>
								<option value="">{tr("merchant.none")}</option>
								{#each choices as choice (choice.id)}
									<option value={choice.id}>{choice.name}</option>
								{/each}
							</select>
						{/if}
						<input
							class="note-in"
							data-field="note"
							placeholder={tr("purchaseList.noteLabel")}
							aria-label={many ? tr("purchaseList.noteForOrder", named) : tr("purchaseList.noteFor", named)}
							value={typedNotes[card.id]?.[order] ?? ""}
							oninput={(e) => setNote(card.id, order, e.currentTarget.value)}
							onkeydown={(e) => onEnter(e, card)}>
						{#if many}
							<button
								type="button"
								data-variant="quiet"
								data-action="remove-order"
								aria-label={tr("purchaseList.removeOrderFor", named)}
								onclick={() => removeOrder(card.id, order)}>
								<SvgIcon name="close" />
							</button>
						{/if}
					</div>
					{#if bad}
						<p class="error">{tr("quickAdd.error.badAmount")}</p>
					{/if}
				</div>
			{/each}
			<button type="button" class="add-row" data-action="add-order" onclick={() => addOrder(card.id)}>
				<SvgIcon name="plus" />{tr("purchaseList.addOrder")}
			</button>
		</div>
		<div class="after" row>
			<span>{tr("purchaseList.roomAfter")}</span>
			<b>{view.after}</b>
		</div>
		{#if view.line}
			{#each view.warnings as warning, i (i)}
				{@render note(card, warning, view.line, !many)}
			{/each}
		{/if}
		<div class="step-actions" row>
			{#if adding}
				<button type="button" data-variant="quiet" data-action="add-next" onclick={() => addCard(card.id, true)}>
					{tr("purchaseList.addNext")}
				</button>
				<button type="button" data-action="add-to-list" onclick={() => addCard(card.id, false)}>
					{tr("purchaseList.addToList")}
				</button>
			{:else}
				<button type="button" data-variant="danger" data-action="remove" onclick={() => removeCard(card.id)}>
					{tr("purchaseList.removeFromList")}
				</button>
				<button type="button" data-action="done" onclick={() => leaveSheet(() => onsheet(null))}>
					{tr("purchaseList.done")}
				</button>
			{/if}
		</div>
	</div>
{/snippet}

<div class="list-layout" bind:this={layoutRoot}>
	<div class="list-layout__main">
		<div class="row-panel lines receipt">
			<div class="when">
				<label class="when-row" row>
					<span class="when-label">{tr("purchaseList.date")}</span>
					<span class="date-chip">
						<SvgIcon name="calendar" />
						<span class="date-text">{headerDate(effectiveDate, lang, true)}</span>
						<input
							type="date"
							data-field="date"
							aria-label={tr("purchaseList.date")}
							value={dateText}
							oninput={(e) => setDate(e.currentTarget.value)}
							onclick={(e) => openPicker(e.currentTarget)}
							{...check.attrs("date")}>
					</span>
				</label>
				{#if passed}
					<div class="note" data-warning="date-passed">
						<span id={check.id("date")}>{tr("purchaseList.warn.datePassed")}</span>
						<button type="button" data-variant="quiet" data-action="to-today" onclick={() => setDate(today)}>
							{tr("purchaseList.warn.toToday")}
						</button>
					</div>
				{/if}
			</div>
			{#each views as view (view.card.id)}
				{@const card = view.card}
				{@const field = `card:${card.id}` as const}
				{@const problem = check.problems[field]}
				<button
					type="button"
					class="line"
					data-card={card.id}
					data-warn={view.warn ? "" : undefined}
					data-action="open-card"
					onclick={() => onsheet({ kind: "card", cardId: card.id })}
					{...check.attrs(field, { invalid: false })}>
					{@render chip(card)}
					<span class="what">
						<CardIdLabel id={card.id} {card} {groups} {owners} />
						<!-- A warning's words are the row's own line; an error's go under the row. -->
						<small
							id={problem?.level === "warning" ? check.id(field) : undefined}
							data-tone={view.warn ? "warn" : undefined}
							>{detail(view)}</small
						>
					</span>
					<b class="sum" data-blank={view.total > 0 ? undefined : ""}>
						{view.total > 0 ? formatAmount(view.total) : tr("purchaseList.row.noAmount")}
					</b>
					<SvgIcon name="chevron" />
				</button>
				{#if problem?.level === "error"}
					<div class="row-problem">
						<FieldProblem id={check.id(field)} level="error" text={tr(problem.key, problem.params)} inLabel={false} />
					</div>
				{/if}
			{/each}
			<button type="button" class="add-row add-card" data-action="add-card" onclick={() => onsheet({ kind: "pick" })}>
				<span class="add-mark"><SvgIcon name="plus" /></span>
				<span class="what">
					<b>{tr("purchaseList.addCard")}</b>
					{#if cards.length === 0}
						<small>{tr("purchaseList.noCards")}</small>
					{/if}
				</span>
			</button>
			<div class="receipt-foot" row>
				<span class="foot-words" data-warned={summary ? "" : undefined}>{summary || countText}</span>
				<b class="foot-total">{formatAmount(total)}</b>
			</div>
		</div>
	</div>
	<div class="list-layout__side">
		{@render share?.(canSend)}
		{#if check.problems.list}
			<!-- What the list as a whole lacks, by the bar; scrolled to when no row is wrong. -->
			<div class="list-problem" data-problem="error">
				<FieldProblem
					id={check.id("list")}
					level="error"
					text={tr(check.problems.list.key, check.problems.list.params)}
					inLabel={false} />
			</div>
		{/if}
		<div class="action-bar" data-bar="saves" row>
			{#if ondraft}
				<button
					type="button"
					data-variant="quiet"
					data-action="save-draft"
					disabled={draftBlocked}
					aria-describedby={check.problems.list ? check.id("list") : undefined}
					onclick={draft}>
					{tr("purchaseList.saveDraft")}
				</button>
			{/if}
			<button
				type="button"
				data-action="mark-sent"
				disabled={check.mode === "blocked"}
				aria-describedby={check.problems.list ? check.id("list") : undefined}
				onclick={send}>
				<SvgIcon name="send" />{tr(check.mode === "confirm" ? "purchaseList.markSentAnyway" : "purchaseList.markSent")}
			</button>
		</div>
		{@render side?.()}
	</div>
</div>

{#if sheet?.kind === "pick" || (sheetCard && sheetView)}
	<ModalPanel
		bind:this={sheetRef}
		wide
		heading={tr(sheet?.kind === "card" && !adding ? "purchaseList.edit.title" : "purchaseList.pick.title")}
		onclose={() => onsheet(null)}>
		{#if sheet?.kind === "pick"}
			<ListCardPicker
				rows={ready}
				{usage}
				{groups}
				{owners}
				{onList}
				onpick={(cardId: string) => onsheet({ kind: "card", cardId })} />
		{:else if sheetCard && sheetView}
			{@render cardStep(sheetCard, sheetView)}
		{/if}
	</ModalPanel>
{/if}

<style>
	/* The layout, the side panel and the bar (with its summary, total and button) are app.css's; the
	   card chip is its `.card-panel` and `.mini`, and the rows sit in its `.row-panel`. What
	   follows is what this step adds on top. */

	/* On a phone the step's gap is tighter than app.css's `.list-layout`; from 900px it takes
	   app.css's grid gap. */
	@media (max-width: 899px) {
		.list-layout {
			gap: var(--cc-space-4);
		}
	}

	/* The receipt: the date, the rows, + Add a card and the total, one panel with a line
	   between each (app.css's `.row-panel`). */
	.receipt {
		display: flex;
		flex-direction: column;
	}

	/* The date line: its label at the start, the day in words on a sunken chip at the end. The
	   browser's date box lies over the chip, unseen, so a tap anywhere on it picks a day. */
	.when {
		display: grid;
		gap: var(--cc-space-2);
		padding-block: var(--cc-space-3);
	}

	/* A row, not app.css's stacked label. */
	.when .when-row {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-3);
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.date-chip {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: var(--cc-space-1);
		padding: var(--cc-space-1) var(--cc-space-2);
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-text);
		white-space: nowrap;
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-xs);
	}

	.date-chip:hover {
		background: var(--cc-accent-surface);
	}

	.date-chip:focus-within {
		box-shadow: var(--cc-focus-ring-inset);
	}

	.date-chip :global(.icon) {
		inline-size: var(--cc-text-sm);
		block-size: var(--cc-text-sm);
		color: var(--cc-accent);
	}

	.date-chip input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		padding: 0;
		cursor: pointer;
		opacity: 0;
		border: 0;
	}

	/* The receipt's last line: the count (or what is wrong) and the total, large. */
	.receipt-foot {
		align-items: baseline;
		justify-content: space-between;
		gap: var(--cc-space-3);
		padding-block: var(--cc-space-3) var(--cc-space-4);
	}

	.foot-words {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.foot-words[data-warned] {
		font-weight: 600;
		color: var(--cc-warning);
	}

	.foot-total {
		font-size: var(--cc-text-xl);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	/* The list: one row panel, a row per card that opens its sheet. */
	.lines {
		display: flex;
		flex-direction: column;
		overflow: clip;
	}

	.lines > button.line {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto auto;
		align-items: center;
		align-self: stretch;
		gap: var(--cc-space-3);
		padding: var(--cc-space-3) 0;
		font-size: var(--cc-text-md);
		font-weight: 400;
		line-height: var(--cc-leading);
		white-space: normal;
		text-align: start;
		color: var(--cc-text);
		cursor: pointer;
		background: transparent;
		border: 0;
		border-radius: 0;
		/* One shadow from three parts, each state setting only its own, so a warning's bar
		   keeps the hover ground and the focus ring (and they keep it). */
		--line-bar: 0 0 transparent;
		--line-ring: 0 0 transparent;
		--line-ground: 0 0 transparent;
		box-shadow: var(--line-bar), var(--line-ring), var(--line-ground);
	}

	/* After the reset above, so the line between rows holds. */
	.lines > * + button.line {
		border-top: var(--cc-border-width) solid var(--cc-border);
	}

	/* Hover is a quiet ground carried across the panel's side padding (DD-105, DD-109). */
	.lines > button.line:hover {
		background: var(--cc-surface-sunken);
		--line-ground:
			calc(var(--cc-space-4) * -1) 0 0 var(--cc-surface-sunken), var(--cc-space-4) 0 0 var(--cc-surface-sunken);
	}

	.lines > button.line:focus-visible {
		--line-ring: var(--cc-focus-ring-inset);
	}

	/* A row with a warning: an amber bar at its start, beside the words that say why (UI-07). */
	.lines > button.line[data-warn] {
		--line-bar: inset var(--cc-rule-width) 0 0 var(--cc-warning);
		padding-inline-start: var(--cc-space-2);
	}

	/* A row a save refused: the bar in the danger colour, its message right under it. */
	.lines > button.line[data-problem="error"] {
		--line-bar: inset var(--cc-rule-width) 0 0 var(--cc-danger);
	}

	/* No line between a row and its message. */
	.lines > .row-problem {
		padding-block-end: var(--cc-space-3);
		padding-inline-start: var(--cc-space-2);
		border-top: 0;
	}

	.what {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-inline-size: 0;
		line-height: 1.35;
	}

	.what b,
	.what :global(.card-label) {
		font-weight: 650;
	}

	.what small {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
	}

	.what small[data-tone="warn"] {
		font-weight: 600;
		color: var(--cc-warning);
	}

	.sum {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.sum[data-blank] {
		font-size: var(--cc-text-sm);
		font-weight: 400;
		font-style: italic;
		color: var(--cc-text-muted);
	}

	/* The row's chevron points the way it opens: to the side, into the sheet. */
	.line :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
		color: var(--cc-text-muted);
		transform: rotate(-90deg);
	}

	/* An add row (+ Add a card, + Add order): a dashed outline over no ground, in the accent's
	   colour, so it reads as the next row to fill rather than one more button. */
	.add-row {
		display: flex;
		align-items: center;
		align-self: stretch;
		gap: var(--cc-space-2);
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-accent);
		text-align: start;
		cursor: pointer;
		background: transparent;
		border: var(--cc-border-width) dashed var(--cc-accent);
		border-radius: var(--cc-radius-sm);
	}

	.add-row:hover {
		background: var(--cc-accent-surface);
	}

	.add-row :global(.icon) {
		flex: none;
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	/* + Add a card is the receipt's next row: the plus in a box the chip's size, then the words,
	   at a card row's height so the two line up. */
	.add-card {
		gap: var(--cc-space-3);
		min-block-size: calc(2 * var(--cc-space-3) + (var(--cc-text-md) + var(--cc-text-xs)) * 1.35);
		padding: var(--cc-space-3) 0;
		font-size: var(--cc-text-md);
		white-space: normal;
		border: 0;
		border-block-start: var(--cc-border-width) solid var(--cc-border);
		border-radius: 0;
	}

	.add-card:hover {
		background: transparent;
	}

	.add-card small {
		font-weight: 400;
	}

	.add-mark {
		display: inline-grid;
		place-items: center;
		flex: none;
		inline-size: calc(var(--cc-space-5) + var(--cc-space-3));
		block-size: calc(var(--cc-space-5) + var(--cc-space-1) / 2);
		background: var(--cc-accent-surface);
		border-radius: var(--cc-radius-xs);
	}

	.add-card:hover .add-mark {
		background: var(--cc-accent);
		color: var(--cc-accent-text);
	}

	.add-card b {
		font-weight: 650;
	}

	/* One card in the sheet: its name, its use, its orders, and the buttons at the foot. */
	.card-step {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-3);
	}

	.to-pick {
		justify-self: start;
		display: inline-flex;
		align-items: center;
		gap: var(--cc-space-1);
		padding: var(--cc-space-1) var(--cc-space-2);
		font-size: var(--cc-text-sm);
	}

	.card-title {
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-3);
	}

	.steps {
		flex: none;
		gap: var(--cc-space-1);
	}

	.steps button {
		display: inline-grid;
		place-items: center;
		padding: var(--cc-space-2);
		line-height: 0;
	}

	.to-pick :global(.icon),
	.steps :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	/* The orders and + Add order sit close, one group under the chart. */
	.orders {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-2);
	}

	/* An order is one of app.css's amount boxes: the amount, the shop (when the card has shops) and
	   the note beside it after a rule each, and its × once there are two. */
	.order {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-1);
	}

	/* Under `.order`, to outrank app.css's flex box at any load order. */
	.order .order-fields {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
	}

	.order-fields .note-in {
		align-self: stretch;
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		border-inline-start: var(--cc-border-width) solid var(--cc-border);
	}

	/* A card with shops (DD-238): the shop picker sits between the amount and the note, after a
	   rule like the note's. On a phone the note wraps under the amount and shop, the full width of
	   the box. */
	.order .order-fields[data-shops] {
		grid-template-columns: auto minmax(0, auto) minmax(0, 1fr) auto;
	}

	/* The browser's arrow is dropped for the token chevron, a gutter from the edge on both sides. */
	.order-fields .shop-in {
		align-self: stretch;
		min-inline-size: 0;
		max-inline-size: 100%;
		padding: var(--cc-space-2) var(--cc-space-3);
		padding-right: calc(var(--cc-space-3) * 2 + var(--cc-select-chevron-size));
		font-size: var(--cc-text-sm);
		color: var(--cc-text);
		appearance: none;
		-webkit-appearance: none;
		background-color: transparent;
		background-image: var(--cc-select-chevron);
		background-repeat: no-repeat;
		background-position: right var(--cc-space-3) center;
		background-size: var(--cc-select-chevron-size);
		border: 0;
		border-inline-start: var(--cc-border-width) solid var(--cc-border);
		border-radius: 0;
	}

	@media (max-width: 599px) {
		.order .order-fields[data-shops] {
			grid-template-columns: auto minmax(0, 1fr) auto;
		}

		.order-fields[data-shops] .note-in {
			grid-column: 1 / -1;
			grid-row: 2;
			border-inline-start: 0;
			border-block-start: var(--cc-border-width) solid var(--cc-border);
		}
	}

	/* A small × with no word, so it never reads as a second Remove beside the card's own. */
	button[data-action="remove-order"] {
		display: inline-grid;
		place-items: center;
		align-self: center;
		margin-inline-end: var(--cc-space-1);
		padding: var(--cc-space-1);
		line-height: 0;
		background: transparent;
		border: 0;
		border-radius: var(--cc-radius-pill);
	}

	button[data-action="remove-order"] :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	/* After the icon sizes above: the one arrow turned to point forward. */
	.steps button[data-action="next-card"] :global(.icon) {
		transform: scaleX(-1);
	}

	.after {
		justify-content: space-between;
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.error {
		font-size: var(--cc-text-sm);
		color: var(--cc-danger);
	}

	.list-layout .note,
	.card-step .note {
		display: grid;
		gap: var(--cc-space-2);
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		color: var(--cc-text);
		background: var(--cc-warning-surface);
		border-radius: var(--cc-radius-sm);
	}

	.note > span {
		display: block;
	}

	/* The sheet's two buttons share its width, the main one last. */
	.step-actions {
		gap: var(--cc-space-2);
		padding-block-start: var(--cc-space-2);
	}

	.step-actions button {
		flex: 1 1 0;
		padding-block: var(--cc-space-3);
	}

	.step-actions button[data-variant="danger"] {
		flex: 0 0 auto;
	}

	button[data-action="save-draft"]:disabled {
		cursor: default;
		opacity: 0.55;
	}

	/* After every plain `button` rule above, as a disabled state. */
	.steps button:disabled {
		cursor: default;
		opacity: 0.4;
	}
</style>
