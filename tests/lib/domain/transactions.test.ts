import type { Card, CardPayment, Purchase, PurchaseList } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	byDay,
	DEFAULT_LISTS_FILTER,
	DEFAULT_TX_FILTER,
	entriesSummary,
	filterEntries,
	filterLists,
	groupEntries,
	LISTS_GROUPS,
	ledgerEntries,
	listGroups,
	listRows,
	monthSummary,
	sortEntries,
	summaryRange,
	TX_DIRS,
	TX_GROUPS,
	TX_SORTS,
	type TxEntry,
} from "#lib/domain/transactions"

const TODAY = "2026-10-31"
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
const buy = (id: string, extra: Partial<Purchase> = {}): Purchase => ({
	id,
	cardId: "a",
	date: "2026-10-10",
	amount: 100,
	note: "",
	...extra,
})
const pay = (id: string, extra: Partial<CardPayment> = {}): CardPayment => ({
	id,
	cardId: "a",
	date: "2026-10-10",
	amount: 100,
	status: "paid",
	...extra,
})
const cards = [mk("a"), mk("b")]
const ids = (entries: TxEntry[]) => entries.map((e) => (e.kind === "purchase" ? e.purchase.id : e.payment.id))

describe("ledgerEntries", () => {
	test("purchases and paid payments; planned ones are left out", () => {
		const out = ledgerEntries(cards, [buy("p1")], [pay("m1"), pay("m2", { status: "planned" })])
		expect(ids(out).sort()).toEqual(["m1", "p1"])
		expect(out[0]?.card?.id).toBe("a")
	})

	test("an unknown card leaves card undefined", () => {
		const out = ledgerEntries([], [buy("p1")], [])
		expect(out[0]?.card).toBeUndefined()
	})
})

describe("filterEntries", () => {
	const entries = ledgerEntries(
		cards,
		[
			buy("p1", { amount: 4_123_000, note: "ตั๋วเครื่องบิน" }),
			buy("p2", { cardId: "b", date: "2026-09-02", note: "Lunch" }),
		],
		[
			pay("m1", { amount: 500, date: "2026-10-31" }),
			pay("m2", { amount: 700, date: "2026-10-30", note: "From savings" }),
		],
	)
	const f = (extra: Partial<typeof DEFAULT_TX_FILTER>) =>
		ids(filterEntries(entries, { ...DEFAULT_TX_FILTER, ...extra }, TODAY))

	test("default keeps everything", () => {
		expect(f({}).length).toBe(4)
	})
	test("search finds the amount as printed or as digits", () => {
		expect(f({ q: "41230" })).toEqual(["p1"])
		expect(f({ q: "฿41,230" })).toEqual(["p1"])
	})
	test("a query without a digit never matches by the printed amount", () => {
		expect(f({ q: "," })).toEqual([])
		expect(f({ q: "฿" })).toEqual([])
		expect(f({ q: "." })).toEqual([])
		expect(f({ q: ",," })).toEqual([])
		expect(f({ q: ". ," })).toEqual([])
	})
	test("search finds Thai notes, card names and ignores case", () => {
		expect(f({ q: "เครื่องบิน" })).toEqual(["p1"])
		expect(f({ q: "LUNCH" })).toEqual(["p2"])
		expect(f({ q: "name b" })).toEqual(["p2"])
	})
	test("search finds a payment by its note", () => {
		expect(f({ q: "savings" })).toEqual(["m2"])
	})
	test("search finds a purchase by its shop, ignoring case", () => {
		const shopCards = cards.map((c) => ({ ...c, shops: [{ id: "s1", name: "Big C" }] }))
		const shopped = ledgerEntries(shopCards, [buy("p3", { note: "milk", shopId: "s1" }), buy("p4", { note: "" })], [])
		expect(ids(filterEntries(shopped, { ...DEFAULT_TX_FILTER, q: "big c" }, TODAY))).toEqual(["p3"])
	})
	test("type and card narrow", () => {
		expect(f({ types: ["payment"] }).sort()).toEqual(["m1", "m2"])
		expect(f({ cards: ["b"] })).toEqual(["p2"])
	})
	test("range month uses the preset", () => {
		expect(f({ range: "month" }).sort()).toEqual(["m1", "m2", "p1"])
	})
	test("a backwards custom range is normalised", () => {
		expect(f({ range: "custom", from: "2026-10-31", to: "2026-10-01" }).sort()).toEqual(["m1", "m2", "p1"])
	})
})

