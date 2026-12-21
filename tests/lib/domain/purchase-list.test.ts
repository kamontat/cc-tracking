import type { PurchaseList } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	allAnswered,
	backToDraft,
	duplicateList,
	listCount,
	listTotal,
	mergeCandidates,
	mergeLists,
	saveReply,
} from "#lib/domain/purchase-list"

const now = "2026-10-30T12:00:00.000Z"
const list = (over: Partial<PurchaseList> = {}): PurchaseList => ({
	id: "l1",
	date: "2026-10-30",
	status: "sent",
	lines: [
		{ cardId: "a", amount: 22_000, made: true, actual: 21_640 },
		{ cardId: "b", amount: 5_000, made: false },
	],
	...over,
})
const opts = { now, newId: () => "new", moveUnmade: true }

describe("purchase list", () => {
	test("a list counts its cards once and every order", () => {
		const lines = [
			{ cardId: "a", amount: 1 },
			{ cardId: "b", amount: 2 },
			{ cardId: "a", amount: 3 },
		]
		expect(listCount(lines)).toEqual({ cards: 2, orders: 3 })
		expect(listCount([])).toEqual({ cards: 0, orders: 0 })
	})

	test("total of a sent list is its planned amounts", () => {
		expect(listTotal(list())).toBe(27_000)
	})

	test("total of a saved list counts only made lines at their real amount", () => {
		expect(listTotal(list({ status: "saved" }))).toBe(21_640)
	})

	test("total of a saved list leaves out a line whose purchase is gone", () => {
		const l = list({
			status: "saved",
			lines: [
				{ cardId: "a", amount: 100, made: true },
				{ cardId: "b", amount: 200, made: true, actual: 150, gone: true },
			],
		})
		expect(listTotal(l)).toBe(100)
	})

	test("refuses to save until every line is answered", () => {
		const l = list({ lines: [{ cardId: "a", amount: 1 }] })
		expect(allAnswered(l)).toBe(false)
		expect(saveReply(l, opts)).toEqual({ ok: false, reason: "unanswered" })
	})

	test("made lines become purchases on the list date", () => {
		const r = saveReply(list(), opts)
		if (!r.ok) throw new Error("expected ok")
		expect(r.purchases).toEqual([
			{
				id: "new",
				cardId: "a",
				date: "2026-10-30",
				amount: 21_640,
				note: "",
				addedAt: now,
				listId: "l1",
			},
		])
		expect(r.saved.status).toBe("saved")
		expect(r.saved.savedAt).toBe(now)
	})

	test("a saved line points at its purchase and keeps no amount of its own", () => {
		let n = 0
		const l = list({
			lines: [
				{ cardId: "a", amount: 100, made: true, actual: 90 },
				{ cardId: "b", amount: 200, made: false },
				{ cardId: "c", amount: 300, made: true },
			],
		})
		const r = saveReply(l, { ...opts, newId: () => `l1-${n++}` })
		if (!r.ok) throw new Error("expected ok")
		expect(r.purchases.map((p) => [p.id, p.listId])).toEqual([
			["l1-0", "l1"],
			["l1-1", "l1"],
		])
		expect(r.saved.lines).toEqual([
			{ cardId: "a", amount: 100, made: true, purchaseId: "l1-0" },
			{ cardId: "b", amount: 200, made: false },
			{ cardId: "c", amount: 300, made: true, purchaseId: "l1-1" },
		])
	})

	test("not-made lines move to a draft for the next day", () => {
		const r = saveReply(list(), opts)
		if (!r.ok) throw new Error("expected ok")
		expect(r.draft?.status).toBe("draft")
		expect(r.draft?.date).toBe("2026-10-31")
		expect(r.draft?.lines).toEqual([{ cardId: "b", amount: 5_000 }])
		expect(r.saved.movedTo).toBe(r.draft?.id)
	})

	test("no draft when moveUnmade is off", () => {
		const r = saveReply(list(), { ...opts, moveUnmade: false })
		if (!r.ok) throw new Error("expected ok")
		expect(r.draft).toBeNull()
		expect(r.saved.movedTo).toBeUndefined()
	})

	test("no draft when every line was made", () => {
		const l = list({ lines: [{ cardId: "a", amount: 100, made: true }] })
		const r = saveReply(l, opts)
		if (!r.ok) throw new Error("expected ok")
		expect(r.draft).toBeNull()
		expect(r.purchases[0]?.amount).toBe(100)
	})

	test("a line's note becomes its purchase's note, and a moved line keeps it", () => {
		const l = list({
			lines: [
				{ cardId: "a", amount: 100, made: true, note: "fuel" },
				{ cardId: "b", amount: 200, made: true },
				{ cardId: "c", amount: 300, made: false, note: "next time" },
			],
		})
		const r = saveReply(l, opts)
		if (!r.ok) throw new Error("expected ok")
		expect(r.purchases.map((p) => p.note)).toEqual(["fuel", ""])
		expect(r.draft?.lines).toEqual([{ cardId: "c", amount: 300, note: "next time" }])
	})

	test("a line's shop becomes its purchase's shop, and a moved line keeps it (DD-238)", () => {
		const l = list({
			lines: [
				{ cardId: "a", amount: 100, made: true, merchant: "Central" },
				{ cardId: "b", amount: 200, made: true },
				{ cardId: "c", amount: 300, made: false, merchant: "Shell" },
			],
		})
		const r = saveReply(l, opts)
		if (!r.ok) throw new Error("expected ok")
		expect(r.purchases.map((p) => p.merchant)).toEqual(["Central", undefined])
		expect("merchant" in (r.purchases[1] ?? {})).toBe(false)
		expect(r.saved.lines[0]?.merchant).toBe("Central")
		expect(r.draft?.lines).toEqual([{ cardId: "c", amount: 300, merchant: "Shell" }])
	})
})

