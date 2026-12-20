import type { AnnualFee, Card, FeeRule, Period, PlainDate, Purchase } from "#lib/domain/types"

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
 * A card's fee year (DD-235): the 12 calendar months before the month the bank bills the fee.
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
export const sameMerchant = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The shops a card's waiver rules name, once each (any case), in rule order; none without. */
export function merchantsOf(card: Card | null | undefined): string[] {
	const kept: string[] = []
	for (const rule of card?.annualFee?.waive?.rules ?? []) {
		const shop = rule.shop?.trim()
		if (shop && !kept.some((other) => sameMerchant(other, shop))) kept.push(shop)
	}
	return kept
}

/** Whether `merchant` is one of the card's waiver shops. */
export const isFeeMerchant = (card: Card, merchant: string | undefined): boolean =>
	merchant !== undefined && merchantsOf(card).some((name) => sameMerchant(name, merchant))

/** How many of `purchases` a rule counts (at its shop, of at least its minimum), and their total. */
export function ruleCounts(rule: FeeRule, purchases: readonly Purchase[]): { count: number; total: number } {
	let count = 0
	let total = 0
	for (const p of purchases) {
		if (rule.shop !== undefined && (p.merchant === undefined || !sameMerchant(p.merchant, rule.shop))) continue
		if (rule.minEach !== undefined && p.amount < rule.minEach) continue
		count++
		total += p.amount
	}
	return { count, total }
}

/** One rule's progress: what it counts, how far towards its target (`done`), and whether it is reached. */
export type RuleProgress = { rule: FeeRule; count: number; total: number; done: number; met: boolean }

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
	const waive = fee.waive
	if (!waive || waive.rules.length === 0) return { fee, year, daysLeft, rules: [], waivable: false, met: false }
	const mine = purchases.filter(
		(p) => p.cardId === card.id && compareDates(p.date, year.from) >= 0 && compareDates(p.date, year.to) <= 0,
	)
	const rules = waive.rules.map((rule): RuleProgress => {
		const { count, total } = ruleCounts(rule, mine)
		const done = rule.goal === "times" ? count : total
		return { rule, count, total, done, met: done >= rule.target }
	})
	const met = waive.match === "any" ? rules.some((r) => r.met) : rules.every((r) => r.met)
	return { fee, year, daysLeft, rules, waivable: true, met }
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

/** Days before the fee year ends when a pending waiver is called out (Home's _Needs you_, DD-235). */
export const FEE_SOON_DAYS = 60

/** Whether a waiver still to meet ends within `FEE_SOON_DAYS`, or has just ended unmet. */
export const feeNeedsAttention = (progress: FeeProgress | null): boolean =>
	!!progress?.waivable && !progress.met && progress.daysLeft <= FEE_SOON_DAYS

/** The date the fee is billed on, for sorting: the first of its bill month. */
export const feeBillDate = (progress: FeeProgress): PlainDate => `${progress.year.billMonth}-01`
