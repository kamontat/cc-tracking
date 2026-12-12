import type { TrendsRange, TrendsTotals, TrendsView } from "#lib/domain/trends"
import type { GlanceFigure } from "#lib/ui/glance"

import { formatAmount } from "#lib/domain/money"
import { getLocale, t } from "#lib/i18n/index"
import { rangeText } from "#lib/ui/glance"

/** The range in words: _Last 12 months_, or _Everything so far_. */
export const trendsRangeWords = (range: TrendsRange): string =>
	range === "all" ? t("trends.range.since") : t("trends.range.last", { count: range })

const count = (n: number, one: "trends.count.purchases.one" | "trends.count.payments.one") =>
	n === 1
		? t(one)
		: t(one === "trends.count.purchases.one" ? "trends.count.purchases.many" : "trends.count.payments.many", {
				count: n.toLocaleString("en-US"),
			})

/**
 * The _Trends_ tab's glance (the panel Cards and Transactions share, `GlancePanel`): the range as
 * its title and its dates as the aside, then what was bought and what was paid (each only while
 * _Shows_ has it), how much what is owed moved, and what is owed now (or the credit).
 */
export function trendsGlance(
	totals: TrendsTotals,
	view: TrendsView,
): { title: string; aside: string | undefined; figures: GlanceFigure[] } {
	const buys = view.shows.includes("purchase")
	const pays = view.shows.includes("payment")
	const net = totals.net
	const figures: GlanceFigure[] = [
		...(buys
			? [
					{
						field: "purchases",
						label: t("trends.glance.purchases"),
						text: formatAmount(totals.purchases),
						note: count(totals.purchaseCount, "trends.count.purchases.one"),
					},
				]
			: []),
		...(pays
			? [
					{
						field: "payments",
						label: t("trends.glance.payments"),
						text: formatAmount(totals.payments),
						note: count(totals.paymentCount, "trends.count.payments.one"),
					},
				]
			: []),
		{
			field: "net",
			label: t("trends.glance.net"),
			text: net > 0 ? `+${formatAmount(net)}` : formatAmount(net),
			note: t(net > 0 ? "trends.net.up" : net < 0 ? "trends.net.down" : "trends.net.flat"),
		},
		{
			field: "owed",
			label: t("trends.glance.owed"),
			text: formatAmount(Math.abs(totals.owed)),
			note: t(totals.owed < 0 ? "trends.owed.credit" : "trends.owed.today"),
		},
	]
	return {
		title: trendsRangeWords(view.range),
		aside: totals.from ? rangeText({ from: totals.from, to: totals.to }, getLocale()) : undefined,
		figures,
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
