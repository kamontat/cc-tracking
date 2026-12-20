import type { AnnualFee, Card, Period, PlainDate, Purchase } from "#lib/domain/types"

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

/** Shop names trimmed, blanks dropped, and a repeat (any case) dropped, keeping the first spelling. */
export function normalizeMerchants(names: readonly string[]): string[] {
	const kept: string[] = []
	for (const raw of names) {
		const name = raw.trim()
		if (name && !kept.some((other) => sameMerchant(other, name))) kept.push(name)
	}
	return kept
}

/** The shops a card's waiver names, in its order; none when it has no merchant condition. */
export const merchantsOf = (card: Card | null | undefined): string[] => card?.annualFee?.waive?.merchants ?? []

/** Whether `merchant` is one of the card's waiver shops. */
export const isFeeMerchant = (card: Card, merchant: string | undefined): boolean =>
	merchant !== undefined && merchantsOf(card).some((name) => sameMerchant(name, merchant))

export type FeeCount = { done: number; need: number; met: boolean }

/** How far a card has come towards waiving its fee this fee year. */
export type FeeProgress = {
	fee: AnnualFee
	year: FeeYear
	/** Days from today to the year's last day; 0 once it has ended (`billing`). */
	daysLeft: number
	/** Present while the waiver counts purchases. */
	times?: FeeCount
	/** Present while the waiver counts satang spent. */
	spend?: FeeCount
	/** Present while the waiver names shops: those bought at this year, in the waiver's spelling. */
	merchants?: { names: string[]; used: string[]; met: boolean }
	/** Whether the fee can be waived at all. */
	waivable: boolean
	/** Whether the waiver's conditions are met (all or any, by its `match`); false when not waivable. */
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
	const mine = purchases.filter(
		(p) => p.cardId === card.id && compareDates(p.date, year.from) >= 0 && compareDates(p.date, year.to) <= 0,
	)
	const waive = fee.waive
	if (!waive) return { fee, year, daysLeft, waivable: false, met: false }

	const progress: FeeProgress = { fee, year, daysLeft, waivable: true, met: false }
	const results: boolean[] = []
	if (waive.times !== undefined) {
		const done = mine.length
		progress.times = { done, need: waive.times, met: done >= waive.times }
		results.push(progress.times.met)
	}
	if (waive.spend !== undefined) {
		const done = mine.reduce((sum, p) => sum + p.amount, 0)
		progress.spend = { done, need: waive.spend, met: done >= waive.spend }
		results.push(progress.spend.met)
	}
	if (waive.merchants !== undefined) {
		const names = waive.merchants
		const used = names.filter((name) => mine.some((p) => p.merchant !== undefined && sameMerchant(p.merchant, name)))
		progress.merchants = { names, used, met: used.length > 0 }
		results.push(progress.merchants.met)
	}
	progress.met = results.length > 0 && (waive.match === "any" ? results.some(Boolean) : results.every(Boolean))
	return progress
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
