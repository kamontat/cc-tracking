import { describe, expect, it } from "vitest"

import {
	DATA_KINDS,
	dataKindOf,
	EVERYTHING,
	inScope,
	isEverything,
	monthsBefore,
	recordDate,
	scopeOf,
	withCards,
} from "#lib/domain/data-scope"

const purchase = { id: "p1", cardId: "1", date: "2026-03-10", amount: 100, note: "" }
const payment = { id: "y1", cardId: "1", date: "2026-05-01", amount: 100, status: "paid" as const }
const list = { id: "l1", date: "2026-01-02", status: "saved" as const, lines: [] }
const dates = { cardId: "1", period: "2026-02", closeDate: "2026-02-10", dueDate: "2026-03-02" }

describe("dataKindOf", () => {
	it("puts the records a card is made of under cards", () => {
		expect(["owner", "location", "limitGroup", "card"].map((kind) => dataKindOf(kind as never))).toEqual([
			"cards",
			"cards",
			"cards",
			"cards",
		])
	})

	it("puts a statement's frozen dates with the purchases, and each other kind under its own", () => {
		expect(dataKindOf("purchase")).toBe("purchases")
		expect(dataKindOf("statementDates")).toBe("purchases")
		expect(dataKindOf("payment")).toBe("payments")
		expect(dataKindOf("list")).toBe("lists")
	})
})

describe("recordDate", () => {
	it("dates purchases, payments and lists by their day, and frozen dates by the close", () => {
		expect(recordDate("purchase", purchase)).toBe("2026-03-10")
		expect(recordDate("payment", payment)).toBe("2026-05-01")
		expect(recordDate("list", list)).toBe("2026-01-02")
		expect(recordDate("statementDates", dates)).toBe("2026-02-10")
	})

	it("gives no date to cards and the records they name", () => {
		expect(recordDate("card", { id: "1" } as never)).toBeUndefined()
		expect(recordDate("location", { id: "krabi" } as never)).toBeUndefined()
	})
})

describe("inScope", () => {
	it("takes every record when the scope is everything", () => {
		expect(inScope("purchase", purchase, EVERYTHING)).toBe(true)
		expect(inScope("owner", { id: "KC", name: "KC" }, EVERYTHING)).toBe(true)
	})

	it("leaves out a kind not ticked", () => {
		const scope = scopeOf(["cards"])
		expect(inScope("purchase", purchase, scope)).toBe(false)
		expect(inScope("statementDates", dates, scope)).toBe(false)
		expect(inScope("card", { id: "1" } as never, scope)).toBe(true)
	})

	it("keeps a dated record only from `from` to `to`, both days in", () => {
		const scope = scopeOf(DATA_KINDS, { from: "2026-03-10", to: "2026-05-01" })
		expect(inScope("purchase", purchase, scope)).toBe(true)
		expect(inScope("payment", payment, scope)).toBe(true)
		expect(inScope("list", list, scope)).toBe(false)
		expect(inScope("statementDates", dates, scope)).toBe(false)
	})

	it("never leaves out an undated record for its period", () => {
		const scope = scopeOf(DATA_KINDS, { from: "2030-01-01" })
		expect(inScope("card", { id: "1" } as never, scope)).toBe(true)
	})
})

describe("isEverything", () => {
	it("is every kind at any date", () => {
		expect(isEverything(EVERYTHING)).toBe(true)
		expect(isEverything(scopeOf(["cards", "purchases", "payments"]))).toBe(false)
		expect(isEverything(scopeOf(DATA_KINDS, { to: "2026-01-01" }))).toBe(false)
	})
})

describe("withCards", () => {
	it("adds cards when a record kind is ticked, since records need their cards", () => {
		expect(withCards(["purchases"])).toEqual(["cards", "purchases"])
		expect(withCards(["lists", "cards"])).toEqual(["cards", "lists"])
	})

	it("leaves no kind as no kind", () => {
		expect(withCards([])).toEqual([])
	})
})

describe("monthsBefore", () => {
	it("goes back whole months to the same day", () => {
		expect(monthsBefore("2026-12-29", 3)).toBe("2026-09-29")
		expect(monthsBefore("2026-12-29", 12)).toBe("2025-12-29")
	})

	it("clamps a day past the end of the month it lands in", () => {
		expect(monthsBefore("2026-05-31", 3)).toBe("2026-02-28")
	})
})