describe("merging same-day lists", () => {
	const draft = (id: string, lines: PurchaseList["lines"], over: Partial<PurchaseList> = {}): PurchaseList => ({
		id,
		date: "2026-11-10",
		status: "draft",
		lines,
		...over,
	})

	test("candidates are the other lists on the same date with the same status", () => {
		const a = draft("a", [{ cardId: "x", amount: 100 }])
		const lists = [
			a,
			draft("b", [{ cardId: "y", amount: 100 }]),
			draft("c", [], { date: "2026-11-11" }),
			draft("d", [], { status: "sent", sentAt: now }),
			draft("e", [], { status: "saved" }),
		]
		expect(mergeCandidates(a, lists).map((l) => l.id)).toEqual(["b"])
	})

	test("a saved list's candidates are the other saved lists of its day", () => {
		const saved = draft("a", [], { status: "saved" })
		const lists = [
			saved,
			draft("b", [], { status: "saved" }),
			draft("c", [], { status: "saved", date: "2026-11-11" }),
			draft("d", []),
		]
		expect(mergeCandidates(saved, lists).map((l) => l.id)).toEqual(["b"])
	})

	test("merged saved lists keep every line, each still pointing at its purchase", () => {
		const into = draft(
			"a",
			[
				{ cardId: "x", amount: 100, made: true, purchaseId: "a-0" },
				{ cardId: "y", amount: 200, made: false },
			],
			{ status: "saved", savedAt: "2026-11-10T09:00:00.000Z", movedTo: "d1" },
		)
		const other = draft(
			"b",
			[
				{ cardId: "x", amount: 300, made: true, purchaseId: "b-0" },
				{ cardId: "z", amount: 50, made: true, actual: 40, purchaseId: "b-1" },
			],
			{ status: "saved", savedAt: "2026-11-10T08:00:00.000Z" },
		)
		expect(mergeLists(into, [other])).toEqual({
			...into,
			lines: [
				{ cardId: "x", amount: 100, made: true, purchaseId: "a-0" },
				{ cardId: "x", amount: 300, made: true, purchaseId: "b-0" },
				{ cardId: "y", amount: 200, made: false },
				{ cardId: "z", amount: 50, made: true, actual: 40, purchaseId: "b-1" },
			],
		})
	})

	test("a saved line not linked yet takes its reply's purchase id before it moves", () => {
		const into = draft("a", [{ cardId: "x", amount: 100, made: true }], { status: "saved" })
		const other = draft("b", [{ cardId: "y", amount: 300, made: true }], { status: "saved" })
		expect(mergeLists(into, [other]).lines.map((l) => l.purchaseId)).toEqual(["a-0", "b-0"])
	})

	test("merging again leaves out the lines already moved in, by their purchase", () => {
		const into = draft(
			"a",
			[
				{ cardId: "x", amount: 100, made: true, purchaseId: "a-0" },
				{ cardId: "y", amount: 300, made: true, purchaseId: "b-0" },
			],
			{ status: "saved" },
		)
		const other = draft("b", [{ cardId: "y", amount: 300, made: true, purchaseId: "b-0" }], { status: "saved" })
		expect(mergeLists(into, [other]).lines).toEqual(into.lines)
	})

	test("a merged saved list says Moved only when every list with an unmade line moved it", () => {
		const moved = (id: string, movedTo?: string) =>
			draft(id, [{ cardId: id, amount: 100, made: false }], { status: "saved", ...(movedTo ? { movedTo } : {}) })
		const bought = draft("c", [{ cardId: "c", amount: 100, made: true, purchaseId: "c-0" }], { status: "saved" })
		expect(mergeLists(moved("a", "d1"), [moved("b", "d2"), bought]).movedTo).toBe("d1")
		expect(mergeLists(moved("a", "d1"), [moved("b")]).movedTo).toBeUndefined()
		expect(mergeLists(bought, [moved("b", "d2")]).movedTo).toBe("d2")
	})

	test("merging keeps every order, a card's orders together in first-seen order", () => {
		const into = draft("a", [
			{ cardId: "x", amount: 100 },
			{ cardId: "y", amount: 200, note: "fuel" },
		])
		const other = draft("b", [
			{ cardId: "z", amount: 300 },
			{ cardId: "x", amount: 400 },
		])
		expect(mergeLists(into, [other])).toEqual({
			...into,
			lines: [
				{ cardId: "x", amount: 100 },
				{ cardId: "x", amount: 400 },
				{ cardId: "y", amount: 200, note: "fuel" },
				{ cardId: "z", amount: 300 },
			],
		})
	})

	test("a card's blank placeholder goes once the card has a real order", () => {
		const into = draft("a", [
			{ cardId: "x", amount: 0 },
			{ cardId: "y", amount: 0 },
		])
		const other = draft("b", [{ cardId: "x", amount: 500 }])
		expect(mergeLists(into, [other]).lines).toEqual([
			{ cardId: "x", amount: 500 },
			{ cardId: "y", amount: 0 },
		])
	})

	test("merged waiting lists keep the earliest sent time", () => {
		const into = draft("a", [{ cardId: "x", amount: 100 }], { status: "sent", sentAt: "2026-11-10T05:00:00.000Z" })
		const other = draft("b", [{ cardId: "y", amount: 100 }], { status: "sent", sentAt: "2026-11-10T02:00:00.000Z" })
		expect(mergeLists(into, [other]).sentAt).toBe("2026-11-10T02:00:00.000Z")
	})

	test("lists that differ in date or status do not merge", () => {
		const into = draft("a", [])
		expect(() => mergeLists(into, [draft("b", [], { date: "2026-11-11" })])).toThrow()
		expect(() => mergeLists(into, [draft("b", [], { status: "sent", sentAt: now })])).toThrow()
		expect(() => mergeLists(draft("a", [], { status: "saved" }), [into])).toThrow()
	})
})

