import { afterEach, describe, expect, test } from "vitest"

import { resetLocale, setLocale } from "#lib/i18n/index"
import {
	sampleCard,
	sampleCardPayment,
	sampleLimitGroup,
	sampleLocation,
	sampleOwner,
	samplePurchase,
	samplePurchaseList,
} from "#lib/storage/contract"
import {
	beforeProblems,
	deleteCutoff,
	deleteRows,
	everythingRows,
	exportRows,
	periodProblems,
	periodScope,
} from "#lib/ui/data-panels"

afterEach(() => resetLocale())

const backup = () => ({
	version: 9 as const,
	exportedAt: "2026-12-29T00:00:00.000Z",
	limitGroups: [sampleLimitGroup()],
	cards: [sampleCard(), sampleCard({ id: "k2", archived: true })],
	purchases: [samplePurchase({ date: "2025-01-03" }), samplePurchase({ id: "p2", date: "2026-12-28" })],
	payments: [sampleCardPayment(), sampleCardPayment({ id: "cp2", status: "planned" as const })],
	statementDates: [],
	lists: [samplePurchaseList()],
	locations: [sampleLocation()],
	owners: [sampleOwner()],
	deleted: [],
})

describe("periodScope", () => {
	test("a preset counts back from today; custom takes the days typed; none is any date", () => {
		expect(periodScope(["cards"], "3m", "", "", "2026-12-29")).toEqual({ kinds: ["cards"], from: "2026-09-29" })
		expect(periodScope(["cards"], "1y", "", "", "2026-12-29")).toEqual({ kinds: ["cards"], from: "2025-12-29" })
		expect(periodScope(["cards"], "custom", "2026-01-01", "2026-02-01", "2026-12-29")).toEqual({
			kinds: ["cards"],
			from: "2026-01-01",
			to: "2026-02-01",
		})
		expect(periodScope(["purchases", "cards"], "", "", "", "2026-12-29")).toEqual({ kinds: ["cards", "purchases"] })
	})
})

describe("exportRows", () => {
	test("a row per kind the copy holds, each with its count and what it spans", () => {
		setLocale("en")
		expect(exportRows(backup())).toEqual([
			{ key: "cards", title: "Cards", count: 2, sub: "1 archived · 1 limit group, 1 location, 1 owner" },
			{ key: "purchases", title: "Purchases", count: 2, sub: "03 Jan 2025 to 28 Dec 2026" },
			{ key: "payments", title: "Payments", count: 2, sub: "01 Oct 2026 · 1 planned" },
			{ key: "lists", title: "Purchase lists", count: 1, sub: "05 Oct 2026" },
		])
	})

	test("only the kinds in the copy's scope", () => {
		setLocale("en")
		const rows = exportRows({ ...backup(), purchases: [], payments: [], lists: [], scope: { kinds: ["cards"] } })
		expect(rows.map((row) => row.key)).toEqual(["cards"])
	})
})

describe("deleteCutoff", () => {
	test("an age counts back, custom takes its day, and all reaches today", () => {
		expect(deleteCutoff("1y", "", "2026-12-29")).toBe("2025-12-29")
		expect(deleteCutoff("custom", "2026-03-01", "2026-12-29")).toBe("2026-03-01")
		expect(deleteCutoff("all", "", "2026-12-29")).toBe("2026-12-30")
		expect(deleteCutoff("custom", "", "2026-12-29")).toBe("2026-12-30")
	})
})

describe("periodProblems", () => {
	test("a custom period needs a day, and its end on or after its start", () => {
		setLocale("en")
		expect(periodProblems("3m", "", "")).toEqual({})
		expect(periodProblems("custom", "", "")).toEqual({ from: "Pick a day." })
		expect(periodProblems("custom", "2026-02-01", "2026-01-01")).toEqual({ to: "The end comes before the start." })
		expect(periodProblems("custom", "2026-01-01", "")).toEqual({})
		expect(beforeProblems("custom", "")).toEqual({ to: "Pick a day." })
		expect(beforeProblems("all", "")).toEqual({})
	})
})

describe("deleteRows", () => {
	const data = {
		cards: [sampleCard()],
		purchases: [samplePurchase({ id: "a" }), samplePurchase({ id: "b", amount: 5_000 }), samplePurchase({ id: "c" })],
		payments: [sampleCardPayment({ id: "y", amount: 20_000 })],
		frozen: [],
		lists: [],
	}
	const plan = {
		purchaseIds: ["a", "b"],
		paymentIds: [{ cardId: "k1", id: "y" }],
		trimmed: [],
		listIds: [],
		frozenPeriods: [],
	}

	test("Paid off only says the purchases are paid off and the payments are what paid them", () => {
		setLocale("en")
		const rows = deleteRows(plan, data, new Set(["purchases", "payments", "lists"]), "paid", "2025-12-29")
		expect(rows.map((row) => [row.key, row.count, row.sub])).toEqual([
			["purchases", 2, "Paid off, from before 29 Dec 2025"],
			["payments", 1, "That paid them off, from before 29 Dec 2025"],
			["lists", 0, "Saved, from before 29 Dec 2025"],
		])
	})

	test("each row opens on the records that go, named as the restore preview names them", () => {
		setLocale("en")
		const [purchases] = deleteRows(plan, data, new Set(["purchases"]), "all", null)
		expect(purchases?.items?.map((item) => [item.label, item.act, item.badge])).toEqual([
			["05 Sep 2026 · ฿100.00 · KBank Visa", "delete", "Delete"],
			["05 Sep 2026 · ฿50.00 · KBank Visa", "delete", "Delete"],
		])
		expect(purchases?.more).toBe(0)
	})

	test("a payment cut down rather than deleted is listed with its new amount", () => {
		setLocale("en")
		const cut = { ...plan, paymentIds: [], trimmed: [sampleCardPayment({ id: "y", amount: 5_000 })] }
		const [, payments] = deleteRows(cut, data, new Set(["purchases"]), "paid", null)
		expect(payments?.count).toBe(0)
		expect(payments?.items?.map((item) => [item.act, item.diffs])).toEqual([["update", ["Amount: ฿200.00 → ฿50.00"]]])
	})

	test("Everything matching says planned payments stay; any date says so", () => {
		setLocale("en")
		const rows = deleteRows(plan, data, new Set(["payments"]), "all", null)
		expect(rows.map((row) => [row.key, row.count, row.sub])).toEqual([
			["payments", 1, "Paid, at any date · planned ones stay"],
		])
	})
})

describe("everythingRows", () => {
	test("counts and lists every card, purchase, payment and list", () => {
		setLocale("en")
		const rows = everythingRows({
			cards: [sampleCard()],
			purchases: [samplePurchase()],
			payments: [],
			frozen: [],
			lists: [samplePurchaseList()],
		})
		expect(rows.map((row) => [row.key, row.count, row.items?.length])).toEqual([
			["cards", 1, 1],
			["purchases", 1, 1],
			["payments", 0, 0],
			["lists", 1, 1],
		])
		expect(rows[0]?.items?.[0]?.label).toBe("KBank Visa ·4821")
	})
})
