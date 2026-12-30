import type {
	Card,
	CardLedger,
	CardPayment,
	LimitGroup,
	LocationRecord,
	PlainDate,
	Purchase,
	PurchaseList,
} from "#lib/domain/types"

import { type FeeProgress, feeNeedsAttention, feeProgress } from "#lib/domain/annual-fee"
import { canPurchase } from "#lib/domain/card"
import { closeDateOf, dueDateOf } from "#lib/domain/cycle"
import { compareDates, today as dayOf, daysBetween } from "#lib/domain/date"
import { ledgerUrgency, nextBill, statementStart } from "#lib/domain/ledger"
import { plannedHorizon } from "#lib/domain/pay"
import { listTotal } from "#lib/domain/purchase-list"
import { cardUse, type GroupRoom, groupRoom } from "#lib/domain/room"
import { directed, type SortDir } from "#lib/domain/sort"
import { openPeriod } from "#lib/domain/statement"

export type RoomData = {
	cards: Card[]
	groups: LimitGroup[]
	ledgers: Map<string, CardLedger>
	lists: PurchaseList[]
}

/** What the ready cards (DR-12) are read from: the room data and the location records that say where purchases happen. */
export type ReadyData = RoomData & { locations: LocationRecord[] }

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Unarchived, kept where purchases are entered, and in a group that exists. */
export function isReady(card: Card, groups: LimitGroup[], locations: LocationRecord[]): boolean {
	return !card.archived && canPurchase(card, locations) && groups.some((g) => g.id === card.limitGroupId)
}

/** The card's group room, counting sent lists only; null when the group is missing. */
export function roomFor(card: Card, data: RoomData, exceptListId?: string): GroupRoom | null {
	const group = data.groups.find((g) => g.id === card.limitGroupId)
	if (!group) return null
	return groupRoom(group, data.cards, data.ledgers, data.lists, card.id, exceptListId)
}

/**
 * Satang a new purchase of `amount` goes over the card's group room (FR-19, DR-11): its own
 * overshoot, `amount - max(room, 0)`, never more than the purchase. Measured before it is saved;
 * 0 when it fits or the card draws on no group.
 */
export function overRoom(card: Card, data: RoomData, amount: number): number {
	const room = roomFor(card, data)
	if (!room) return 0
	return Math.max(0, amount - Math.max(room.room, 0))
}

export type ReadyRow = {
	card: Card
	room: GroupRoom
	closeDate: PlainDate
	dueDate: PlainDate
	overdue: boolean
	/**
	 * The due date of a closed bill still to pay whose due date is today or later, else null:
	 * between a statement's close and its due date, the date that matters next.
	 */
	billDue: PlainDate | null
	/** The credit the card holds (`CardLedger.credit`), in satang; 0 for none. */
	credit: number
	/** The card's own use of its group's limit, in satang (`cardUse`): its tile's rail. */
	used: number
}

export type ReadySort = "room" | "close" | "due"
export const READY_SORTS: readonly ReadySort[] = ["room", "close", "due"]

/** Each ready sort's own direction: most room, longest to close, latest due first. */
export const READY_DIRS: Record<ReadySort, SortDir> = { room: "desc", close: "desc", due: "desc" }

export function readyRows(data: ReadyData, today: PlainDate): ReadyRow[] {
	const rows: ReadyRow[] = []
	for (const card of data.cards) {
		if (!isReady(card, data.groups, data.locations)) continue
		const room = roomFor(card, data)
		if (!room) continue
		const period = openPeriod(card, today)
		const ledger = data.ledgers.get(card.id)
		const bill = ledger ? nextBill(ledger, today) : null
		rows.push({
			card,
			room,
			closeDate: closeDateOf(card.cycle, period),
			dueDate: dueDateOf(card.cycle, period),
			overdue: bill !== null && ledgerUrgency(bill, today) === "overdue",
			billDue: bill !== null && compareDates(bill.dueDate, today) >= 0 ? bill.dueDate : null,
			credit: ledger?.credit ?? 0,
			used: cardUse(card.id, data.ledgers, data.lists),
		})
	}
	return rows
}

/** A new array by room, close date or due date, run `dir` (the sort's own by default); ties by card id. */
export function sortReady(rows: ReadyRow[], sort: ReadySort, dir: SortDir = READY_DIRS[sort]): ReadyRow[] {
	const key = (a: ReadyRow, b: ReadyRow): number => {
		if (sort === "room") return a.room.room - b.room.room
		if (sort === "close") return compareDates(a.closeDate, b.closeDate)
		return compareDates(a.dueDate, b.dueDate)
	}
	return [...rows].sort(directed(key, dir, (a, b) => byId(a.card, b.card)))
}

export type NeedsItem =
	| { kind: "waiting"; list: PurchaseList; total: number }
	| {
			kind: "overdue"
			card: Card
			remaining: number
			/** The statement's total, what was billed. */
			billed: number
			/** The statement's first day: where its billing cycle line starts. */
			startDate: PlainDate
			/** The bill's statement close date, shown when its row opens. */
			closeDate: PlainDate
			dueDate: PlainDate
			days: number
	  }
	| { kind: "planned"; payment: CardPayment; card: Card | undefined }
	| { kind: "draft"; list: PurchaseList; total: number }
	/**
	 * An annual fee whose waiver is still to meet and ends soon (DD-237), or one in its bill month,
	 * not waived, still to log (DD-243).
	 */
	| { kind: "fee"; card: Card; progress: FeeProgress }
	/** A card whose record was last saved `STALE_CARD_DAYS` or more days ago (DD-259). */
	| {
			kind: "stale"
			card: Card
			/** The day it was last saved, in Bangkok. */
			updated: PlainDate
			/** Days from that day to today. */
			days: number
	  }
	/** No full copy saved for 7, 14 or 30 days or more, or never (DD-258). */
	| ({ kind: "backup"; lastExport: PlainDate | null } & ExportAge)

