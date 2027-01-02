import type { FeeProgress } from "#lib/domain/annual-fee"
import type { GroupRoom } from "#lib/domain/room"
import type { Card, CardLedger, LimitGroup, LocationRecord, PlainDate } from "#lib/domain/types"

import { feeBillDate, feeProgress, feeState } from "#lib/domain/annual-fee"
import { canPurchase } from "#lib/domain/card"
import { closeDateOf, dueDateOf } from "#lib/domain/cycle"
import { compareDates, today as todayOf } from "#lib/domain/date"
import { ledgerUrgency, nextBill } from "#lib/domain/ledger"
import { byGroupName } from "#lib/domain/list-view"
import { cardOwnerOf, DEFAULT_OWNERS, type Owner } from "#lib/domain/owner"
import { directed, type SortDir } from "#lib/domain/sort"
import { openPeriod } from "#lib/domain/statement"
import { getLocale } from "#lib/i18n/index"

/**
 * How the Cards page orders its cards, in each section; `card` (by id) is the default. `used` is
 * what the card itself owes now, less its credit, not its limit group's total. `fee` is the month
 * its annual fee is billed (`feeBillDate`), a card with no fee last whichever way it runs. `last4`
 * is the card's last four digits, lowest first.
 */
export type CardsSort = "card" | "room" | "name" | "close" | "due" | "used" | "fee" | "last4"

export const CARDS_SORTS: readonly CardsSort[] = ["card", "room", "name", "close", "due", "used", "fee", "last4"]

/**
 * Each Cards sort's own direction: by id, most room, A to Z, soonest close and due, most used,
 * soonest fee, lowest last four.
 */
export const CARDS_DIRS: Record<CardsSort, SortDir> = {
	card: "asc",
	room: "desc",
	name: "asc",
	close: "asc",
	due: "asc",
	used: "desc",
	fee: "asc",
	last4: "asc",
}

/**
 * How a card has been used; a card is in two at once. `current`: a purchase on its open statement;
 * `idle`: none there yet; `used`: a purchase on any statement, ever; `unused`: never one.
 */
export type CardsUsage = "current" | "idle" | "used" | "unused"

export const CARDS_USAGES: readonly CardsUsage[] = ["current", "idle", "used", "unused"]

/**
 * Where a card's balance stands; a card can be in more than one. `owes`: it owes now; `open`: its
 * open statement still has money left; `overdue`
 * and `soon`: its oldest unpaid bill is past due, or due within 7 days (`ledgerUrgency`, as on
 * _Owed_); `credit`: it holds credit.
 */
export type CardsState = "owes" | "open" | "overdue" | "soon" | "credit"

export const CARDS_STATES: readonly CardsState[] = ["owes", "open", "overdue", "soon", "credit"]

/** What a card can do now. `ready`: it can take a purchase (DR-12): unarchived, kept where purchases are taken. */
export type CardsStatus = "ready"

export const CARDS_STATUSES: readonly CardsStatus[] = ["ready"]

/**
 * Where a card's annual fee stands this fee year (DD-237): `met`, `pending` and `fixed` as
 * `feeState` has them, `none` for a card with no fee.
 */
export type CardsFee = "met" | "pending" | "fixed" | "none"

export const CARDS_FEES: readonly CardsFee[] = ["met", "pending", "fixed", "none"]

/**
 * What narrows any list of cards (Cards and Home's _Owed_, RD-29): the search,
 * the places and the account holders. An empty list means "any".
 */
export type CardFilter = {
	q: string
	locations: string[]
	owners: Owner[]
}

/**
 * What narrows the Cards page: Cards' search, places and holders, how a card was used, its
 * balance, its status and its annual fee (any of each).
 */
export type CardsFilter = CardFilter & {
	/** Limit groups' ids (DD-257): a card in any of them; none is every group. */
	groups: string[]
	usage: CardsUsage[]
	states: CardsState[]
	status: CardsStatus[]
	fee: CardsFee[]
}

/** What the Cards page sections its cards by: place (the default), account holder, limit group, or not at all. */
export type CardsGroup = "place" | "holder" | "limit" | "none"

export const CARDS_GROUPS: readonly CardsGroup[] = ["place", "holder", "limit", "none"]

/** A list of cards' view: its filter, its sort (`F`) and which way, and its grouping. */
export type CardListView<F extends string> = CardFilter & { sort: F; dir: SortDir; by: CardsGroup }