describe("duplicating a list", () => {
	test("copies the cards and planned amounts into a new draft on the date given", () => {
		const copy = duplicateList(list({ status: "saved", savedAt: now, movedTo: "x" }), { id: "l2", date: "2026-12-07" })
		expect(copy).toEqual({
			id: "l2",
			date: "2026-12-07",
			status: "draft",
			lines: [
				{ cardId: "a", amount: 22_000 },
				{ cardId: "b", amount: 5_000 },
			],
		})
	})

	test("keeps a line's shop", () => {
		const shop = list({ status: "draft", lines: [{ cardId: "a", amount: 100, merchant: "Central" }] })
		expect(duplicateList(shop, { id: "l2", date: "2026-12-07" }).lines).toEqual([
			{ cardId: "a", amount: 100, merchant: "Central" },
		])
	})

	test("keeps a line's note and a draft's blank line", () => {
		const blank = list({ status: "draft", lines: [{ cardId: "a", amount: 0, note: "fuel" }] })
		expect(duplicateList(blank, { id: "l2", date: "2026-12-07" }).lines).toEqual([
			{ cardId: "a", amount: 0, note: "fuel" },
		])
	})
})

describe("moving a waiting list back to draft", () => {
	test("keeps its id, date and lines, and drops when it was sent", () => {
		const waiting = list({ sentAt: now, lines: [{ cardId: "a", amount: 100, note: "n" }] })
		expect(backToDraft(waiting)).toEqual({
			id: "l1",
			date: "2026-10-30",
			status: "draft",
			lines: [{ cardId: "a", amount: 100, note: "n" }],
		})
	})

	test("refuses a list that is not waiting", () => {
		expect(() => backToDraft(list({ status: "draft" }))).toThrow()
		expect(() => backToDraft(list({ status: "saved" }))).toThrow()
	})
})
