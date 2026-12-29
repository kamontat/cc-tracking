import type { Card, LimitGroup } from "#lib/domain/types"

import { expect, test } from "vitest"

import { feeProgress } from "#lib/domain/annual-fee"
import { setLocale } from "#lib/i18n/index"
import { feeTag, lastFour, tilePattern, tileTone } from "#lib/ui/card-tile"

const card = (o: Partial<Card> = {}): Card => ({
	id: "A",
	name: "Card A",
	last4: "4821",
	location: "bangkok",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
	...o,
})
const group = (color: unknown): LimitGroup => ({ id: "g1", name: "SCB", limit: 100, owner: "KC", color }) as LimitGroup

test("the last 4 behind dots, or nothing without one", () => {
	expect(lastFour(card())).toBe("•••• 4821")
	expect(lastFour(card({ last4: "" }))).toBe("")
})

test("the tile wears its group's colour; no group, a missing one or a bad colour wears none", () => {
	expect(tileTone(card(), [group("teal")])).toBe("teal")
	expect(tileTone(card(), [group("nope")])).toBeUndefined()
	expect(tileTone(card({ limitGroupId: "gone" }), [group("teal")])).toBeUndefined()
	const { limitGroupId: _, ...bare } = card()
	expect(tileTone(bare, [group("teal")])).toBeUndefined()
	expect(tileTone(undefined, [group("teal")])).toBeUndefined()
})

test("the fee tag: days left on a waiver still to meet within 60 days, or charged while billing", () => {
	const waive = { rules: [{ goal: "times" as const, target: 2 }], match: "all" as const }
	const fee = (month: number, today: string, o: Partial<Card> = {}) =>
		feeTag(feeProgress(card({ annualFee: { amount: 500_00, month, waive }, ...o }), [], today))
	expect(fee(12, "2026-10-31")).toBe("Fee · 30 days left")
	expect(fee(12, "2026-11-29")).toBe("Fee · 1 day left")
	expect(fee(12, "2026-12-05")).toBe("Fee · Charged this month")
	expect(fee(12, "2026-08-01")).toBeUndefined()
	expect(feeTag(feeProgress(card({ annualFee: { amount: 500_00, month: 12 } }), [], "2026-11-20"))).toBeUndefined()
	expect(feeTag(feeProgress(card(), [], "2026-11-20"))).toBeUndefined()
	setLocale("th")
	try {
		expect(fee(12, "2026-10-31")).toBe("ค่าธรรมเนียม · เหลือ 30 วัน")
	} finally {
		setLocale("en")
	}
})

test("the tile's pattern: its group's, left off when plain or when the tile wears no colour", () => {
	const patterned = (pattern: unknown) => ({ ...group("teal"), pattern }) as LimitGroup
	expect(tilePattern(card(), [patterned("dots")])).toBe("dots")
	expect(tilePattern(card(), [patterned("plain")])).toBeUndefined()
	expect(tilePattern(card(), [patterned("nope")])).toBeUndefined()
	expect(tilePattern(card(), [{ ...patterned("dots"), color: "nope" } as unknown as LimitGroup])).toBeUndefined()
	expect(tilePattern(undefined, [patterned("dots")])).toBeUndefined()
})
