import { expect, test } from "vitest"

import { DEFAULT_TRENDS_VIEW, type TrendsTotals } from "#lib/domain/trends"
import { chartScale, trendsGlance } from "#lib/ui/trends-words"

const totals: TrendsTotals = {
	purchases: 900_000,
	payments: 400_000,
	purchaseCount: 12,
	paymentCount: 1,
	net: 500_000,
	owed: 1_200_000,
	from: "2026-10-01",
	to: "2026-12-12",
}

test("the glance: the range, its dates, then purchases, payments, the net change and what is owed", () => {
	const glance = trendsGlance(totals, { ...DEFAULT_TRENDS_VIEW, range: 3 })
	expect(glance.title).toBe("Last 3 months")
	expect(glance.aside).toBe("1 Oct – 12 Dec 2026")
	expect(glance.figures.map((f) => [f.field, f.text, f.note])).toEqual([
		["purchases", "฿9,000.00", "12 purchases"],
		["payments", "฿4,000.00", "1 payment"],
		["net", "+฿5,000.00", "owed went up"],
		["owed", "฿12,000.00", "as of today"],
	])
})

test("the glance leaves out what Shows hides, and reads credit and a fall in words", () => {
	const glance = trendsGlance(
		{ ...totals, net: -200_000, owed: -50_000 },
		{ ...DEFAULT_TRENDS_VIEW, range: "all", shows: ["payment"] },
	)
	expect(glance.title).toBe("Everything so far")
	expect(glance.figures.map((f) => f.field)).toEqual(["payments", "net", "owed"])
	expect(glance.figures.find((f) => f.field === "net")).toMatchObject({ text: "−฿2,000.00", note: "owed went down" })
	expect(glance.figures.find((f) => f.field === "owed")).toMatchObject({ text: "฿500.00", note: "credit" })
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
