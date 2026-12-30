import type { TrendsMonth } from "#lib/domain/trends"

import { afterEach, expect, test } from "vitest"

import { trendsTotals } from "#lib/domain/trends"
import { setLocale } from "#lib/i18n/index"
import { chartScale, trendsPaidOff, trendsStats } from "#lib/ui/trends-words"

afterEach(() => setLocale("en"))

const month = (period: string, purchases: number, payments: number, owed: number): TrendsMonth => ({
	period,
	start: `${period}-01`,
	end: `${period}-28`,
	purchases,
	payments,
	purchaseCount: 1,
	paymentCount: 1,
	owed,
	cards: [],
	lines: [],
})

const months = [
	month("2026-10", 100_000, 0, 150_000),
	month("2026-11", 300_000, 100_000, 350_000),
	month("2026-12", 300_000, 400_000, 250_000),
]

test("the stat tiles: this month's spending and payments against the average, what is owed, and the range's total", () => {
	const stats = trendsStats(months, 3)
	expect(stats.map((s) => [s.field, s.label, s.value, s.note, s.dir, s.tone])).toEqual([
		["spent", "Spent · Dec", "฿3,000.00", "50% above average", "up", "warn"],
		["paid", "Paid · Dec", "฿4,000.00", "700% above average", "up", null],
		["owed", "Owed now", "฿2,500.00", "Up ฿2,000.00 since 1 Oct", "up", "warn"],
		["total", "Spent · 3 months", "฿7,000.00", "3 purchases", null, null],
	])
	expect(stats.map((s) => s.series)).toEqual([
		[100_000, 300_000, 300_000],
		[0, 100_000, 400_000],
		[150_000, 350_000, 250_000],
		[100_000, 400_000, 700_000],
	])
})

test("a fall reads as good news, a month alone has no average, and credit says so", () => {
	const down = trendsStats([month("2026-11", 400_000, 0, 400_000), month("2026-12", 100_000, 0, -50_000)], "all")
	expect(down[0]).toMatchObject({ note: "75% below average", dir: "down", tone: "good" })
	expect(down[2]).toMatchObject({
		label: "Credit now",
		value: "฿500.00",
		note: "Down ฿500.00 since 1 Nov",
		tone: "good",
	})
	expect(down[3]?.label).toBe("Spent · Everything")
	const alone = trendsStats([month("2026-12", 100_000, 0, 100_000)], 3)
	expect(alone[0]).toMatchObject({ note: "", dir: null })
	setLocale("th")
	expect(trendsStats(months, 3)[0]?.label).toBe("ใช้จ่าย · ธ.ค.")
})

test("the paid-off gauge: payments as a share of purchases", () => {
	expect(trendsPaidOff(trendsTotals(months))).toEqual({ pct: 500_000 / 700_000, text: "71%", note: "฿5K of ฿7K" })
	expect(trendsPaidOff(trendsTotals([month("2026-12", 0, 0, 0)]))).toEqual({ pct: null, text: "—", note: "" })
})

test("a chart's scale starts at zero, ends on a round step past the top, and takes in credit below zero", () => {
	expect(chartScale([0, 3_150_000])).toEqual({
		lo: 0,
		hi: 4_000_000,
		ticks: [0, 1_000_000, 2_000_000, 3_000_000, 4_000_000],
	})
	expect(chartScale([1_200_000, 800_000])).toEqual({ lo: 0, hi: 1_500_000, ticks: [0, 500_000, 1_000_000, 1_500_000] })
	expect(chartScale([-300_000, 900_000])).toEqual({
		lo: -500_000,
		hi: 1_000_000,
		ticks: [-500_000, 0, 500_000, 1_000_000],
	})
	expect(chartScale([0, 0])).toEqual({ lo: 0, hi: 100_000, ticks: [0, 100_000] })
})
