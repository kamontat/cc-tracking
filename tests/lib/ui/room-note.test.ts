import type { GroupRoom } from "#lib/domain/room"
import type { LimitGroup } from "#lib/domain/types"

import { afterEach, expect, test } from "vitest"

import { setLocale } from "#lib/i18n/index"
import { roomLevel, roomNote, roomShare } from "#lib/ui/room-note"

afterEach(() => setLocale("en"))

const group: LimitGroup = { id: "g", name: "G", limit: 100_000_00 }
const room = (used: number, held = 0): GroupRoom => ({
	group,
	used,
	available: group.limit - used,
	held,
	room: group.limit - used - held,
	level: "within",
	sharedWith: 0,
})

test("the level reads the card's own use, but past the group's limit every card is over", () => {
	expect(roomLevel(room(79_000_00), 79_000_00)).toBe("within")
	expect(roomLevel(room(80_000_00), 80_000_00)).toBe("high")
	// Another card in the group used it: this card is still within.
	expect(roomLevel(room(95_000_00), 0)).toBe("within")
	expect(roomLevel(room(100_000_00, 1), 0)).toBe("over")
})

test("the rail's share is the card's own use of the limit, never past the full width", () => {
	expect(roomShare(room(50_000_00), 50_000_00)).toBe(50)
	expect(roomShare(room(50_000_00), 0)).toBe(0)
	expect(roomShare(room(121_065_00), 121_065_00)).toBe(100)
})

test("the word: over limit, the card's N% used, credit, else nothing", () => {
	expect(roomNote(room(121_065_00), 0, 0)).toEqual({ text: "over limit", tone: "bad" })
	expect(roomNote(room(92_000_00), 92_000_00, 500_00)).toEqual({ text: "92% used", tone: "warn" })
	expect(roomNote(room(92_000_00), 0, 500_00)).toEqual({ text: "credit ฿500.00", tone: null })
	expect(roomNote(room(92_000_00), 0, 0)).toBeNull()
	expect(roomNote(room(10_000_00), 10_000_00, 0)).toBeNull()
	setLocale("th")
	expect(roomNote(room(121_065_00), 0, 0)?.text).toBe("เกินวงเงิน")
})