export type CardsView = CardsFilter & CardListView<CardsSort>

export const DEFAULT_CARDS_VIEW: CardsView = {
	q: "",
	locations: [],
	owners: [],
	groups: [],
	usage: [],
	states: [],
	status: [],
	fee: [],
	sort: "card",
	dir: "asc",
	by: "place",
}

/**
 * Each group's room, computed once per load with `groupRoom` and keyed by group id. A card
 * whose group is unknown has no entry, and reads as no room.
 */
export type CardsRooms = Map<string, GroupRoom>

/** The share of a group's limit in use from `used + held` (DD-96), rounded, never below 0. */
export function usedPct(room: GroupRoom): number {
	const { limit } = room.group
	if (limit <= 0) return 0
	return Math.max(0, Math.round(((room.used + room.held) / limit) * 100))
}

/** The percentage a row or hero shows; `null` for a card with no group. */
export function cardUsePct(room: GroupRoom | null | undefined): number | null {
	return room ? usedPct(room) : null
}

/** True when the query (trimmed, any case) is in the card's id, name, last 4 or comment. */
function matchesQuery(card: Card, query: string): boolean {
	const q = query.trim().toLowerCase()
	if (q === "") return true
	return [card.id, card.name, card.last4, card.comment ?? ""].some((v) => v.toLowerCase().includes(q))
}

export function matchesCard(card: Card, group: LimitGroup | null, filter: CardFilter): boolean {
	if (filter.locations.length > 0 && !filter.locations.includes(card.location)) return false
	if (filter.owners.length > 0) {
		const owner = cardOwnerOf(card, group)
		if (!owner || !filter.owners.includes(owner)) return false
	}
	return matchesQuery(card, filter.q)
}

/**
 * One section of a list of cards: a place, an account holder, or a limit group. `T` is what the
 * list draws per card (a card, an owed or ready row).
 */
export type CardSection<T> =
	| { key: `place:${string}`; kind: "place"; location: string; cards: T[] }
	| { key: `holder:${string}`; kind: "holder"; owner: Owner; cards: T[] }
	| { key: `limit:${string}`; kind: "limit"; group: LimitGroup; cards: T[] }

export type CardsSection = CardSection<Card>

/** A list of cards, sectioned by its grouping, or flat when it is `none`. */
export type Sectioned<T> = {
	/** The sections in order, empty ones left out; null when the view is not grouped (`none`). */
	sections: CardSection<T>[] | null
	/** Every item in one list; set when the view is not grouped. */
	flat: T[] | null
	/** How many items in all. */
	count: number
}

/** The unarchived matches, sectioned or flat (`count` counts them), then the archived ones. */
export type CardsResults = Sectioned<Card> & {
	/** Archived matches, flat, same sort. */
	archived: Card[]
}

const byId = (a: Card, b: Card): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Dates shown on a Cards tile; preserved ledger dates take precedence over the cycle. */
export function cardOpenDates(card: Card, today: PlainDate, ledger?: CardLedger) {
	const kept = ledger?.statements.find((s) => s.open)
	const period = openPeriod(card, today)
	return {
		closeDate: kept?.closeDate ?? closeDateOf(card.cycle, period),
		dueDate: kept?.dueDate ?? dueDateOf(card.cycle, period),
	}
}

/**
 * The dates a Cards tile shows (DD-217): the statement still to pay, the oldest closed one that
 * still owes money (`nextBill`), past its due date too; once it is paid off, or there is none,
 * the open period's (`cardOpenDates`).
 */
export function cardShownDates(card: Card, today: PlainDate, ledger?: CardLedger) {
	const bill = ledger ? nextBill(ledger, today) : null
	return bill ? { closeDate: bill.closeDate, dueDate: bill.dueDate } : cardOpenDates(card, today, ledger)
}

/**
 * The card's progress on its annual fee waiver (`feeProgress`), counted from the purchases its
 * ledger holds: every stored purchase lands in one of its statements. Null for a card with no fee.
 */
export function cardFeeProgress(card: Card, ledger: CardLedger | undefined, today: PlainDate): FeeProgress | null {
	if (!card.annualFee) return null
	return feeProgress(card, ledger?.statements.flatMap((s) => s.purchases) ?? [], today)
}

/** The card's `CardsFee`: its fee's state today, or `none` for a card with no fee. */
export const cardFee = (card: Card, ledger: CardLedger | undefined, today: PlainDate): CardsFee =>
	feeState(cardFeeProgress(card, ledger, today)) ?? "none"