describe("sortEntries and byDay", () => {
	const entries = ledgerEntries(
		cards,
		[
			buy("p1", {
				date: "2026-10-10",
				addedAt: "2026-10-10T01:00:00.000Z",
				amount: 300,
			}),
			buy("p2", {
				date: "2026-10-10",
				addedAt: "2026-10-10T02:00:00.000Z",
				amount: 100,
			}),
			buy("p3", { date: "2026-10-12", amount: 200 }),
		],
		[pay("m1", { date: "2026-10-10", amount: 900 })],
	)
	test("date, descending: newest day first, purchases latest added first, then payments", () => {
		expect(ids(sortEntries(entries, "date", "desc"))).toEqual(["p3", "p2", "p1", "m1"])
	})
	test("date, ascending, reverses the days but not the order within a day", () => {
		expect(ids(sortEntries(entries, "date", "asc"))).toEqual(["p2", "p1", "m1", "p3"])
	})
	test("amount orders biggest first descending and smallest first ascending", () => {
		expect(ids(sortEntries(entries, "amount", "desc"))).toEqual(["m1", "p1", "p3", "p2"])
		expect(ids(sortEntries(entries, "amount", "asc"))).toEqual(["p2", "p3", "p1", "m1"])
	})
	test("the fields and their default directions", () => {
		expect(TX_SORTS).toEqual(["date", "amount"])
		expect(TX_DIRS).toEqual({ date: "desc", amount: "desc" })
	})
	test("byDay keeps order", () => {
		const days = byDay(sortEntries(entries, "date", "desc"))
		expect(days.map((d) => d.date)).toEqual(["2026-10-12", "2026-10-10"])
		expect(ids(days[1]?.entries ?? [])).toEqual(["p2", "p1", "m1"])
	})
	test("groupEntries by day follows the date sort's direction, rows kept in their order", () => {
		expect(TX_GROUPS).toEqual(["day", "card", "none"])
		const desc = groupEntries(sortEntries(entries, "date", "desc"), "day", "date", "desc")
		expect(desc?.map((g) => [g.key, ids(g.entries)])).toEqual([
			["day:2026-10-12", ["p3"]],
			["day:2026-10-10", ["p2", "p1", "m1"]],
		])
		expect(desc?.[0]).toMatchObject({ kind: "day", date: "2026-10-12" })
		const asc = groupEntries(sortEntries(entries, "date", "asc"), "day", "date", "asc")
		expect(asc?.map((g) => g.key)).toEqual(["day:2026-10-10", "day:2026-10-12"])
	})
	test("groupEntries by day under an amount sort: newest day first, amounts inside", () => {
		const rows = sortEntries(entries, "amount", "asc")
		expect(groupEntries(rows, "day", "amount", "asc")?.map((g) => [g.key, ids(g.entries)])).toEqual([
			["day:2026-10-12", ["p3"]],
			["day:2026-10-10", ["p2", "p1", "m1"]],
		])
	})
	test("groupEntries by card: a section per card by id; none is flat", () => {
		const both = ledgerEntries(cards, [buy("p1", { cardId: "b" }), buy("p2", { cardId: "a" })], [])
		const groups = groupEntries(both, "card", "date", "desc")
		expect(groups?.map((g) => [g.key, ids(g.entries)])).toEqual([
			["card:a", ["p2"]],
			["card:b", ["p1"]],
		])
		expect(groups?.[0]).toMatchObject({ kind: "card", cardId: "a" })
		expect(groupEntries(both, "none", "date", "desc")).toBeNull()
	})
})

