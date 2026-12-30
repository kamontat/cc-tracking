import type { Card, CardPayment, LimitGroup, LocationRecord, Purchase, PurchaseList } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	exportAge,
	isReady,
	needsYou,
	overRoom,
	READY_DIRS,
	READY_SORTS,
	type ReadyData,
	type ReadyRow,
	readyRows,
	roomFor,
	sortReady,
} from "#lib/domain/home"
import { ledgersFor } from "#lib/domain/ledger"

const TODAY = "2026-10-31"
const locations: LocationRecord[] = [
	{ id: "bangkok", name: "Bangkok", takesPurchases: false },
	{ id: "krabi", name: "Krabi", takesPurchases: true },
]
const g1: LimitGroup = { id: "g1", name: "G1", limit: 100_000_00 }

const mk = (id: string, extra: Partial<Card> = {}): Card => ({
	id,
	name: id,
	last4: "0000",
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
	note: id,
})

const list = (
	id: string,
	status: PurchaseList["status"],
	lines: PurchaseList["lines"],
	date = "2026-10-30",
): PurchaseList => ({ id, date, status, lines })

const data = (
	cards: Card[],
	purchases: Purchase[] = [],
	lists: PurchaseList[] = [],
	payments: CardPayment[] = [],
): ReadyData => ({
	cards,
	groups: [g1],
	ledgers: ledgersFor(cards, purchases, payments, [], TODAY),
	lists,
	locations,
})

describe("readyRows", () => {
	test("ready cards are unarchived, in a purchase place and in a group", () => {
		const { limitGroupId: _none, ...ungrouped } = mk("D")
		const cards: Card[] = [
			mk("A"),
			mk("B", { location: "bangkok" }),
			mk("C", { archived: true }),
			ungrouped,
			mk("E", { limitGroupId: "gone" }),
		]
		expect(isReady(mk("A"), [g1], locations)).toBe(true)
		expect(readyRows(data(cards), TODAY).map((r) => r.card.id)).toEqual(["A"])
	})

	test("a card kept at a custom place that takes purchases is ready", () => {
		const custom: LocationRecord = {
			id: "chiang-mai",
			name: "Chiang Mai",
			takesPurchases: true,
		}
		const cards = [mk("A", { location: "chiang-mai" })]
		expect(readyRows({ ...data(cards), locations: [...locations, custom] }, TODAY).map((r) => r.card.id)).toEqual(["A"])
	})

	test("room is the group's room less sent lists only", () => {
		const a = mk("A")
		const d = data(
			[a],
			[buy("p", "A", "2026-10-28", 30_000_00)],
			[
				list("s", "sent", [{ cardId: "A", amount: 10_000_00 }]),
				list("d", "draft", [{ cardId: "A", amount: 5_000_00 }]),
				list("v", "saved", [{ cardId: "A", amount: 7_000_00 }]),
			],
		)
		const room = roomFor(a, d)
		expect(room?.used).toBe(30_000_00)
		expect(room?.held).toBe(10_000_00)
		expect(room?.room).toBe(60_000_00)
	})

	test("the edited list holds nothing", () => {
		const a = mk("A")
		const d = data([a], [], [list("s", "sent", [{ cardId: "A", amount: 10_000_00 }])])
		expect(roomFor(a, d, "s")?.held).toBe(0)
	})

	test("a row carries the credit its card holds", () => {
		const paid: CardPayment = {
			id: "pay",
			cardId: "A",
			date: "2026-10-01",
			amount: 1_500_00,
			status: "paid",
		}
		const p = [buy("p", "A", "2026-09-10", 1_000_00)]
		const [row] = readyRows(data([mk("A")], p, [], [paid]), TODAY)
		expect(row?.credit).toBe(500_00)
		expect(readyRows(data([mk("A")]), TODAY)[0]?.credit).toBe(0)
	})

	test("a row carries its card's own use, not its group's", () => {
		const p = [buy("p", "A", "2026-09-10", 1_000_00)]
		const rows = readyRows(data([mk("A"), mk("B")], p), TODAY)
		expect(rows.find((r) => r.card.id === "A")?.used).toBe(1_000_00)
		expect(rows.find((r) => r.card.id === "B")?.used).toBe(0)
	})

	test("close and due dates are for buying today", () => {
		const [row] = readyRows(data([mk("A")]), TODAY)
		expect(row?.closeDate).toBe("2026-11-25")
		expect(row?.dueDate).toBe("2026-12-15")
	})

	test("a closed bill still to pay and not yet due gives its due date", () => {
		const a = mk("A")
		const p = [buy("p", "A", "2026-10-10", 4_000_00)]
		expect(readyRows(data([a], p), TODAY)[0]?.billDue).toBe("2026-11-14")
		expect(readyRows(data([a]), TODAY)[0]?.billDue).toBeNull()
		const paid: CardPayment = {
			id: "pay",
			cardId: "A",
			date: "2026-10-28",
			amount: 4_000_00,
			status: "paid",
		}
		expect(readyRows(data([a], p, [], [paid]), TODAY)[0]?.billDue).toBeNull()
		const late = [buy("p", "A", "2026-09-10", 4_000_00)]
		expect(readyRows(data([a], late), TODAY)[0]?.billDue).toBeNull()
	})

	test("an unpaid bill past its due date is overdue", () => {
		const a = mk("A")
		const p = [buy("p", "A", "2026-09-10", 4_000_00)]
		expect(readyRows(data([a], p), TODAY)[0]?.overdue).toBe(true)
		const paid: CardPayment = {
			id: "pay",
			cardId: "A",
			date: "2026-10-01",
			amount: 4_000_00,
			status: "paid",
		}
		expect(readyRows(data([a], p, [], [paid]), TODAY)[0]?.overdue).toBe(false)
	})
})

