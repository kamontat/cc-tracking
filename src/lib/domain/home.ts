import type { Owner } from "#lib/domain/owner"
import type {
	Card,
	CardLedger,
	CardPayment,
	LimitGroup,
	LocationRecord,
	PlainDate,
	PurchaseList,
} from "#lib/domain/types"

import { canPurchase } from "#lib/domain/card"
import { type CardListView, filterCards, type Sectioned, sectionCards } from "#lib/domain/cards-view"
import { closeDateOf, dueDateOf } from "#lib/domain/cycle"
import { compareDates, daysBetween } from "#lib/domain/date"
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

/** What *Ready to use* reads: the room data and the location records that say where purchases happen. */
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

/** The _Ready to use_ tab's view (RD-29): Cards' filter, the sort and the grouping. */
export type ReadyView = CardListView<ReadySort>

/** By place, most room first. */
export const DEFAULT_READY_VIEW: ReadyView = {
	q: "",
	locations: [],
	owners: [],
	sort: "room",
	dir: READY_DIRS.room,
	by: "place",
}

/** The `rows` that match the view (as on Cards), in its sort, sectioned as on Cards (`sectionCards`). */
export function readyResults(
	rows: ReadyRow[],
	groups: LimitGroup[],
	view: ReadyView,
	locationOrder: readonly string[],
	ownerOrder?: readonly Owner[],
): Sectioned<ReadyRow> {
	const matches = filterCards(sortReady(rows, view.sort, view.dir), (row) => row.card, groups, view)
	return sectionCards(view.by, matches, (row) => row.card, groups, locationOrder, ownerOrder)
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

const byDateThenId = (a: PurchaseList, b: PurchaseList): number => compareDates(a.date, b.date) || byId(a, b)

export function needsYou(data: RoomData, today: PlainDate, planned: CardPayment[] = []): NeedsItem[] {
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

	// Money at risk first (DD-62): overdue bills, late plans, waiting lists, plans in the next
	// three days, then drafts.
	return [
		...overdue,
		...late.map(plannedItem),
		...ofStatus("sent").map((list): NeedsItem => ({ kind: "waiting", list, total: listTotal(list) })),
		...soon.map(plannedItem),
		...ofStatus("draft").map((list): NeedsItem => ({ kind: "draft", list, total: listTotal(list) })),
	]
}
