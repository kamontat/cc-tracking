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
import { deleteCutoff, deleteRows, exportRows, periodScope } from "#lib/ui/data-panels"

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
	test("an age counts back, custom takes its day, and any date reaches today", () => {
		expect(deleteCutoff("1y", "", "2026-12-29")).toBe("2025-12-29")
		expect(deleteCutoff("custom", "2026-03-01", "2026-12-29")).toBe("2026-03-01")
		expect(deleteCutoff("", "", "2026-12-29")).toBe("2026-12-30")
		expect(deleteCutoff("custom", "", "2026-12-29")).toBe("2026-12-30")
	})
})

describe("deleteRows", () => {
	const plan = {
		purchaseIds: ["a", "b"],
		paymentIds: [{ cardId: "k1", id: "y" }],
		trimmed: [],
		listIds: [],
		frozenPeriods: [],
	}

	test("Paid off only says the purchases are paid off and the payments are what paid them", () => {
		setLocale("en")
		expect(deleteRows(plan, new Set(["purchases", "payments", "lists"]), "paid", "2025-12-29")).toEqual([
			{ key: "purchases", title: "Purchases", count: 2, sub: "Paid off, from before 29 Dec 2025" },
			{ key: "payments", title: "Payments", count: 1, sub: "That paid them off, from before 29 Dec 2025" },
			{ key: "lists", title: "Purchase lists", count: 0, sub: "Saved, from before 29 Dec 2025" },
		])
	})

	test("Everything matching says planned payments stay; any date says so", () => {
		setLocale("en")
		expect(deleteRows(plan, new Set(["payments"]), "all", null)).toEqual([
			{ key: "payments", title: "Payments", count: 1, sub: "Paid, at any date · planned ones stay" },
		])
	})
})