describe("overRoom", () => {
	const a = mk("A")
	test("a purchase that fits goes over by nothing", () => {
		expect(overRoom(a, data([a]), 40_000_00)).toBe(0)
		expect(overRoom(a, data([a]), 100_000_00)).toBe(0)
	})

	test("a purchase past a positive room goes over by the difference", () => {
		const d = data([a], [buy("p", "A", "2026-10-28", 90_000_00)])
		expect(overRoom(a, d, 25_000_00)).toBe(15_000_00)
	})

	test("with the room already gone, the whole purchase is over, never more", () => {
		const d = data([a], [buy("p", "A", "2026-10-28", 120_000_00)])
		expect(roomFor(a, d)?.room).toBe(-20_000_00)
		expect(overRoom(a, d, 5_000_00)).toBe(5_000_00)
	})

	test("a card in no group goes over nothing", () => {
		const b = mk("B", { limitGroupId: "gone" })
		expect(overRoom(b, data([b]), 5_000_00)).toBe(0)
	})
})

describe("sortReady", () => {
	const row = (id: string, room: number, close: string, due: string): ReadyRow => ({
		card: mk(id),
		room: { room } as unknown as ReadyRow["room"],
		closeDate: close,
		dueDate: due,
		overdue: false,
		billDue: null,
		credit: 0,
		used: 0,
	})
	const rows = [
		row("a", 1, "2026-11-03", "2026-12-01"),
		row("b", 3, "2026-11-01", "2026-12-03"),
		row("c", 2, "2026-11-02", "2026-12-02"),
	]
	const ids = (s: ReadyRow[]) => s.map((r) => r.card.id)

	test("sorts by most room, longest to close, latest due by default", () => {
		expect(READY_SORTS).toEqual(["room", "close", "due"])
		expect(READY_DIRS).toEqual({ room: "desc", close: "desc", due: "desc" })
		expect(ids(sortReady(rows, "room"))).toEqual(["b", "c", "a"])
		expect(ids(sortReady(rows, "close"))).toEqual(["a", "c", "b"])
		expect(ids(sortReady(rows, "due"))).toEqual(["b", "c", "a"])
		expect(ids(rows)).toEqual(["a", "b", "c"])
	})

	test("ascending: least room, soonest to close, soonest due", () => {
		expect(ids(sortReady(rows, "room", "asc"))).toEqual(["a", "c", "b"])
		expect(ids(sortReady(rows, "close", "asc"))).toEqual(["b", "c", "a"])
		expect(ids(sortReady(rows, "due", "asc"))).toEqual(["a", "c", "b"])
	})

	test("equal values fall back to id order, whichever way", () => {
		const same = [row("y", 1, "2026-11-01", "2026-12-01"), row("x", 1, "2026-11-01", "2026-12-01")]
		for (const s of READY_SORTS) {
			expect(ids(sortReady(same, s, "desc"))).toEqual(["x", "y"])
			expect(ids(sortReady(same, s, "asc"))).toEqual(["x", "y"])
		}
	})
})

