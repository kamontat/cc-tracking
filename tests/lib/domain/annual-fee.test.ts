import type { AnnualFee, Card, Purchase } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	feeProgress,
	feeState,
	feeYear,
	isFeeMerchant,
	merchantsOf,
	normalizeMerchants,
	sameMerchant,
} from "#lib/domain/annual-fee"

const card = (annualFee?: AnnualFee): Card => ({
	id: "5",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
	...(annualFee ? { annualFee } : {}),
})

let n = 0
const purchase = (date: string, amount: number, merchant?: string, cardId = "5"): Purchase => ({
	id: `p${n++}`,
	cardId,
	date,
	amount,
	note: "",
	...(merchant ? { merchant } : {}),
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

describe("feeProgress", () => {
	test("a card with no fee has none", () => {
		expect(feeProgress(card(), [], "2026-06-01")).toBeNull()
	})

	test("a fee with no waiver can't be waived", () => {
		const progress = feeProgress(card({ amount: 50_000, month: 3 }), [], "2026-06-01")
		expect(progress).toMatchObject({ waivable: false, met: false })
		expect(feeState(progress)).toBe("fixed")
	})

	test("counts this card's purchases inside the fee year only", () => {
		const fee: AnnualFee = { amount: 50_000, month: 3, waive: { times: 3, spend: 1_000_000, match: "all" } }
		const purchases = [
			purchase("2026-02-28", 900_000), // previous year
			purchase("2026-03-01", 200_000),
			purchase("2026-05-20", 300_000),
			purchase("2026-05-21", 100_000, undefined, "6"), // another card
		]
		const progress = feeProgress(card(fee), purchases, "2026-06-01")
		expect(progress?.times).toEqual({ done: 2, need: 3, met: false })
		expect(progress?.spend).toEqual({ done: 500_000, need: 1_000_000, met: false })
		expect(progress?.met).toBe(false)
		expect(feeState(progress)).toBe("pending")
	})

	test("all: every condition must be met", () => {
		const fee: AnnualFee = { amount: 50_000, month: 3, waive: { times: 1, spend: 1_000_000, match: "all" } }
		const progress = feeProgress(card(fee), [purchase("2026-04-01", 10_000)], "2026-06-01")
		expect(progress?.times?.met).toBe(true)
		expect(progress?.met).toBe(false)
	})

	test("any: one condition met is enough", () => {
		const fee: AnnualFee = { amount: 50_000, month: 3, waive: { times: 1, spend: 1_000_000, match: "any" } }
		const progress = feeProgress(card(fee), [purchase("2026-04-01", 10_000)], "2026-06-01")
		expect(progress?.met).toBe(true)
		expect(feeState(progress)).toBe("met")
	})

	test("merchants: met once a purchase is made at any of them, ignoring case and spaces", () => {
		const fee: AnnualFee = { amount: 50_000, month: 3, waive: { merchants: ["Central", "Shell"], match: "all" } }
		const none = feeProgress(card(fee), [purchase("2026-04-01", 10_000, "Lotus")], "2026-06-01")
		expect(none?.merchants).toEqual({ names: ["Central", "Shell"], used: [], met: false })
		const some = feeProgress(card(fee), [purchase("2026-04-01", 10_000, " shell ")], "2026-06-01")
		expect(some?.merchants).toEqual({ names: ["Central", "Shell"], used: ["Shell"], met: true })
		expect(some?.met).toBe(true)
	})

	test("days left counts to the year's last day, 0 while billing", () => {
		const fee: AnnualFee = { amount: 50_000, month: 3, waive: { times: 1, match: "all" } }
		expect(feeProgress(card(fee), [], "2026-02-20")?.daysLeft).toBe(8)
		expect(feeProgress(card(fee), [], "2026-03-05")?.daysLeft).toBe(0)
	})
})

describe("merchants", () => {
	test("sameMerchant compares trimmed text in any case", () => {
		expect(sameMerchant(" Central ", "central")).toBe(true)
		expect(sameMerchant("Central", "Shell")).toBe(false)
	})

	test("merchantsOf lists a card's waiver merchants, none without one", () => {
		expect(merchantsOf(card())).toEqual([])
		expect(merchantsOf(card({ amount: 1, month: 1, waive: { merchants: ["Shell"], match: "all" } }))).toEqual(["Shell"])
	})

	test("isFeeMerchant matches one of the card's merchants", () => {
		const c = card({ amount: 1, month: 1, waive: { merchants: ["Shell"], match: "all" } })
		expect(isFeeMerchant(c, "shell")).toBe(true)
		expect(isFeeMerchant(c, "Lotus")).toBe(false)
		expect(isFeeMerchant(c, undefined)).toBe(false)
	})

	test("normalizeMerchants trims, drops blanks and repeats, keeping the first spelling", () => {
		expect(normalizeMerchants([" Central ", "", "central", "Shell"])).toEqual(["Central", "Shell"])
	})
})
