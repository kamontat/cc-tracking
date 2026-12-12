import type { Card, CardPayment, LimitGroup, Period, PlainDate, Purchase } from "#lib/domain/types"

import { type CardFilter, filterCards } from "#lib/domain/cards-view"
import {
	addPeriods,
	compareDates,
	comparePeriods,
	daysInMonth,
	formatDate,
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

/** What the charts and the glance show: purchases, payments, or both. */
export type TrendsKind = "purchase" | "payment"

export const TRENDS_KINDS: readonly TrendsKind[] = ["purchase", "payment"]

/** The tab's view: Cards' search, places and holders, the range and what shows. */
export type TrendsView = CardFilter & { range: TrendsRange; shows: TrendsKind[] }

export const DEFAULT_TRENDS_VIEW: TrendsView = {
	q: "",
	locations: [],
	owners: [],
	range: 12,
	shows: ["purchase", "payment"],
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

/** The months `view` shows, oldest first, for the cards it matches (RD-27: a card in no stored group is left out). */
export function trendsMonths(
	input: TrendsInput,
	view: CardFilter & { range: number | "all" },
	today: PlainDate,
): TrendsMonth[] {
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
		from: months[0]?.start ?? "",
		to: months.at(-1)?.end ?? "",
	}
}
