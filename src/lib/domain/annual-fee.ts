import type { AnnualFee, Card, FeeRule, Period, PlainDate, Purchase, Shop } from "#lib/domain/types"

import {
	addPeriods,
	compareDates,
	daysBetween,
	daysInMonth,
	formatDate,
	parseDate,
	periodParts,
} from "#lib/domain/date"

/**
 * A card's fee year (DD-237): the 12 calendar months before the month the bank bills the fee.
 * `billMonth` is the fee month on or after today's month; while today is in it (`billing`), the
 * year that decides it has just ended.
 */
export type FeeYear = {
	billMonth: Period
	from: PlainDate
	to: PlainDate
	billing: boolean
}

/** The fee year for a fee billed in `month` (1 to 12), as seen on `today`. */
export function feeYear(month: number, today: PlainDate): FeeYear {
	const { year, month: now } = parseDate(today)
	const billYear = now <= month ? year : year + 1
	const billMonth = `${String(billYear).padStart(4, "0")}-${String(month).padStart(2, "0")}`
	const start = periodParts(addPeriods(billMonth, -12))
	const end = periodParts(addPeriods(billMonth, -1))
	return {
		billMonth,
		from: formatDate(start.year, start.month, 1),
		to: formatDate(end.year, end.month, daysInMonth(end.year, end.month)),
		billing: now === month,
	}
}

/** Two shop names are one shop when they match trimmed, in any case. */
export const sameShopName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The shops a purchase on the card can pick (DD-238): its list while it has a fee; none without. */
export const shopsOf = (card: Card | null | undefined): Shop[] => (card?.annualFee ? (card.shops ?? []) : [])

/** The name of the card's shop `id`, fee or not; undefined when it has none by that id. */
export const shopName = (card: Card | null | undefined, id: string | undefined): string | undefined =>
	id === undefined ? undefined : card?.shops?.find((shop) => shop.id === id)?.name

/**
 * How many of `purchases` a rule counts (at its shop, of at least its minimum), and their total.
 * A logged fee (DD-243) never counts: the fee can't help waive itself.
 */
export function ruleCounts(rule: FeeRule, purchases: readonly Purchase[]): { count: number; total: number } {
	let count = 0
	let total = 0
	for (const p of purchases) {
		if (p.annualFee) continue
		if (rule.shopId !== undefined && p.shopId !== rule.shopId) continue
		if (rule.minEach !== undefined && p.amount < rule.minEach) continue
		count++
		total += p.amount
	}
	return { count, total }
}

/**
 * One rule's progress: what it counts, how far towards its target (`done`), and whether it is
 * reached; `shop` is the name of its shop, when it names one the card still lists.
 */
export type RuleProgress = { rule: FeeRule; count: number; total: number; done: number; met: boolean; shop?: string }

/** How far a card has come towards waiving its fee this fee year. */
export type FeeProgress = {
	fee: AnnualFee
	year: FeeYear
	/** Days from today to the year's last day; 0 once it has ended (`billing`). */
	daysLeft: number
	/** One per waiver rule, in its order; none when the fee can't be waived. */
	rules: RuleProgress[]
	/** Whether the fee can be waived at all. */
	waivable: boolean
	/** Whether the waiver's rules are met (all or any, by its `match`); false when not waivable. */
	met: boolean
	/** The fee logged as a purchase on the card in its bill month (DD-243), if it was. */
	logged?: Purchase
}

/**
 * The card's progress on its waiver, counted from its stored purchases dated in the fee year
 * (lists waiting for the spender count nothing); null for a card with no fee.
 */
export function feeProgress(card: Card, purchases: readonly Purchase[], today: PlainDate): FeeProgress | null {
	const fee = card.annualFee
	if (!fee) return null
	const year = feeYear(fee.month, today)
	const daysLeft = year.billing ? 0 : Math.max(0, daysBetween(today, year.to))
	const own = purchases.filter((p) => p.cardId === card.id)
	const logged = own.find((p) => p.annualFee && p.date.startsWith(`${year.billMonth}-`))
	const loggedPart = logged ? { logged } : {}
	const waive = fee.waive
	if (!waive || waive.rules.length === 0) {
		return { fee, year, daysLeft, rules: [], waivable: false, met: false, ...loggedPart }
	}
	const mine = own.filter((p) => compareDates(p.date, year.from) >= 0 && compareDates(p.date, year.to) <= 0)
	const rules = waive.rules.map((rule): RuleProgress => {
		const { count, total } = ruleCounts(rule, mine)
		const done = rule.goal === "times" ? count : total
		const shop = shopName(card, rule.shopId)
		return { rule, count, total, done, met: done >= rule.target, ...(shop ? { shop } : {}) }
	})
	const met = waive.match === "any" ? rules.some((r) => r.met) : rules.every((r) => r.met)
	return { fee, year, daysLeft, rules, waivable: true, met, ...loggedPart }
}

/**
 * Where a card's fee stands: `met` (waived this year), `pending` (waivable, not yet met), `fixed`
 * (can't be waived); null for a card with no fee.
 */
export type FeeState = "met" | "pending" | "fixed"

export const FEE_STATES: readonly FeeState[] = ["met", "pending", "fixed"]

export function feeState(progress: FeeProgress | null): FeeState | null {
	if (!progress) return null
	if (!progress.waivable) return "fixed"
	return progress.met ? "met" : "pending"
}

/** Days before the fee year ends when a pending waiver is called out (Home's _Needs you_, DD-237). */
export const FEE_SOON_DAYS = 60

/**
 * Whether the fee can be logged as a purchase now (DD-243): in its bill month, not waived, and
 * not logged yet.
 */
export const canLogFee = (progress: FeeProgress | null): boolean =>
	!!progress?.year.billing && !progress.met && !progress.logged

/**
 * Whether Home calls the fee out: a waiver still to meet that ends within `FEE_SOON_DAYS`, or a
 * fee to log in its bill month (`canLogFee`). Once logged, it is dealt with.
 */
export const feeNeedsAttention = (progress: FeeProgress | null): boolean =>
	canLogFee(progress) ||
	(!!progress?.waivable && !progress.met && !progress.year.billing && progress.daysLeft <= FEE_SOON_DAYS)

/** The date the fee is billed on, for sorting: the first of its bill month. */
export const feeBillDate = (progress: FeeProgress): PlainDate => `${progress.year.billMonth}-01`