describe("needsYou", () => {
	test("money at risk first: overdue, late plans, waiting, soon plans, drafts", () => {
		const a = mk("A")
		const d = data(
			[a],
			[buy("p", "A", "2026-09-10", 4_000_00)],
			[list("d", "draft", [{ cardId: "A", amount: 2_00 }]), list("s", "sent", [{ cardId: "A", amount: 3_00 }])],
		)
		const plan = (id: string, date: string): CardPayment => ({
			id,
			cardId: "A",
			date,
			amount: 100,
			status: "planned",
		})
		const items = needsYou(d, TODAY, [plan("soon", "2026-11-02"), plan("late", "2026-10-31")])
		expect(items.map((i) => i.kind)).toEqual(["overdue", "planned", "waiting", "planned", "draft"])
		const ids = items.flatMap((i) => (i.kind === "planned" ? [i.payment.id] : []))
		expect(ids).toEqual(["late", "soon"])
	})

	test("an overdue bill carries its statement's close and due dates", () => {
		const d = data([mk("A")], [buy("p", "A", "2026-09-10", 4_000_00)])
		const [item] = needsYou(d, TODAY)
		expect(item).toMatchObject({
			kind: "overdue",
			closeDate: "2026-09-25",
			dueDate: "2026-10-15",
			remaining: 4_000_00,
		})
	})

	test("an overdue bill carries what was billed and the day its statement started", () => {
		const d = data(
			[mk("A")],
			[buy("p", "A", "2026-09-10", 4_000_00)],
			[],
			[
				{
					id: "x",
					cardId: "A",
					date: "2026-10-01",
					amount: 1_000_00,
					status: "paid",
				},
			],
		)
		const [item] = needsYou(d, TODAY)
		expect(item).toMatchObject({
			kind: "overdue",
			billed: 4_000_00,
			remaining: 3_000_00,
			startDate: "2026-08-26",
		})
	})

	test("overdue bills: most days overdue first, ties by card id", () => {
		const b = mk("B")
		const a = mk("A")
		const c = mk("C")
		const d = data(
			[b, a, c],
			[buy("pb", "B", "2026-09-10", 1_00), buy("pa", "A", "2026-09-10", 1_00), buy("pc", "C", "2026-08-10", 1_00)],
		)
		const cards = needsYou(d, TODAY).flatMap((i) => (i.kind === "overdue" ? [i.card.id] : []))
		expect(cards).toEqual(["C", "A", "B"])
	})

	test("late plans oldest first, soon plans soonest first, ties by id", () => {
		const plan = (id: string, date: string): CardPayment => ({
			id,
			cardId: "A",
			date,
			amount: 100,
			status: "planned",
		})
		const items = needsYou(data([mk("A")]), TODAY, [
			plan("s2", "2026-11-03"),
			plan("s1b", "2026-11-01"),
			plan("s1a", "2026-11-01"),
			plan("l0", "2026-10-31"),
			plan("l2b", "2026-10-20"),
			plan("l2a", "2026-10-20"),
			{ ...plan("paid", "2026-10-01"), status: "paid" },
		])
		expect(items.flatMap((i) => (i.kind === "planned" ? [i.payment.id] : []))).toEqual([
			"l2a",
			"l2b",
			"l0",
			"s1a",
			"s1b",
			"s2",
		])
	})

	test("waiting and draft lists: oldest list date first, ties by id", () => {
		const line = [{ cardId: "A", amount: 1_00 }]
		const items = needsYou(
			data(
				[mk("A")],
				[],
				[
					list("d2", "draft", line, "2026-10-29"),
					list("d1", "draft", line, "2026-10-01"),
					list("wb", "sent", line, "2026-10-20"),
					list("wc", "sent", line, "2026-10-28"),
					list("wa", "sent", line, "2026-10-20"),
				],
			),
			TODAY,
		)
		expect(items.map((i) => (i.kind === "waiting" || i.kind === "draft" ? i.list.id : ""))).toEqual([
			"wa",
			"wb",
			"wc",
			"d1",
			"d2",
		])
	})

	test("needs you lists overdue, then waiting, then drafts", () => {
		const a = mk("A")
		const z = mk("Z", { archived: true })
		const d = data(
			[a, z],
			[buy("p", "A", "2026-09-10", 4_000_00), buy("q", "Z", "2026-09-10", 1_000_00)],
			[
				list("v", "saved", [{ cardId: "A", amount: 1_00 }]),
				list("d", "draft", [{ cardId: "A", amount: 2_00 }]),
				list("s", "sent", [{ cardId: "A", amount: 3_00 }]),
			],
		)
		const items = needsYou(d, TODAY)
		expect(items.map((i) => i.kind)).toEqual(["overdue", "waiting", "draft"])
		const overdue = items[0]
		if (overdue?.kind !== "overdue") throw new Error("expected overdue")
		expect(overdue.days).toBe(16)
		expect(overdue.dueDate).toBe("2026-10-15")
		expect(overdue.remaining).toBe(4_000_00)
	})

	test("planned payments due within 3 days sit after overdue, before drafts; later ones wait", () => {
		const a = mk("A")
		const d = data([a], [buy("p", "A", "2026-09-10", 4_000_00)], [list("d", "draft", [{ cardId: "A", amount: 2_00 }])])
		const plan = (id: string, date: string): CardPayment => ({
			id,
			cardId: "A",
			date,
			amount: 100,
			status: "planned",
		})
		const items = needsYou(d, TODAY, [plan("far", "2026-11-05"), plan("edge", "2026-11-03"), plan("old", "2026-10-24")])
		expect(items.map((i) => i.kind)).toEqual(["overdue", "planned", "planned", "draft"])
		const ids = items.flatMap((i) => (i.kind === "planned" ? [i.payment.id] : []))
		expect(ids).toEqual(["old", "edge"])
	})

	test("a quiet day needs nothing", () => {
		expect(needsYou(data([mk("A")]), TODAY)).toEqual([])
	})
})

