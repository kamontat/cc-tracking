import type { AnnualFee, Card, FeeRule, Purchase } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	canLogFee,
	feeNeedsAttention,
	feeProgress,
	feeState,
	feeYear,
	ruleCounts,
	shopName,
	shopsOf,
} from "#lib/domain/annual-fee"

const SHOPS = [
	{ id: "s1", name: "Central" },
	{ id: "s2", name: "Shell" },
]

const card = (annualFee?: AnnualFee, shops = SHOPS): Card => ({
	id: "5",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
	...(annualFee ? { annualFee } : {}),
	shops,
})

const fee = (rules: FeeRule[], match: "all" | "any" = "all"): AnnualFee => ({
	amount: 50_000,
	month: 3,
	waive: { rules, match },
})

let n = 0
const purchase = (date: string, amount: number, shopId?: string, cardId = "5"): Purchase => ({
	id: `p${n++}`,
	cardId,
	date,
	amount,
	note: "",
	...(shopId ? { shopId } : {}),
})

describe("feeYear", () => {
	test("before the fee month, the year ends the day before it this year", () => {
		expect(feeYear(3, "2026-01-15")).toEqual({
			billMonth: "2026-03",
			from: "2025-03-01",
			to: "2026-02-28",
			billing: false,
		})
	})

	test("in the fee month, the year just ended and the fee is billing now", () => {
		expect(feeYear(3, "2026-03-10")).toEqual({
			billMonth: "2026-03",
			from: "2025-03-01",
			to: "2026-02-28",
			billing: true,
		})
	})

	test("after the fee month, the year runs to next year's fee month", () => {
		expect(feeYear(3, "2026-04-01")).toEqual({
			billMonth: "2027-03",
			from: "2026-03-01",
			to: "2027-02-28",
			billing: false,
		})
	})

	test("a January fee ends the year on 31 December", () => {
		expect(feeYear(1, "2026-06-01")).toMatchObject({ billMonth: "2027-01", from: "2026-01-01", to: "2026-12-31" })
	})
})

describe("ruleCounts", () => {
	const mine = [
		purchase("2026-04-01", 50_000, "s1"),
		purchase("2026-04-02", 200_000, "s1"),
		purchase("2026-04-03", 150_000, "s2"),
		purchase("2026-04-04", 90_000),
		{ ...purchase("2026-04-05", 50_000), annualFee: true as const },
	]

	test("with no shop and no minimum every purchase counts, except a logged fee", () => {
		expect(ruleCounts({ goal: "times", target: 10 }, mine)).toEqual({ count: 4, total: 490_000 })
	})

	test("a shop counts only purchases at that shop's id", () => {
		expect(ruleCounts({ goal: "spend", target: 1, shopId: "s1" }, mine)).toEqual({ count: 2, total: 250_000 })
	})

	test("each at least counts only purchases of that much or more", () => {
		expect(ruleCounts({ goal: "times", target: 1, minEach: 100_000 }, mine)).toEqual({ count: 2, total: 350_000 })
	})

	test("a shop and a minimum both apply", () => {
		expect(ruleCounts({ goal: "times", target: 1, shopId: "s1", minEach: 100_000 }, mine)).toEqual({
			count: 1,
			total: 200_000,
		})
	})
})