/** Days a card's record goes unsaved before _Needs you_ asks the reader to check it (DD-259). */
export const STALE_CARD_DAYS = 90

/** The Bangkok day a card was last saved; null for a card saved before stamps (DD-239) or an unreadable stamp. */
function savedDay(card: Card): PlainDate | null {
	if (!card.updatedAt) return null
	const at = new Date(card.updatedAt)
	return Number.isNaN(at.getTime()) ? null : dayOf(at)
}

/** The reminder steps, in days since the last full copy (DD-258). */
export const EXPORT_STEPS = [7, 14, 30] as const

export type ExportStep = (typeof EXPORT_STEPS)[number]

/** How old the last full copy is: its days (null for never) and the step it has reached. */
export type ExportAge = { days: number | null; step: ExportStep }

/** The step the last full copy on `last` has reached by `today`; null under 7 days. Never counts as the last step. */
export function exportAge(last: PlainDate | null, today: PlainDate): ExportAge | null {
	if (last === null) return { days: null, step: 30 }
	const days = daysBetween(last, today)
	let step: ExportStep | null = null
	for (const at of EXPORT_STEPS) if (days >= at) step = at
	return step === null ? null : { days, step }
}

const byDateThenId = (a: PurchaseList, b: PurchaseList): number => compareDates(a.date, b.date) || byId(a, b)

/**
 * Home's _Needs you_ items. `data.purchases` (the stored purchases) counts towards each card's
 * fee waiver; without them no purchase counts. `lastExport` is the day of the last full copy (null
 * for never, DD-258); left out, no export reminder is worked out.
 */
export function needsYou(
	data: RoomData & { purchases?: readonly Purchase[] },
	today: PlainDate,
	planned: CardPayment[] = [],
	lastExport?: PlainDate | null,
): NeedsItem[] {
	const ofStatus = (status: PurchaseList["status"]) => data.lists.filter((l) => l.status === status).sort(byDateThenId)

	const overdue: Extract<NeedsItem, { kind: "overdue" }>[] = []
	for (const card of data.cards) {
		if (card.archived) continue
		const ledger = data.ledgers.get(card.id)
		const bill = ledger ? nextBill(ledger, today) : null
		if (!ledger || !bill || ledgerUrgency(bill, today) !== "overdue") continue
		overdue.push({
			kind: "overdue",
			card,
			remaining: bill.remaining,
			billed: bill.total,
			startDate: statementStart(card, ledger.statements, bill.period),
			closeDate: bill.closeDate,
			dueDate: bill.dueDate,
			days: daysBetween(bill.dueDate, today),
		})
	}
	overdue.sort((a, b) => b.days - a.days || byId(a.card, b.card))

	const horizon = plannedHorizon(today)
	const plannedItem = (payment: CardPayment): NeedsItem => ({
		kind: "planned",
		payment,
		card: data.cards.find((c) => c.id === payment.cardId),
	})
	const dueSoon = planned
		.filter((p) => p.status === "planned" && compareDates(p.date, horizon) <= 0)
		.sort((a, b) => compareDates(a.date, b.date) || byId(a, b))
	const late = dueSoon.filter((p) => compareDates(p.date, today) <= 0)
	const soon = dueSoon.filter((p) => compareDates(p.date, today) > 0)

	const fees: Extract<NeedsItem, { kind: "fee" }>[] = []
	for (const card of data.cards) {
		if (card.archived) continue
		const progress = feeProgress(card, data.purchases ?? [], today)
		if (progress && feeNeedsAttention(progress)) fees.push({ kind: "fee", card, progress })
	}
	fees.sort((a, b) => compareDates(a.progress.year.to, b.progress.year.to) || byId(a.card, b.card))

	const stale: Extract<NeedsItem, { kind: "stale" }>[] = []
	for (const card of data.cards) {
		const updated = card.archived ? null : savedDay(card)
		if (updated === null) continue
		const days = daysBetween(updated, today)
		if (days >= STALE_CARD_DAYS) stale.push({ kind: "stale", card, updated, days })
	}
	stale.sort((a, b) => b.days - a.days || byId(a.card, b.card))

	// With no card stored there is nothing to lose yet.
	const age = lastExport === undefined || data.cards.length === 0 ? null : exportAge(lastExport, today)
	const backup: NeedsItem[] = age ? [{ kind: "backup", lastExport: lastExport ?? null, ...age }] : []

	// Money at risk first (DD-62): overdue bills, late plans, waiting lists, plans in the next
	// three days, drafts, annual fees still to waive (DD-237), cards not updated for a while
	// (DD-259), then an old export (DD-258).
	return [
		...overdue,
		...late.map(plannedItem),
		...ofStatus("sent").map((list): NeedsItem => ({ kind: "waiting", list, total: listTotal(list) })),
		...soon.map(plannedItem),
		...ofStatus("draft").map((list): NeedsItem => ({ kind: "draft", list, total: listTotal(list) })),
		...fees,
		...stale,
		...backup,
	]
}