describe("needsYou: annual fees (DD-237)", () => {
	const waive = { rules: [{ goal: "times" as const, target: 12 }], match: "all" as const }
	/** A fee billed in `month`; on 31 Oct 2026 a December fee's year ends 30 Nov (30 days), a February one 31 Jan (92). */
	const feeCard = (id: string, month: number, extra: Partial<Card> = {}): Card =>
		mk(id, { annualFee: { amount: 5_000_00, month, waive }, ...extra })
	const feeIds = (items: ReturnType<typeof needsYou>) => items.flatMap((i) => (i.kind === "fee" ? [i.card.id] : []))

	test("a waiver still to meet that ends within 60 days needs you; one ending in 90 days doesn't", () => {
		const d = { ...data([feeCard("A", 12), feeCard("B", 2)]), purchases: [buy("p", "A", "2026-03-01", 100)] }
		const items = needsYou(d, TODAY)
		expect(feeIds(items)).toEqual(["A"])
		const [item] = items
		if (item?.kind !== "fee") throw new Error("expected fee")
		expect(item.progress.daysLeft).toBe(30)
		expect(item.progress.rules.map((r) => [r.done, r.met])).toEqual([[1, false]])
	})

	test("a met waiver, a fee that can't be waived, an archived card and a card with no fee need nothing", () => {
		const met = feeCard("M", 12, {
			annualFee: {
				amount: 5_000_00,
				month: 12,
				waive: { rules: [{ goal: "times" as const, target: 1 }], match: "all" },
			},
		})
		const fixed = feeCard("F", 12, { annualFee: { amount: 5_000_00, month: 12 } })
		const archived = feeCard("X", 12, { archived: true })
		const d = { ...data([met, fixed, archived, mk("N")]), purchases: [buy("p", "M", "2026-03-01", 100)] }
		expect(needsYou(d, TODAY)).toEqual([])
	})

	test("a fee billed this month, unmet, needs you", () => {
		const items = needsYou({ ...data([feeCard("A", 10)]), purchases: [] }, TODAY)
		const [item] = items
		if (item?.kind !== "fee") throw new Error("expected fee")
		expect(item.progress.year.billing).toBe(true)
		expect(item.progress.daysLeft).toBe(0)
	})

	test("fees come last, soonest year end first, then by card id; no purchases given counts none", () => {
		const d = data(
			[feeCard("C", 12), feeCard("B", 12), feeCard("Z", 10), feeCard("A", 1)],
			[],
			[list("d", "draft", [{ cardId: "A", amount: 2_00 }])],
		)
		const items = needsYou(d, TODAY)
		expect(items.map((i) => i.kind)).toEqual(["draft", "fee", "fee", "fee"])
		// A's year ends 31 Dec, 61 days off; Z's ended 30 Sep and bills now.
		expect(feeIds(items)).toEqual(["Z", "B", "C"])
	})
})