describe("feeProgress", () => {
	test("a card with no fee has none", () => {
		expect(feeProgress(card(), [], "2026-06-01")).toBeNull()
	})

	test("a fee with no waiver can't be waived", () => {
		const progress = feeProgress(card({ amount: 50_000, month: 3 }), [], "2026-06-01")
		expect(progress).toMatchObject({ waivable: false, met: false, rules: [] })
		expect(feeState(progress)).toBe("fixed")
	})

	test("spend ฿10,000: this card's purchases inside the fee year only", () => {
		const purchases = [
			purchase("2026-02-28", 900_000), // previous year
			purchase("2026-03-01", 200_000),
			purchase("2026-05-20", 300_000),
			purchase("2026-05-21", 100_000, undefined, "6"), // another card
		]
		const progress = feeProgress(card(fee([{ goal: "spend", target: 1_000_000 }])), purchases, "2026-06-01")
		expect(progress?.rules).toEqual([
			{ rule: { goal: "spend", target: 1_000_000 }, count: 2, total: 500_000, done: 500_000, met: false },
		])
		expect(progress?.met).toBe(false)
		expect(feeState(progress)).toBe("pending")
	})

	test("10 times, any amount", () => {
		const purchases = Array.from({ length: 10 }, (_, i) => purchase(`2026-04-${String(i + 1).padStart(2, "0")}`, 100))
		const progress = feeProgress(card(fee([{ goal: "times", target: 10 }])), purchases, "2026-06-01")
		expect(progress?.rules[0]).toMatchObject({ done: 10, met: true })
		expect(feeState(progress)).toBe("met")
	})

	test("5 times at ฿1,000 or more each", () => {
		const rule: FeeRule = { goal: "times", target: 5, minEach: 100_000 }
		const purchases = [
			...Array.from({ length: 4 }, () => purchase("2026-04-01", 100_000)),
			...Array.from({ length: 3 }, () => purchase("2026-04-02", 99_999)),
		]
		expect(feeProgress(card(fee([rule])), purchases, "2026-06-01")?.rules[0]).toMatchObject({ done: 4, met: false })
	})

	test("฿1,000 at shop A, or 10 times at shop B: one is enough with any", () => {
		const rules: FeeRule[] = [
			{ goal: "spend", target: 100_000, shopId: "s1" },
			{ goal: "times", target: 10, shopId: "s2" },
		]
		const purchases = [
			purchase("2026-04-01", 60_000, "s1"),
			purchase("2026-04-02", 50_000, "s1"),
			purchase("2026-04-03", 1, "s2"),
		]
		const any = feeProgress(card(fee(rules, "any")), purchases, "2026-06-01")
		expect(any?.rules.map((r) => [r.done, r.met])).toEqual([
			[110_000, true],
			[1, false],
		])
		expect(any?.met).toBe(true)
		expect(feeProgress(card(fee(rules, "all")), purchases, "2026-06-01")?.met).toBe(false)
	})

	test("days left counts to the year's last day, 0 while billing", () => {
		const f = fee([{ goal: "times", target: 1 }])
		expect(feeProgress(card(f), [], "2026-02-20")?.daysLeft).toBe(8)
		expect(feeProgress(card(f), [], "2026-03-05")?.daysLeft).toBe(0)
	})
})

describe("shops", () => {
	test("each rule's progress carries its shop's name, which follows a rename", () => {
		const rule: FeeRule = { goal: "times", target: 1, shopId: "s2" }
		const renamed = card(fee([rule]), [{ id: "s2", name: "Shell Station" }])
		expect(feeProgress(renamed, [purchase("2026-04-01", 1, "s2")], "2026-06-01")?.rules[0]).toMatchObject({
			shop: "Shell Station",
			met: true,
		})
	})

	test("shopName finds a shop by id on the card, whatever the fee", () => {
		expect(shopName(card(), "s2")).toBe("Shell")
		expect(shopName(card(), "s9")).toBeUndefined()
		expect(shopName(card(), undefined)).toBeUndefined()
		expect(shopName(null, "s1")).toBeUndefined()
	})

	test("shopsOf offers the card's shops only while it has a fee", () => {
		expect(shopsOf(card(fee([])))).toEqual(SHOPS)
		expect(shopsOf(card())).toEqual([])
		expect(shopsOf(card(fee([]), []))).toEqual([])
	})
})

describe("logging the fee", () => {
	const fixed = card({ amount: 50_000, month: 3 })
	const waivable = card(fee([{ goal: "times", target: 10 }]))
	const logged = (date: string, cardId = "5"): Purchase => ({
		...purchase(date, 50_000, undefined, cardId),
		annualFee: true,
	})

	test("in the bill month a fee not waived can be logged, once", () => {
		expect(canLogFee(feeProgress(fixed, [], "2026-03-10"))).toBe(true)
		expect(canLogFee(feeProgress(waivable, [], "2026-03-10"))).toBe(true)
		const done = feeProgress(fixed, [logged("2026-03-02")], "2026-03-10")
		expect(done?.logged?.date).toBe("2026-03-02")
		expect(canLogFee(done)).toBe(false)
	})

	test("not outside the bill month, nor when waived", () => {
		expect(canLogFee(feeProgress(fixed, [], "2026-02-10"))).toBe(false)
		const tenTimes = Array.from({ length: 10 }, () => purchase("2025-04-01", 100))
		expect(canLogFee(feeProgress(waivable, tenTimes, "2026-03-10"))).toBe(false)
		expect(canLogFee(null)).toBe(false)
	})

	test("a fee logged on another card or in another month is not this one", () => {
		expect(feeProgress(fixed, [logged("2026-03-02", "6"), logged("2025-03-02")], "2026-03-10")?.logged).toBeUndefined()
	})

	test("Needs you calls out a fee to log in its bill month, and drops it once logged", () => {
		expect(feeNeedsAttention(feeProgress(fixed, [], "2026-03-10"))).toBe(true)
		expect(feeNeedsAttention(feeProgress(fixed, [], "2026-02-10"))).toBe(false)
		expect(feeNeedsAttention(feeProgress(fixed, [logged("2026-03-02")], "2026-03-10"))).toBe(false)
		expect(feeNeedsAttention(feeProgress(waivable, [logged("2026-03-02")], "2026-03-10"))).toBe(false)
		expect(feeNeedsAttention(feeProgress(waivable, [], "2026-02-10"))).toBe(true)
	})
})