describe("monthSummary", () => {
	test("counts only this month, and nets payments against purchases", () => {
		const purchases = [buy("p1", { amount: 1000 }), buy("p2", { date: "2026-09-30", amount: 5000 })]
		const payments = [pay("m1", { amount: 200 }), pay("m2", { date: "2026-09-01", amount: 700 })]
		const entries = ledgerEntries(cards, purchases, payments)
		expect(monthSummary(entries, TODAY)).toEqual({ count: 2, purchases: 1000, payments: 200, net: -800 })
	})
})

describe("entriesSummary", () => {
	test("sums the entries given, whatever their month: the count, purchases, payments and net", () => {
		const purchases = [buy("p1", { amount: 1000 }), buy("p2", { date: "2026-09-30", amount: 5000 })]
		const payments = [pay("m1", { amount: 7000 })]
		const entries = ledgerEntries(cards, purchases, payments)
		expect(entriesSummary(entries)).toEqual({ count: 3, purchases: 6000, payments: 7000, net: 1000 })
		expect(entriesSummary([])).toEqual({ count: 0, purchases: 0, payments: 0, net: 0 })
	})
})

describe("summaryRange", () => {
	const none = { q: "", types: [], cards: [], range: "", from: "", to: "" } as const
	const entries = ledgerEntries(
		cards,
		[buy("p1", { date: "2026-10-03" }), buy("p2", { date: "2026-09-20" })],
		[pay("m1", { date: "2026-10-12" })],
	)
	test("no date filter: the matching entries' first and last days", () => {
		expect(summaryRange(entries, none, TODAY)).toEqual({ from: "2026-09-20", to: "2026-10-12" })
	})
	test("a preset is its own range, whatever the entries span", () => {
		expect(summaryRange(entries, { ...none, range: "month" }, TODAY)).toEqual({ from: "2026-10-01", to: "2026-10-31" })
	})
	test("a custom range open on one side takes that side from the entries", () => {
		expect(summaryRange(entries, { ...none, range: "custom", from: "2026-09-01" }, TODAY)).toEqual({
			from: "2026-09-01",
			to: "2026-10-12",
		})
		expect(summaryRange(entries, { ...none, range: "custom", to: "2026-10-05" }, TODAY)).toEqual({
			from: "2026-09-20",
			to: "2026-10-05",
		})
	})
	test("no entries and no date filter: no range", () => {
		expect(summaryRange([], none, TODAY)).toBeNull()
	})
})

describe("listRows", () => {
	const list = (id: string, date: string, status: PurchaseList["status"]): PurchaseList => ({
		id,
		date,
		status,
		lines: [],
	})
	const lists = [list("x", "2026-10-01", "draft"), list("y", "2026-10-05", "saved"), list("z", "2026-10-03", "sent")]
	test("newest first; empty filter is all", () => {
		expect(listRows(lists, []).map((l) => l.id)).toEqual(["y", "z", "x"])
		expect(listRows(lists, ["sent", "draft"]).map((l) => l.id)).toEqual(["z", "x"])
	})
})

