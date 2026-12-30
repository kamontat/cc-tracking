import type { Card, CardPayment, LimitGroup, Period, PlainDate, Purchase } from "#lib/domain/types"

import { type CardFilter, filterCards } from "#lib/domain/cards-view"
import {
	addPeriods,
	compareDates,
	comparePeriods,
	daysInMonth,
	formatDate,
	parseDate,
	periodOf,
	periodParts,
} from "#lib/domain/date"
import { sumAmounts } from "#lib/domain/money"

/**
 * Transactions' _Trends_ tab (DD-232, an experiment): month by month, what was bought on the cards,
 * what was paid off them, and what they owed at each month's end. Only paid payments count:
 * a planned one has not moved any money. Nothing dated after today counts yet.
 */

/** How many months the tab shows, this one last, or every month since the first with money in it. */
export type TrendsRange = 3 | 6 | 12 | "all"

export const TRENDS_RANGES: readonly TrendsRange[] = [3, 6, 12, "all"]

/** The two kinds of money a month moves: what was bought, and what was paid off. */
export type TrendsKind = "purchase" | "payment"

export const TRENDS_KINDS: readonly TrendsKind[] = ["purchase", "payment"]

/** The tab's view: Cards' search, places and holders, and the range. */
export type TrendsView = CardFilter & { range: TrendsRange }

export const DEFAULT_TRENDS_VIEW: TrendsView = {
	q: "",
	locations: [],
	owners: [],
	range: 12,
}

/** What one card did in a month, and what it owed at the month's end. Satang. */
export type TrendsCard = {
	card: Card
	purchases: number
	payments: number
	purchaseCount: number
	paymentCount: number
	/** Purchases less payments up to the month's end, all time; below zero is credit. */
	owed: number
}

/** One month, in satang. */
export type TrendsMonth = {
	period: Period
	start: PlainDate
	/** The month's last day, or today for this month. */
	end: PlainDate
	purchases: number
	payments: number
	purchaseCount: number
	paymentCount: number
	/** What the cards owed at `end`: every purchase less every paid payment up to it. */
	owed: number
	/** The cards with a purchase or a payment in the month, by id. */
	cards: TrendsCard[]
	/** Every card the view matches, by id, moved or not: what each owed at `end`. */
	lines: TrendsCard[]
}

export type TrendsInput = {
	cards: Card[]
	groups: LimitGroup[]
	purchases: Purchase[]
	payments: CardPayment[]
}

const byId = (a: Card, b: Card): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const monthStart = (period: Period): PlainDate => {
	const { year, month } = periodParts(period)
	return formatDate(year, month, 1)
}

const monthEnd = (period: Period, today: PlainDate): PlainDate => {
	const { year, month } = periodParts(period)
	const last = formatDate(year, month, daysInMonth(year, month))
	return compareDates(last, today) > 0 ? today : last
}

type Move = { cardId: string; date: PlainDate; amount: number; kind: TrendsKind }

type RangeView = CardFilter & { range: number | "all" }

/**
 * The cards `view` matches (RD-27: a card in no stored group is left out), their money up to
 * today, and the first and last month the range shows.
 */
function scope(input: TrendsInput, view: RangeView, today: PlainDate) {
	const cards = filterCards(input.cards, (card) => card, input.groups, view).sort(byId)
	const ids = new Set(cards.map((card) => card.id))
	const moves: Move[] = [
		...input.purchases.map((p) => ({ cardId: p.cardId, date: p.date, amount: p.amount, kind: "purchase" as const })),
		...input.payments
			.filter((p) => p.status === "paid")
			.map((p) => ({ cardId: p.cardId, date: p.date, amount: p.amount, kind: "payment" as const })),
	].filter((move) => ids.has(move.cardId) && compareDates(move.date, today) <= 0)

	const last = periodOf(today)
	const earliest = moves.reduce<Period>((first, move) => {
		const period = periodOf(move.date)
		return comparePeriods(period, first) < 0 ? period : first
	}, last)
	const first = view.range === "all" ? earliest : addPeriods(last, 1 - view.range)
	return { cards, moves, first, last }
}

/** The months `view` shows, oldest first, for the cards it matches. */
export function trendsMonths(input: TrendsInput, view: RangeView, today: PlainDate): TrendsMonth[] {
	const { cards, moves, first, last } = scope(input, view, today)
	const months: TrendsMonth[] = []
	for (let period = first; comparePeriods(period, last) <= 0; period = addPeriods(period, 1)) {
		const start = monthStart(period)
		const end = monthEnd(period, today)
		const lines = cards.map((card): TrendsCard => {
			const mine = moves.filter((m) => m.cardId === card.id && compareDates(m.date, end) <= 0)
			const inMonth = mine.filter((m) => compareDates(m.date, start) >= 0)
			const bought = inMonth.filter((m) => m.kind === "purchase")
			const paidOff = inMonth.filter((m) => m.kind === "payment")
			return {
				card,
				purchases: sumAmounts(bought.map((m) => m.amount)),
				payments: sumAmounts(paidOff.map((m) => m.amount)),
				purchaseCount: bought.length,
				paymentCount: paidOff.length,
				owed: sumAmounts(mine.map((m) => (m.kind === "purchase" ? m.amount : -m.amount))),
			}
		})
		months.push({
			period,
			start,
			end,
			purchases: sumAmounts(lines.map((l) => l.purchases)),
			payments: sumAmounts(lines.map((l) => l.payments)),
			purchaseCount: lines.reduce((n, l) => n + l.purchaseCount, 0),
			paymentCount: lines.reduce((n, l) => n + l.paymentCount, 0),
			owed: sumAmounts(lines.map((l) => l.owed)),
			cards: lines.filter((l) => l.purchaseCount + l.paymentCount > 0),
			lines,
		})
	}
	return months
}