/** The sort's key, ascending; `cardsResults` runs it in the view's direction, ties by id. */
function sortKey(
	sort: CardsSort,
	rooms: CardsRooms,
	today: PlainDate,
	ledgers: ReadonlyMap<string, CardLedger>,
): (a: Card, b: Card) => number {
	const roomOf = (c: Card): number => (c.limitGroupId ? rooms.get(c.limitGroupId)?.room : undefined) ?? 0
	const usedOf = (c: Card): number => {
		const ledger = ledgers.get(c.id)
		return ledger ? ledger.owed - ledger.credit : 0
	}
	switch (sort) {
		case "room":
			return (a, b) => roomOf(a) - roomOf(b)
		case "name":
			return (a, b) => a.name.localeCompare(b.name, getLocale())
		case "used":
			return (a, b) => usedOf(a) - usedOf(b)
		case "last4":
			// Digits, so code-unit order (DD-30).
			return (a, b) => (a.last4 < b.last4 ? -1 : a.last4 > b.last4 ? 1 : 0)
		case "fee": {
			// A card with no fee ties here; `cardsResults` puts it last first.
			const billOf = (c: Card) => {
				const progress = cardFeeProgress(c, ledgers.get(c.id), today)
				return progress ? feeBillDate(progress) : null
			}
			return (a, b) => {
				const x = billOf(a)
				const y = billOf(b)
				return x && y ? compareDates(x, y) : 0
			}
		}
		case "close":
		case "due": {
			// Soonest to close: the next close. Soonest due: the due date the tile shows (DD-217).
			const dateOf =
				sort === "close"
					? (c: Card) => cardOpenDates(c, today, ledgers.get(c.id)).closeDate
					: (c: Card) => cardShownDates(c, today, ledgers.get(c.id)).dueDate
			return (a, b) => compareDates(dateOf(a), dateOf(b))
		}
		default:
			return () => 0
	}
}

/** The stored group a card draws on, or null for none or one that no longer exists. */
const groupIn = (groupById: ReadonlyMap<string, LimitGroup>, card: Card): LimitGroup | null =>
	card.limitGroupId ? (groupById.get(card.limitGroupId) ?? null) : null

/**
 * `items` (already in order; `cardOf` reads each one's card) in sections by `by`, each section
 * keeping that order: places in `locationOrder` (a card kept elsewhere is left out), holders in
 * `ownerOrder` (the stored owners A to Z by name; the starting three when not given) then any
 * other holder by id, limit groups A to Z (`byGroupName`); or flat for `none`.
 */
export function sectionCards<T>(
	by: CardsGroup,
	items: T[],
	cardOf: (item: T) => Card,
	groups: LimitGroup[],
	locationOrder: readonly string[],
	ownerOrder: readonly Owner[] = DEFAULT_OWNERS.map((owner) => owner.id),
): Sectioned<T> {
	if (by === "none") return { sections: null, flat: items, count: items.length }
	const groupById = new Map(groups.map((g) => [g.id, g]))
	const groupOf = (item: T) => groupIn(groupById, cardOf(item))
	let sections: CardSection<T>[]
	if (by === "place") {
		sections = locationOrder.map((location) => ({
			key: `place:${location}` as const,
			kind: "place" as const,
			location,
			cards: items.filter((item) => cardOf(item).location === location),
		}))
	} else if (by === "holder") {
		const holderOf = (item: T) => cardOwnerOf(cardOf(item), groupOf(item))
		const others = items.map(holderOf).filter((owner): owner is Owner => owner !== null && !ownerOrder.includes(owner))
		sections = [...ownerOrder, ...new Set(others.toSorted())].map((owner) => ({
			key: `holder:${owner}` as const,
			kind: "holder" as const,
			owner,
			cards: items.filter((item) => holderOf(item) === owner),
		}))
	} else {
		sections = [...groups].sort(byGroupName).map((group) => ({
			key: `limit:${group.id}` as const,
			kind: "limit" as const,
			group,
			cards: items.filter((item) => groupOf(item)?.id === group.id),
		}))
	}
	sections = sections.filter((s) => s.cards.length > 0)
	return { sections, flat: null, count: sections.reduce((n, s) => n + s.cards.length, 0) }
}

/**
 * The `items` whose card matches `filter` (Cards' search, places and holders), in their order. A
 * card in no stored limit group is invalid data (RD-27): left out, like one kept at no stored place.
 */
