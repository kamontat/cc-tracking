import type { Card, CardPayment, Purchase, PurchaseList } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import { creditShift, isLocked, linkedLines, listPurchasesOf, liveLists } from "#lib/domain/saved-list"

const saved = (over: Partial<PurchaseList> = {}): PurchaseList => ({
	id: "l1",
	date: "2026-12-01",
	status: "saved",
	lines: [
		{ cardId: "a", amount: 100, made: true, purchaseId: "l1-0" },
		{ cardId: "b", amount: 200, made: false },
		{ cardId: "c", amount: 300, made: true, purchaseId: "l1-1" },
	],
	...over,
})

const purchase = (id: string, cardId: string, amount: number, over: Partial<Purchase> = {}): Purchase => ({
	id,
	cardId,
	date: "2026-12-01",
	amount,
	note: "",
	listId: "l1",
	...over,
})

/** A purchase entered by hand: no list. */
const manual = (id: string, cardId: string, amount: number): Purchase => {
	const { listId: _listId, ...rest } = purchase(id, cardId, amount)
	return rest
}

describe("linking a saved list to its purchases", () => {
	test("each made line points at <list id>-k, k counting made lines from 0", () => {
		const list = saved({
			lines: [
				{ cardId: "a", amount: 100, made: true, actual: 90 },
				{ cardId: "b", amount: 200, made: false },
				{ cardId: "c", amount: 300, made: true },
			],
		})
		expect(linkedLines(list).map((line) => line.purchaseId)).toEqual(["l1-0", undefined, "l1-1"])
	})

	test("a line already linked keeps its link", () => {
		const list = saved({ lines: [{ cardId: "a", amount: 100, made: true, purchaseId: "other" }] })
		expect(linkedLines(list)[0]?.purchaseId).toBe("other")
	})

	test("a draft or a waiting list is left alone", () => {
		const draft = saved({ status: "draft", lines: [{ cardId: "a", amount: 100 }] })
		expect(linkedLines(draft)).toEqual(draft.lines)
	})

	test("the purchases a saved list made, on any card, by their link", () => {
		const mine = purchase("l1-1", "z", 300)
		const purchases = [purchase("l1-0", "a", 100), mine, manual("x", "a", 5)]
		expect(listPurchasesOf(saved(), purchases).map((p) => p.id)).toEqual(["l1-0", "l1-1"])
	})
})

describe("a saved list read through its purchases", () => {
	test("a line shows its purchase's card, amount and note", () => {
		const [live] = liveLists([saved()], [purchase("l1-0", "a", 90, { note: "fuel" }), purchase("l1-1", "c", 300)])
		expect(live?.lines).toEqual([
			{ cardId: "a", amount: 100, made: true, purchaseId: "l1-0", actual: 90, note: "fuel" },
			{ cardId: "b", amount: 200, made: false },
			{ cardId: "c", amount: 300, made: true, purchaseId: "l1-1" },
		])
	})

	test("a line shows its purchase's shop, even one changed since (DD-236)", () => {
		const list = saved({
			lines: [
				{ cardId: "a", amount: 100, made: true, purchaseId: "l1-0", merchant: "Central" },
				{ cardId: "c", amount: 300, made: true, purchaseId: "l1-1", merchant: "Shell" },
			],
		})
		const [live] = liveLists([list], [purchase("l1-0", "a", 100, { merchant: "Lotus" }), purchase("l1-1", "c", 300)])
		expect(live?.lines[0]?.merchant).toBe("Lotus")
		expect(live?.lines[1] && "merchant" in live.lines[1]).toBe(false)
	})

	test("a purchase dated away from the list says the day it was bought on", () => {
		const [live] = liveLists(
			[saved()],
			[purchase("l1-0", "a", 100, { date: "2026-12-03" }), purchase("l1-1", "c", 300)],
		)
		expect(live?.lines[0]?.on).toBe("2026-12-03")
		expect(live?.lines[2]?.on).toBeUndefined()
	})

	test("a line whose purchase is gone is marked gone and keeps what it cost", () => {
		const list = saved({
			lines: [
				{ cardId: "a", amount: 100, made: true, purchaseId: "l1-0", actual: 120 },
				{ cardId: "c", amount: 300, made: true, purchaseId: "l1-1" },
			],
		})
		const [live] = liveLists([list], [purchase("l1-1", "c", 300)])
		expect(live?.lines[0]).toEqual({
			cardId: "a",
			amount: 100,
			made: true,
			purchaseId: "l1-0",
			actual: 120,
			gone: true,
		})
	})

	test("drafts and waiting lists are not touched", () => {
		const draft = saved({ id: "d", status: "draft", lines: [{ cardId: "a", amount: 1 }] })
		expect(liveLists([draft], [])).toEqual([draft])
	})
})

describe("locked purchases", () => {
	const lists = [saved()]
	test("a purchase from a stored saved list is locked unless developer mode is on", () => {
		const p = purchase("l1-0", "a", 100)
		expect(isLocked(p, lists, false)).toBe(true)
		expect(isLocked(p, lists, true)).toBe(false)
	})

	test("a manual purchase is never locked", () => {
		expect(isLocked(manual("x", "a", 100), lists, false)).toBe(false)
	})

	test("a purchase whose list is no longer stored is not locked", () => {
		expect(isLocked(purchase("l9-0", "a", 100, { listId: "l9" }), lists, false)).toBe(false)
	})
})

describe("credit a delete would leave", () => {
	const card: Card = {
		id: "a",
		name: "KBank",
		last4: "4821",
		location: "krabi",
		cycle: { kind: "offset", closeDay: 10, dueOffsetDays: 25 },
		archived: false,
	}
	const payment: CardPayment = { id: "p", cardId: "a", date: "2026-11-20", amount: 500, status: "paid" }
	const old = purchase("l1-0", "a", 500, { date: "2026-10-20" })

	test("deleting a paid purchase turns what paid it into credit", () => {
		expect(creditShift([card], [old], [payment], [], [old], "2026-12-10")).toEqual([{ cardId: "a", amount: 500 }])
	})

	test("deleting an unpaid purchase moves no money to credit", () => {
		const fresh = purchase("l1-1", "a", 300, { date: "2026-12-05" })
		expect(creditShift([card], [old, fresh], [payment], [], [fresh], "2026-12-10")).toEqual([])
	})
})
