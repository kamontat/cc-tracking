import type { Card, CardPayment, LimitGroup, Purchase } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	DEFAULT_TRENDS_VIEW,
	TRENDS_KINDS,
	TRENDS_RANGES,
	type TrendsView,
	trendsByGroup,
	trendsCardRows,
	trendsMonthDays,
	trendsMonths,
	trendsOwedByCard,
	trendsPace,
	trendsTotals,
	trendsWeekdays,
} from "#lib/domain/trends"

const TODAY = "2026-12-12"
const mk = (id: string, extra: Partial<Card> = {}): Card => ({
	id,
	name: `Name ${id}`,
	last4: "1234",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 25, dueOffsetDays: 20 },
	archived: false,
	limitGroupId: "g1",
	...extra,
})
const buy = (id: string, cardId: string, date: string, amount: number): Purchase => ({
	id,
	cardId,
	date,
	amount,
	note: "",
})
const paid = (id: string, cardId: string, date: string, amount: number, status: "paid" | "planned" = "paid") =>
	({ id, cardId, date, amount, status }) satisfies CardPayment
const groups: LimitGroup[] = [
	{ id: "g1", name: "G1", limit: 1_000_000, owner: "KC" },
	{ id: "g2", name: "G2", limit: 1_000_000, owner: "NT" },
]
const view = (patch: Partial<Omit<TrendsView, "range">> & { range?: number | "all" } = {}) => ({
	...DEFAULT_TRENDS_VIEW,
	...patch,
})

describe("trendsMonths", () => {
	const cards = [mk("1"), mk("2", { limitGroupId: "g2", location: "bangkok" })]
	const purchases = [
		buy("a", "1", "2026-10-05", 10_000),
		buy("b", "1", "2026-11-20", 5_000),
		buy("c", "2", "2026-11-02", 3_000),
		buy("d", "2", "2026-12-01", 2_000),
		// Before the range: counts toward what is owed, not toward a month shown.
		buy("e", "1", "2025-01-10", 1_000),
		// After today: not yet in any month.
		buy("f", "1", "2026-12-20", 9_999),
	]
	const payments = [
		paid("p1", "1", "2026-11-14", 8_000),
		paid("p2", "2", "2026-12-10", 3_000),
		// Planned money has not moved.
		paid("p3", "1", "2026-12-11", 7_000, "planned"),
	]
	const input = { cards, groups, purchases, payments }

	test("defaults to the last 12 months, this one last, empty months included", () => {
		const months = trendsMonths(input, view(), TODAY)
		expect(months.map((m) => m.period)).toEqual([
			"2026-01",
			"2026-02",
			"2026-03",
			"2026-04",
			"2026-05",
			"2026-06",
			"2026-07",
			"2026-08",
			"2026-09",
			"2026-10",
			"2026-11",
			"2026-12",
		])
		expect(months[0]).toMatchObject({ purchases: 0, payments: 0, owed: 1_000, cards: [] })
	})

	test("sums each month's purchases and paid payments, and what is owed at its end", () => {
		const months = trendsMonths(input, view({ range: 3 }), TODAY)
		expect(months.map((m) => [m.period, m.purchases, m.payments, m.owed])).toEqual([
			["2026-10", 10_000, 0, 11_000],
			["2026-11", 8_000, 8_000, 11_000],
			// This month ends today: the purchase dated after today is not in it.
			["2026-12", 2_000, 3_000, 10_000],
		])
		expect(months[1]).toMatchObject({ purchaseCount: 2, paymentCount: 1, start: "2026-11-01", end: "2026-11-30" })
		expect(months[2]?.end).toBe(TODAY)
	})

	test("lists each card that moved in a month, by id, with what it owed at the month's end", () => {
		const [nov] = trendsMonths(input, view({ range: 2 }), TODAY)
		expect(nov?.cards.map((c) => [c.card.id, c.purchases, c.payments, c.owed])).toEqual([
			["1", 5_000, 8_000, 8_000],
			["2", 3_000, 0, 3_000],
		])
	})

	test("narrows to the filtered cards, by place, holder and search", () => {
		const byPlace = trendsMonths(input, view({ range: 1, locations: ["bangkok"] }), TODAY)
		expect(byPlace[0]).toMatchObject({ purchases: 2_000, payments: 3_000, owed: 2_000 })
		const byHolder = trendsMonths(input, view({ range: 1, owners: ["KC"] }), TODAY)
		expect(byHolder[0]).toMatchObject({ purchases: 0, owed: 8_000 })
		expect(trendsMonths(input, view({ range: 1, q: "name 2" }), TODAY)[0]?.owed).toBe(2_000)
	})

	test("everything runs from the first month with money in it", () => {
		const months = trendsMonths(input, view({ range: "all" }), TODAY)
		expect(months[0]?.period).toBe("2025-01")
		expect(months.at(-1)?.period).toBe("2026-12")
		expect(months).toHaveLength(24)
	})

	test("everything with nothing stored is this month alone", () => {
		const months = trendsMonths({ cards, groups, purchases: [], payments: [] }, view({ range: "all" }), TODAY)
		expect(months.map((m) => m.period)).toEqual(["2026-12"])
	})

	test("leaves out a card in no stored group", () => {
		const months = trendsMonths(
			{ ...input, cards: [...cards, mk("9", { limitGroupId: "gone" })], purchases: [buy("z", "9", TODAY, 50)] },
			view({ range: 1 }),
			TODAY,
		)
		expect(months[0]?.purchases).toBe(0)
	})
})

