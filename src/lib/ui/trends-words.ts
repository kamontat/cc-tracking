import type { TrendsMonth, TrendsRange, TrendsTotals } from "#lib/domain/trends"

import { dayMonth, shortMonth } from "#lib/domain/date"
import { formatAmount, formatCompact } from "#lib/domain/money"
import { trendsPace } from "#lib/domain/trends"
import { getLocale, t } from "#lib/i18n/index"

/** The range in a few words, for a tile's label: _12 months_, or _Everything_. */
export const trendsRangeName = (range: TrendsRange): string =>
	range === "all" ? t("trends.range.all") : t("trends.range.months", { count: range })

/** One of the dashboard's stat tiles (DD-232): a figure, a short note under it, and its trend. */
export type TrendsStat = {
	/** Names the tile for tests and styles (`data-field`), never translated. */
	field: "spent" | "paid" | "owed" | "total"
	label: string
	value: string
	/** A few words under the figure; empty when there is nothing to compare with. */
	note: string
	/** The arrow beside the note. */
	dir: "up" | "down" | null
	/** Something to watch, or good news; null for neither. */
	tone: "warn" | "good" | null
	/** The line under the tile, a value a month, oldest first. */
	series: number[]
	/** Whose colour the line wears. */
	kind: "purchase" | "payment" | "owed"
}

const count = (n: number) =>
	n === 1 ? t("trends.count.purchases.one") : t("trends.count.purchases.many", { count: n.toLocaleString("en-US") })

/** This month against the average of the months before it, in words and an arrow. */
const versus = (now: number, average: number | null): { note: string; dir: TrendsStat["dir"] } => {
	if (average === null || average === 0) return { note: "", dir: null }
	const pct = Math.round(((now - average) / average) * 100)
	if (pct === 0) return { note: t("trends.stat.same"), dir: null }
	return pct > 0
		? { note: t("trends.stat.above", { pct }), dir: "up" }
		: { note: t("trends.stat.below", { pct: -pct }), dir: "down" }
}

/**
 * The dashboard's stat tiles (DD-232), the key figures over its charts: what was spent and paid
 * this month against the average of the months before, what is owed now and how far it moved
 * since the range began, and what was spent over the range. More spending, or more owed, is the
 * warning tone; less of either is good news; payments take neither.
 */
export function trendsStats(months: TrendsMonth[], range: TrendsRange): TrendsStat[] {
	const locale = getLocale()
	const pace = trendsPace(months)
	const current = pace.current
	const when = current ? shortMonth(current.start, locale) : ""
	const spent = versus(current?.purchases ?? 0, pace.purchases)
	const paid = versus(current?.payments ?? 0, pace.payments)
	const owed = current?.owed ?? 0
	const first = months[0]
	const start = first ? first.owed - first.purchases + first.payments : 0
	const moved = owed - start
	const since = first ? dayMonth(first.start, locale) : ""
	let running = 0
	return [
		{
			field: "spent",
			label: t("trends.stat.spent", { when }),
			value: formatAmount(current?.purchases ?? 0),
			...spent,
			tone: spent.dir === "up" ? "warn" : spent.dir === "down" ? "good" : null,
			series: months.map((m) => m.purchases),
			kind: "purchase",
		},
		{
			field: "paid",
			label: t("trends.stat.paid", { when }),
			value: formatAmount(current?.payments ?? 0),
			...paid,
			tone: null,
			series: months.map((m) => m.payments),
			kind: "payment",
		},
		{
			field: "owed",
			label: t(owed < 0 ? "trends.stat.credit" : "trends.stat.owed"),
			value: formatAmount(Math.abs(owed)),
			note:
				moved === 0
					? t("trends.stat.flat", { date: since })
					: t(moved > 0 ? "trends.stat.up" : "trends.stat.down", {
							amount: formatAmount(Math.abs(moved)),
							date: since,
						}),
			dir: moved > 0 ? "up" : moved < 0 ? "down" : null,
			tone: moved > 0 ? "warn" : moved < 0 ? "good" : null,
			series: months.map((m) => m.owed),
			kind: "owed",
		},
		{
			field: "total",
			label: t("trends.stat.spent", { when: trendsRangeName(range) }),
			value: formatAmount(months.reduce((sum, m) => sum + m.purchases, 0)),
			note: count(months.reduce((n, m) => n + m.purchaseCount, 0)),
			dir: null,
			tone: null,
			series: months.map((m) => {
				running += m.purchases
				return running
			}),
			kind: "purchase",
		},
	]
}

/** The _Paid off_ gauge: payments as a share of purchases over the range, and both in short. */
export function trendsPaidOff(totals: TrendsTotals): { pct: number | null; text: string; note: string } {
	if (totals.paidShare === null) return { pct: null, text: "—", note: "" }
	return {
		pct: totals.paidShare,
		text: `${Math.round(totals.paidShare * 100)}%`,
		note: t("trends.paidOff.note", {
			paid: `฿${formatCompact(totals.payments)}`,
			bought: `฿${formatCompact(totals.purchases)}`,
		}),
	}
}

/** A chart's value axis: from `lo` to `hi`, both on a tick, with zero always in it. Satang. */
export type ChartScale = { lo: number; hi: number; ticks: number[] }

/** A step of 1, 2 or 5 times a power of ten, at least `raw`. */
const niceStep = (raw: number): number => {
	const power = 10 ** Math.floor(Math.log10(raw))
	for (const m of [1, 2, 5, 10]) if (m * power >= raw) return m * power
	return 10 * power
}

/** The axis for `values`: at most about four steps, round ones, from zero (or below it, for credit). */
export function chartScale(values: number[]): ChartScale {
	const min = Math.min(0, ...values)
	const max = Math.max(0, ...values)
	const step = max === min ? 100_000 : niceStep((max - min) / 4)
	const lo = Math.floor(min / step) * step
	const hi = Math.max(step, Math.ceil(max / step) * step)
	const ticks: number[] = []
	for (let v = lo; v <= hi; v += step) ticks.push(v)
	return { lo, hi, ticks }
}
