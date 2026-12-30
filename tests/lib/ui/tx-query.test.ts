import { describe, expect, test } from "vitest"

import { DEFAULT_TRENDS_VIEW } from "#lib/domain/trends"
import {
	DEFAULT_LEDGER_VIEW,
	DEFAULT_LISTS_VIEW,
	LEDGER_ADDRESS,
	type LedgerView,
	LISTS_ADDRESS,
	type ListsView,
	readLedgerView,
	readListsView,
	readTrendsTab,
	readTrendsView,
	TRENDS_ADDRESS,
	TRENDS_TABS,
	trendsLedgerLink,
	writeLedgerView,
	writeListsView,
	writeTrendsView,
} from "#lib/ui/tx-query"

describe("the Trends tab's address (/transactions/trends, DD-232)", () => {
	const places = ["krabi", "bangkok"]

	test("is /transactions/trends, and its defaults write as an empty string and read back", () => {
		expect(TRENDS_ADDRESS).toBe("/transactions/trends")
		expect(writeTrendsView(DEFAULT_TRENDS_VIEW)).toBe("")
		expect(readTrendsView("", places)).toEqual(DEFAULT_TRENDS_VIEW)
	})

	test("writes only what differs, and reads it back", () => {
		const view = {
			q: "kbank",
			locations: ["bangkok"],
			owners: ["NT"],
			range: "all" as const,
		}
		const search = writeTrendsView(view, "cards")
		expect(search).toBe("?q=kbank&f.locations=bangkok&f.owners=NT&f.range=all&tab=cards")
		expect(readTrendsView(search, places)).toEqual(view)
		expect(readTrendsTab(search)).toBe("cards")
		expect(writeTrendsView({ ...DEFAULT_TRENDS_VIEW, range: 3 })).toBe("?f.range=3")
		expect(writeTrendsView(DEFAULT_TRENDS_VIEW, "overview")).toBe("")
	})

	test("reads unknown values as the defaults, and ignores the retired f.shows", () => {
		expect(readTrendsView("?f.range=7&f.shows=payment&f.locations=mars", places)).toEqual(DEFAULT_TRENDS_VIEW)
		expect(readTrendsTab("?tab=everything")).toBe("overview")
		expect(TRENDS_TABS).toEqual(["overview", "spending", "payments", "cards"])
	})

	test("links a month to the ledger, over its dates", () => {
		expect(trendsLedgerLink({ start: "2026-11-01", end: "2026-11-30" })).toBe(
			"/transactions?f.range=custom&f.from=2026-11-01&f.to=2026-11-30",
		)
	})
})

describe("the Ledger tab's address (/transactions)", () => {
	test("is /transactions, and its defaults write as an empty string and read back", () => {
		expect(LEDGER_ADDRESS).toBe("/transactions")
		expect(writeLedgerView(DEFAULT_LEDGER_VIEW)).toBe("")
		expect(readLedgerView("")).toEqual(DEFAULT_LEDGER_VIEW)
	})

	test("round trips every field, filters under f., the repeating ones repeated", () => {
		const view: LedgerView = {
			filter: {
				q: "ตั๋ว & lunch",
				types: ["purchase", "payment"],
				cards: ["12.3", "k1.2"],
				range: "custom",
				from: "2026-10-01",
				to: "2026-10-31",
			},
			sort: "amount",
			dir: "asc",
			by: "card",
		}
		const search = writeLedgerView(view)
		expect(search).toBe(
			"?q=%E0%B8%95%E0%B8%B1%E0%B9%8B%E0%B8%A7+%26+lunch&f.types=purchase&f.types=payment&f.cards=12.3&f.cards=k1.2&f.range=custom&f.from=2026-10-01&f.to=2026-10-31&sort=amount&dir=asc&by=card",
		)
		expect(readLedgerView(search)).toEqual(view)
	})

	test("unknown values fall back to defaults, and the retired keys are ignored", () => {
		expect(readLedgerView("?sort=zzz&dir=up&f.range=forever&f.types=bogus&f.from=notadate&by=month")).toEqual(
			DEFAULT_LEDGER_VIEW,
		)
		expect(readLedgerView("?view=lists&type=payment&card=A&range=week&from=2026-10-01&to=2026-10-02")).toEqual(
			DEFAULT_LEDGER_VIEW,
		)
	})

	test("the open card's key is not a filter", () => {
		expect(readLedgerView("?card=12.3").filter.cards).toEqual([])
	})

	test("sorts by date or amount, each with its own default direction", () => {
		expect(DEFAULT_LEDGER_VIEW).toMatchObject({ sort: "date", dir: "desc", by: "day" })
		expect(readLedgerView("?sort=amount")).toMatchObject({ sort: "amount", dir: "desc" })
		expect(readLedgerView("?dir=asc")).toMatchObject({ sort: "date", dir: "asc" })
		expect(writeLedgerView({ ...DEFAULT_LEDGER_VIEW, dir: "asc" })).toBe("?dir=asc")
		expect(writeLedgerView({ ...DEFAULT_LEDGER_VIEW, sort: "amount", dir: "desc" })).toBe("?sort=amount")
		for (const old of ["new", "old", "big", "small"]) {
			expect(readLedgerView(`?sort=${old}`)).toMatchObject({ sort: "date", dir: "desc" })
		}
	})

	test("a card picked twice is kept once", () => {
		expect(readLedgerView("?f.cards=A&f.cards=A&f.cards=").filter.cards).toEqual(["A"])
	})
})

describe("the Lists tab's address (/transactions/lists)", () => {
	test("is /transactions/lists, and its defaults write as an empty string and read back", () => {
		expect(LISTS_ADDRESS).toBe("/transactions/lists")
		expect(writeListsView(DEFAULT_LISTS_VIEW)).toBe("")
		expect(readListsView("")).toEqual(DEFAULT_LISTS_VIEW)
	})

	test("round trips every field: q, f.statuses, f.cards, f.range, f.from, f.to and by", () => {
		const view: ListsView = {
			filter: {
				q: "fuel & stamps",
				status: ["draft", "saved"],
				cards: ["12.3", "7"],
				range: "custom",
				from: "2026-11-01",
				to: "2026-11-09",
			},
			by: "month",
		}
		const search = writeListsView(view)
		expect(search).toBe(
			"?q=fuel+%26+stamps&f.statuses=draft&f.statuses=saved&f.cards=12.3&f.cards=7&f.range=custom&f.from=2026-11-01&f.to=2026-11-09&by=month",
		)
		expect(readListsView(search)).toEqual(view)
	})

	test("unknown values fall back to defaults, and the retired keys are ignored", () => {
		expect(readListsView("?f.statuses=x&f.range=forever&f.from=nope&by=card")).toEqual(DEFAULT_LISTS_VIEW)
		expect(readListsView("?lq=fuel&status=sent&lcard=A&lrange=week&lfrom=2026-11-01&lby=month")).toEqual(
			DEFAULT_LISTS_VIEW,
		)
	})

	test("groups by status by default; the open list's key is not a filter", () => {
		expect(DEFAULT_LISTS_VIEW.by).toBe("status")
		expect(writeListsView({ ...DEFAULT_LISTS_VIEW, by: "none" })).toBe("?by=none")
		expect(readListsView("?list=abc&card=7")).toEqual(DEFAULT_LISTS_VIEW)
	})
})