/** The months added up, in satang: the glance's figures. */
export type TrendsTotals = {
	purchases: number
	payments: number
	purchaseCount: number
	paymentCount: number
	/** Purchases less payments: how much what is owed moved over the months. */
	net: number
	/** What the cards owe at the last month's end (today). */
	owed: number
	/** What the cards owed before the first month began. */
	owedStart: number
	/** Payments as a share of purchases (1 is all of it, above 1 paid ahead); null with no purchases. */
	paidShare: number | null
	from: PlainDate
	to: PlainDate
}

export function trendsTotals(months: TrendsMonth[]): TrendsTotals {
	const purchases = sumAmounts(months.map((m) => m.purchases))
	const payments = sumAmounts(months.map((m) => m.payments))
	return {
		purchases,
		payments,
		purchaseCount: months.reduce((n, m) => n + m.purchaseCount, 0),
		paymentCount: months.reduce((n, m) => n + m.paymentCount, 0),
		net: purchases - payments,
		owed: months.at(-1)?.owed ?? 0,
		owedStart: owedAtStart(months),
		paidShare: purchases > 0 ? payments / purchases : null,
		from: months[0]?.start ?? "",
		to: months.at(-1)?.end ?? "",
	}
}

/** What the cards owed before the first month began: its end less what moved in it. */
const owedAtStart = (months: TrendsMonth[]): number => {
	const first = months[0]
	return first ? first.owed - first.purchases + first.payments : 0
}

const average = (values: number[]): number | null =>
	values.length > 0 ? Math.round(sumAmounts(values) / values.length) : null

/** The last month (this one), beside the average purchases and payments of the months before it. */
export function trendsPace(months: TrendsMonth[]): {
	current: TrendsMonth | null
	purchases: number | null
	payments: number | null
} {
	const before = months.slice(0, -1)
	return {
		current: months.at(-1) ?? null,
		purchases: average(before.map((m) => m.purchases)),
		payments: average(before.map((m) => m.payments)),
	}
}

/** One limit group's purchases over the months, and its share of them all (0 to 1). */
export type TrendsGroupShare = { group: LimitGroup; amount: number; share: number }

/** The months' purchases by limit group, largest first; a group that bought nothing is left out. */
export function trendsByGroup(months: TrendsMonth[], groups: LimitGroup[]): TrendsGroupShare[] {
	const sums = new Map<string, number>()
	for (const month of months)
		for (const line of month.cards) {
			const id = line.card.limitGroupId ?? ""
			sums.set(id, (sums.get(id) ?? 0) + line.purchases)
		}
	const total = sumAmounts([...sums.values()])
	return groups
		.map((group) => ({ group, amount: sums.get(group.id) ?? 0 }))
		.filter((g) => g.amount > 0)
		.sort((a, b) => b.amount - a.amount || (a.group.name < b.group.name ? -1 : 1))
		.map((g) => ({ ...g, share: g.amount / total }))
}

/** One card over the months: what it bought and paid, what it owes now, and its purchases month by month. */
export type TrendsCardRow = { card: Card; purchases: number; payments: number; owed: number; series: number[] }

/** A row per card that moved in the months or owes at their end, most bought first. */
export function trendsCardRows(months: TrendsMonth[]): TrendsCardRow[] {
	const last = months.at(-1)
	if (!last) return []
	return last.lines
		.map((line, index) => {
			const each = months.map((m) => m.lines[index] as TrendsCard)
			return {
				card: line.card,
				purchases: sumAmounts(each.map((l) => l.purchases)),
				payments: sumAmounts(each.map((l) => l.payments)),
				owed: line.owed,
				series: each.map((l) => l.purchases),
			}
		})
		.filter((row) => row.purchases > 0 || row.payments > 0 || row.owed !== 0)
		.sort((a, b) => b.purchases - a.purchases || (a.card.id < b.card.id ? -1 : 1))
}

/** What each card owes at the last month's end, largest first; none owed and credit are left out. */
export function trendsOwedByCard(months: TrendsMonth[]): TrendsCard[] {
	return (months.at(-1)?.lines ?? []).filter((l) => l.owed > 0).sort((a, b) => b.owed - a.owed)
}

/** The purchases in the range (its first month's start up to today), for the patterns. */
function rangePurchases(input: TrendsInput, view: RangeView, today: PlainDate): Move[] {
	const { moves, first } = scope(input, view, today)
	const start = monthStart(first)
	return moves.filter((m) => m.kind === "purchase" && compareDates(m.date, start) >= 0)
}

/** Purchases in the range by weekday, Monday first: seven sums in satang. */
export function trendsWeekdays(input: TrendsInput, view: RangeView, today: PlainDate): number[] {
	const sums = Array.from({ length: 7 }, () => 0)
	for (const move of rangePurchases(input, view, today)) {
		const { year, month, day } = parseDate(move.date)
		const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
		sums[weekday] = (sums[weekday] ?? 0) + move.amount
	}
	return sums
}

/** Purchases in the range by day of the month, the 1st first: 31 sums in satang. */
export function trendsMonthDays(input: TrendsInput, view: RangeView, today: PlainDate): number[] {
	const sums = Array.from({ length: 31 }, () => 0)
	for (const move of rangePurchases(input, view, today)) {
		const index = parseDate(move.date).day - 1
		sums[index] = (sums[index] ?? 0) + move.amount
	}
	return sums
}