describe("needsYou: cards not updated for a while (DD-259)", () => {
	/** A card last saved `days` days before 31 Oct 2026, at 10:00 Bangkok. */
	const savedAgo = (id: string, days: number, extra: Partial<Card> = {}): Card => {
		const at = new Date("2026-10-31T03:00:00Z")
		at.setUTCDate(at.getUTCDate() - days)
		return mk(id, { updatedAt: at.toISOString(), ...extra })
	}
	const staleIds = (items: ReturnType<typeof needsYou>) => items.flatMap((i) => (i.kind === "stale" ? [i.card.id] : []))

	test("a card not saved for 90 days or more needs you, with its days and the day it was saved", () => {
		const items = needsYou(data([savedAgo("A", 90), savedAgo("B", 89), savedAgo("C", 200)]), TODAY)
		expect(staleIds(items)).toEqual(["C", "A"])
		expect(items[1]).toMatchObject({ kind: "stale", days: 90, updated: "2026-08-02" })
	})

	test("the saved day is Bangkok's: a save at 23:30 UTC counts as the next day", () => {
		const card = mk("A", { updatedAt: "2026-08-01T23:30:00.000Z" })
		expect(needsYou(data([card]), TODAY)).toMatchObject([{ kind: "stale", updated: "2026-08-02", days: 90 }])
	})

	test("an archived card, a card saved before stamps and an unreadable stamp need nothing", () => {
		const d = data([savedAgo("X", 120, { archived: true }), mk("N"), mk("U", { updatedAt: "not a time" })])
		expect(needsYou(d, TODAY)).toEqual([])
	})

	test("stale cards come after the annual fees, the longest unsaved first, then by card id", () => {
		const fee = mk("F", {
			annualFee: { amount: 5_000_00, month: 12, waive: { rules: [{ goal: "times", target: 12 }], match: "all" } },
		})
		const items = needsYou(
			{ ...data([savedAgo("B", 100), savedAgo("A", 100), savedAgo("C", 150), fee]), purchases: [] },
			TODAY,
		)
		expect(items.map((i) => i.kind)).toEqual(["fee", "stale", "stale", "stale"])
		expect(staleIds(items)).toEqual(["C", "A", "B"])
	})
})

describe("exportAge and needsYou: export reminders (DD-258)", () => {
	test("under 7 days needs nothing; 7, 14 and 30 days or more each step up", () => {
		expect(exportAge("2026-10-25", TODAY)).toBeNull()
		expect(exportAge("2026-10-24", TODAY)).toEqual({ days: 7, step: 7 })
		expect(exportAge("2026-10-18", TODAY)).toEqual({ days: 13, step: 7 })
		expect(exportAge("2026-10-17", TODAY)).toEqual({ days: 14, step: 14 })
		expect(exportAge("2026-10-02", TODAY)).toEqual({ days: 29, step: 14 })
		expect(exportAge("2026-10-01", TODAY)).toEqual({ days: 30, step: 30 })
		expect(exportAge("2026-01-01", TODAY)).toEqual({ days: 303, step: 30 })
	})

	test("never exported counts as the longest step", () => {
		expect(exportAge(null, TODAY)).toEqual({ days: null, step: 30 })
	})

	test("an old export needs you, last, after the annual fees", () => {
		const fee = mk("F", {
			annualFee: { amount: 1_000_00, month: 12, waive: { rules: [{ goal: "times", target: 1 }], match: "all" } },
		})
		const items = needsYou({ ...data([fee]), purchases: [] }, TODAY, [], "2026-10-17")
		expect(items.map((i) => i.kind)).toEqual(["fee", "backup"])
		expect(items.at(-1)).toEqual({ kind: "backup", lastExport: "2026-10-17", days: 14, step: 14 })
	})

	test("a recent export, no card stored, or no export date given needs nothing", () => {
		expect(needsYou(data([mk("A")]), TODAY, [], "2026-10-30")).toEqual([])
		expect(needsYou(data([]), TODAY, [], null)).toEqual([])
		expect(needsYou(data([mk("A")]), TODAY)).toEqual([])
	})

	test("cards never exported need you", () => {
		expect(needsYou(data([mk("A")]), TODAY, [], null)).toEqual([
			{ kind: "backup", lastExport: null, days: null, step: 30 },
		])
	})
})

test("a stale card comes before the export reminder, which stays last (DD-258, DD-259)", () => {
	const card = mk("A", { updatedAt: "2026-07-01T03:00:00.000Z" })
	expect(needsYou(data([card]), TODAY, [], null).map((i) => i.kind)).toEqual(["stale", "backup"])
})
