import type { GroupRoom } from "#lib/domain/room"

import { usageShare } from "#lib/domain/limit"
import { formatAmount } from "#lib/domain/money"
import { t } from "#lib/i18n/index"

/** From this share of the limit in use, a row says it instead of the room. */
export const WARN_PCT = 80

/** How full a card is: the tile rail's colour, and the bars' on the limit pages. */
export type RoomLevel = "within" | "high" | "over"

/** The tone of the word under a room amount: warning from `WARN_PCT`, danger past the limit. */
export type RoomTone = "warn" | "bad"

/** The word under a card's room amount, and its tone, if any. */
export type RoomNote = { text: string; tone: RoomTone | null }

/** A card's own use (`cardUse`) as a share of its group's limit, rounded, never below 0. */
const cardPct = (room: GroupRoom, used: number): number =>
	room.group.limit > 0 ? Math.max(0, Math.round((used / room.group.limit) * 100)) : 0

/**
 * Over once the group's `used + held` passes the limit (the room is below zero): then no card in
 * it can spend. Else high once the card's own use reaches `WARN_PCT` of the limit.
 */
export function roomLevel(room: GroupRoom, used: number): RoomLevel {
	if (room.room < 0) return "over"
	return cardPct(room, used) >= WARN_PCT ? "high" : "within"
}

/** The rail's width: the card's own use as a share of the group's limit, 0 to 100. */
export const roomShare = (room: GroupRoom, used: number): number => usageShare(used, room.group.limit)

/**
 * What a card says after its group's room (every card tile): *over limit* in the danger tone
 * past the group's limit, the card's own *N% used* in the warn tone from `WARN_PCT`, else the
 * credit the card holds when it has any, else nothing.
 */
export function roomNote(room: GroupRoom, used: number, credit: number): RoomNote | null {
	const level = roomLevel(room, used)
	if (level === "over") return { text: t("cards.page.over"), tone: "bad" }
	if (level === "high") return { text: t("cards.page.used", { pct: cardPct(room, used) }), tone: "warn" }
	if (credit > 0) return { text: t("cards.page.credit", { amount: formatAmount(credit) }), tone: null }
	return null
}