describe("the dashboard's figures", () => {
	const cards = [mk("1"), mk("2", { limitGroupId: "g2", location: "bangkok" })]
	const input = {
		cards,
		groups,
		purchases: [
			buy("a", "1", "2026-10-05", 10_000),
			buy("b", "1", "2026-11-20", 5_000),
			buy("c", "2", "2026-11-02", 3_000),
			buy("d", "2", "2026-12-01", 2_000),
			buy("e", "1", "2025-01-10", 1_000),
			buy("f", "1", "2026-12-20", 9_999),
		],
		payments: [paid("p1", "1", "2026-11-14", 8_000), paid("p2", "2", "2026-12-10", 3_000)],
	}
	const months = trendsMonths(input, view({ range: 3 }), TODAY)

	test("keeps every matched card's line in a month, moved or not", () => {
		expect(months[0]?.lines.map((l) => [l.card.id, l.owed])).toEqual([
			["1", 11_000],
			["2", 0],
		])
		expect(months[0]?.cards.map((l) => l.card.id)).toEqual(["1"])
	})

	test("the pace: this month beside the average of the months before it", () => {
		expect(trendsPace(months)).toEqual({ current: months[2], purchases: 9_000, payments: 4_000 })
		expect(trendsPace(months.slice(-1))).toEqual({ current: months[2], purchases: null, payments: null })
		expect(trendsPace([])).toEqual({ current: null, purchases: null, payments: null })
	})

	test("the totals carry what was owed before the range and the share paid off", () => {
		expect(trendsTotals(months)).toMatchObject({ owedStart: 1_000, owed: 10_000, paidShare: 11_000 / 20_000 })
		expect(trendsTotals(trendsMonths({ ...input, purchases: [] }, view({ range: 1 }), TODAY)).paidShare).toBeNull()
	})

	test("purchases by limit group, largest first, with each one's share", () => {
		expect(trendsByGroup(months, groups).map((g) => [g.group.id, g.amount, g.share])).toEqual([
			["g1", 15_000, 0.75],
			["g2", 5_000, 0.25],
		])
	})

	test("a row per card that moved or owes: its purchases, payments, what it owes and a month-by-month series", () => {
		expect(trendsCardRows(months).map((r) => [r.card.id, r.purchases, r.payments, r.owed, r.series])).toEqual([
			["1", 15_000, 8_000, 8_000, [10_000, 5_000, 0]],
			["2", 5_000, 3_000, 2_000, [0, 3_000, 2_000]],
		])
	})

	test("what each card owes now, largest first, leaving out none owed and credit", () => {
		expect(trendsOwedByCard(months).map((l) => [l.card.id, l.owed])).toEqual([
			["1", 8_000],
			["2", 2_000],
		])
	})

	test("purchases by weekday, Monday first, and by day of the month, over the range up to today", () => {
		expect(trendsWeekdays(input, view({ range: 3 }), TODAY)).toEqual([13_000, 2_000, 0, 0, 5_000, 0, 0])
		const days = trendsMonthDays(input, view({ range: 3 }), TODAY)
		expect(days).toHaveLength(31)
		expect([days[0], days[1], days[4], days[19]]).toEqual([2_000, 3_000, 10_000, 5_000])
		expect(days.reduce((a, b) => a + b, 0)).toBe(20_000)
	})
})

describe("trendsTotals", () => {
	test("adds the months up: purchases, payments, the net change, and what is owed now", () => {
		const months = trendsMonths(
			{
				cards: [mk("1")],
				groups,
				purchases: [buy("a", "1", "2026-11-01", 6_000), buy("b", "1", "2026-12-01", 3_000)],
				payments: [paid("p", "1", "2026-12-02", 4_000)],
			},
			view({ range: 3 }),
			TODAY,
		)
		expect(trendsTotals(months)).toEqual({
			purchases: 9_000,
			payments: 4_000,
			purchaseCount: 2,
			paymentCount: 1,
			net: 5_000,
			owed: 5_000,
			owedStart: 0,
			paidShare: 4_000 / 9_000,
			from: "2026-10-01",
			to: TODAY,
		})
	})
})

test("ranges and kinds", () => {
	expect(TRENDS_RANGES).toEqual([3, 6, 12, "all"])
	expect(TRENDS_KINDS).toEqual(["purchase", "payment"])
	expect(DEFAULT_TRENDS_VIEW).toEqual({ q: "", locations: [], owners: [], range: 12 })
})
