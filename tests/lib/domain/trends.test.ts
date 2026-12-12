import type { Card, CardPayment, LimitGroup, Purchase } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	DEFAULT_TRENDS_VIEW,
	TRENDS_KINDS,
	TRENDS_RANGES,
	type TrendsView,
	trendsMonths,
	trendsTotals,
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
			from: "2026-10-01",
			to: TODAY,
		})
	})
})

test("ranges and kinds", () => {
	expect(TRENDS_RANGES).toEqual([3, 6, 12, "all"])
	expect(TRENDS_KINDS).toEqual(["purchase", "payment"])
	expect(DEFAULT_TRENDS_VIEW).toEqual({ q: "", locations: [], owners: [], range: 12, shows: ["purchase", "payment"] })
})