export function filterCards<T>(items: T[], cardOf: (item: T) => Card, groups: LimitGroup[], filter: CardFilter): T[] {
	const groupById = new Map(groups.map((g) => [g.id, g]))
	return items.filter((item) => {
		const group = groupIn(groupById, cardOf(item))
		return group !== null && matchesCard(cardOf(item), group, filter)
	})
}

/**
 * The card's two `CardsUsage`s: `current` or `idle` by whether its open statement holds a purchase,
 * then `used` or `unused` by whether any statement does, paid off or not.
 */
export function usagesOf(ledger?: CardLedger): CardsUsage[] {
	const statements = ledger?.statements ?? []
	const current = statements.some((s) => s.open && s.purchases.length > 0)
	const used = statements.some((s) => s.purchases.length > 0)
	return [current ? "current" : "idle", used ? "used" : "unused"]
}

/** Every `CardsState` the card's ledger is in today, in `CARDS_STATES`' order; none without a ledger. */
export function cardStates(ledger: CardLedger | undefined, today: PlainDate): CardsState[] {
	if (!ledger) return []
	const bill = nextBill(ledger, today)
	const urgency = bill ? ledgerUrgency(bill, today) : null
	return CARDS_STATES.filter((state) => {
		if (state === "owes") return ledger.owed > 0
		if (state === "open") return ledger.statements.some((s) => s.open && s.remaining > 0)
		if (state === "credit") return ledger.credit > 0
		return urgency === state
	})
}

export function cardsResults(
	cards: Card[],
	groups: LimitGroup[],
	rooms: CardsRooms,
	view: CardsView,
	locationOrder: readonly string[],
	today: PlainDate = todayOf(new Date()),
	ledgers: ReadonlyMap<string, CardLedger> = new Map(),
	ownerOrder?: readonly Owner[],
	locations: LocationRecord[] = [],
): CardsResults {
	// A card in no stored group is invalid data (RD-27): left out, like one kept at no stored place.
	const matches = filterCards(cards, (c) => c, groups, view).filter((c) => {
		const ledger = ledgers.get(c.id)
		if (view.groups.length > 0 && !view.groups.includes(c.limitGroupId ?? "")) return false
		if (view.status.includes("ready") && (c.archived || !canPurchase(c, locations))) return false
		if (view.usage.length > 0 && !usagesOf(ledger).some((usage) => view.usage.includes(usage))) return false
		if (view.fee.length > 0 && !view.fee.includes(cardFee(c, ledger, today))) return false
		return view.states.length === 0 || cardStates(ledger, today).some((state) => view.states.includes(state))
	})
	const sorted = directed(sortKey(view.sort, rooms, today, ledgers), view.dir, byId)
	// By fee, a card with no fee goes last whichever way the sort runs.
	const noFeeLast = (a: Card, b: Card): number => Number(!a.annualFee) - Number(!b.annualFee)
	const compare = view.sort === "fee" ? (a: Card, b: Card) => noFeeLast(a, b) || sorted(a, b) : sorted
	const archived = matches.filter((c) => c.archived).sort(compare)
	const live = matches.filter((c) => !c.archived).sort(compare)
	return { ...sectionCards(view.by, live, (c) => c, groups, locationOrder, ownerOrder), archived }
}

export type GroupPanel = {
	group: LimitGroup
	room: number
	limit: number
	usedPct: number
	cardIds: string[]
	/** Its cards by id, each with its own use of the limit (`cardUse`, DD-255). */
	cards: { card: Card; used: number }[]
	full: boolean
}

/**
 * One panel per group, A to Z by name (`byGroupName`), with its cards (archived included) by id,
 * each with its use from `uses` (`cardUse`; none counts as 0).
 */
export function groupPanels(
	groups: LimitGroup[],
	cards: Card[],
	rooms: CardsRooms,
	uses: ReadonlyMap<string, number> = new Map(),
): GroupPanel[] {
	return [...groups].sort(byGroupName).map((group) => {
		const r = rooms.get(group.id)
		const pct = r ? usedPct(r) : 0
		const members = cards.filter((c) => c.limitGroupId === group.id).sort(byId)
		return {
			group,
			room: r ? r.room : group.limit,
			limit: group.limit,
			usedPct: pct,
			cardIds: members.map((c) => c.id),
			cards: members.map((card) => ({ card, used: uses.get(card.id) ?? 0 })),
			full: pct >= 80,
		}
	})
}