describe("listGroups", () => {
	const list = (id: string, date: string, status: PurchaseList["status"]): PurchaseList => ({
		id,
		date,
		status,
		lines: [],
	})
	const lists = [
		list("s1", "2026-10-05", "saved"),
		list("d1", "2026-10-01", "draft"),
		list("s2", "2026-10-07", "saved"),
		list("w1", "2026-10-03", "sent"),
		list("d2", "2026-10-04", "draft"),
		list("s3", "2026-10-05", "saved"),
	]
	const shape = (filter: PurchaseList["status"][]) =>
		listGroups(lists, filter).map((g) => [g.key, g.lists.map((l) => l.id)])

	test("drafts, then waiting, then saved lists by date, newest first", () => {
		expect(shape([])).toEqual([
			["draft", ["d2", "d1"]],
			["sent", ["w1"]],
			["saved:2026-10-07", ["s2"]],
			["saved:2026-10-05", ["s3", "s1"]],
		])
	})

	test("a status ticked keeps only its groups, and an empty group is left out", () => {
		expect(shape(["sent", "saved"])).toEqual([
			["sent", ["w1"]],
			["saved:2026-10-07", ["s2"]],
			["saved:2026-10-05", ["s3", "s1"]],
		])
		expect(listGroups([list("d1", "2026-10-01", "draft")], [])).toEqual([
			{ key: "draft", status: "draft", lists: [list("d1", "2026-10-01", "draft")] },
		])
	})

	test("by month: a section per month, newest first, every status together", () => {
		const more = [...lists, list("s4", "2026-09-30", "saved")]
		expect(LISTS_GROUPS).toEqual(["status", "month", "none"])
		expect(listGroups(more, [], "month").map((g) => [g.key, g.lists.map((l) => l.id)])).toEqual([
			["month:2026-10", ["s2", "s3", "s1", "d2", "w1", "d1"]],
			["month:2026-09", ["s4"]],
		])
		expect(listGroups(more, [], "month")[0]).toMatchObject({ month: "2026-10" })
	})

	test("none: one section of every list, newest first", () => {
		expect(listGroups(lists, [], "none").map((g) => [g.key, g.lists.map((l) => l.id)])).toEqual([
			["all", ["s2", "s3", "s1", "d2", "w1", "d1"]],
		])
		expect(listGroups([], [], "none")).toEqual([])
	})

	test("a saved group carries its date", () => {
		expect(listGroups([list("s1", "2026-10-05", "saved")], [])[0]).toMatchObject({
			key: "saved:2026-10-05",
			status: "saved",
			date: "2026-10-05",
		})
	})
})

describe("filterLists", () => {
	const cards = [
		mk("A", { name: "SCB Krabi", last4: "1029", shops: [{ id: "s1", name: "Central" }] }),
		mk("B", { name: "KBank Fuel", last4: "4412" }),
	]
	const list = (id: string, date: string, status: PurchaseList["status"], lines: PurchaseList["lines"]) =>
		({ id, date, status, lines }) as PurchaseList
	const lists = [
		list("d1", "2026-10-31", "draft", [{ cardId: "A", amount: 100, shopId: "s1" }]),
		list("w1", "2026-10-28", "sent", [{ cardId: "B", amount: 100, note: "diesel" }]),
		list("s1", "2026-09-30", "saved", [
			{ cardId: "A", amount: 100, made: true },
			{ cardId: "B", amount: 100, made: false },
		]),
	]
	const ids = (filter: Partial<typeof DEFAULT_LISTS_FILTER>) =>
		filterLists(lists, { ...DEFAULT_LISTS_FILTER, ...filter }, cards, TODAY).map((l) => l.id)

	test("no filter keeps every list", () => {
		expect(ids({})).toEqual(["d1", "w1", "s1"])
	})

	test("search matches a line's shop (DD-238)", () => {
		expect(ids({ q: "central" })).toEqual(["d1"])
	})

	test("status keeps the lists in any status ticked", () => {
		expect(ids({ status: ["sent", "saved"] })).toEqual(["w1", "s1"])
	})

	test("card keeps a list with any of the cards on it", () => {
		expect(ids({ cards: ["B"] })).toEqual(["w1", "s1"])
	})

	test("date keeps lists dated in the range, a preset or from and to", () => {
		expect(ids({ range: "month" })).toEqual(["d1", "w1"])
		expect(ids({ range: "custom", from: "2026-09-01", to: "2026-09-30" })).toEqual(["s1"])
	})

	test("search matches a card's id, name or last 4, or a line's note, ignoring case", () => {
		expect(ids({ q: "scb" })).toEqual(["d1", "s1"])
		expect(ids({ q: "4412" })).toEqual(["w1", "s1"])
		expect(ids({ q: "DIESEL" })).toEqual(["w1"])
		expect(ids({ q: "  " })).toEqual(["d1", "w1", "s1"])
		expect(ids({ q: "nothing" })).toEqual([])
	})
})
