import type { DraftLine } from "#lib/domain/amount-warnings"
import type { GroupRoom } from "#lib/domain/room"
import type { Card, CardLedger, CardPayment, ListLine, PlainDate, PurchaseList } from "#lib/domain/types"

import { compareDates } from "#lib/domain/date"
import { parseAmount } from "#lib/domain/money"

/** 0 for blank text, satang for an amount, null for text that is not money. */
export function lineAmount(text: string): number | null {
	if (text.trim() === "") return 0
	try {
		return parseAmount(text)
	} catch {
		return null
	}
}

/** One DraftLine per card that has a room and a ledger, in card order; planned holds group-mates' plans due by `date` (`allCards` is where group-mates come from). */
export function draftLines(
	cards: Card[],
	amounts: Record<string, number>,
	rooms: Map<string, GroupRoom>,
	ledgers: Map<string, CardLedger>,
	planned: CardPayment[] = [],
	date?: PlainDate,
	allCards: Card[] = cards,
): DraftLine[] {
	const lines: DraftLine[] = []
	for (const card of cards) {
		const room = rooms.get(card.id)
		const ledger = ledgers.get(card.id)
		if (!room || !ledger) continue
		const groupCards = new Set(allCards.filter((c) => c.limitGroupId === card.limitGroupId).map((c) => c.id))
		lines.push({
			card,
			amount: amounts[card.id] ?? 0,
			room,
			ledger,
			planned: planned.filter(
				(p) =>
					p.status === "planned" && groupCards.has(p.cardId) && (date === undefined || compareDates(p.date, date) <= 0),
			),
		})
	}
	return lines
}

/** The line's group room less every amount on the list in that group. */
export function roomAfter(line: DraftLine, lines: DraftLine[]): number {
	let total = 0
	for (const l of lines) {
		if (l.room.group.id === line.room.group.id) total += l.amount
	}
	return line.room.room - total
}

/** A line's note as stored: trimmed, and absent when blank. */
export function withNote(line: ListLine, text: string | undefined): ListLine {
	const note = text?.trim()
	return note ? { ...line, note } : line
}

/** A line's shop as stored: trimmed, and absent when none was picked (DD-238). */
export function withMerchant(line: ListLine, text: string | undefined): ListLine {
	const merchant = text?.trim()
	return merchant ? { ...line, merchant } : line
}

/**
 * One line per order with an amount above zero, in card order then order, each with its note
 * and shop when one was typed or picked.
 */
export function listLines(
	cardIds: string[],
	amounts: Record<string, number[]>,
	notes: Record<string, string[]> = {},
	merchants: Record<string, string[]> = {},
): ListLine[] {
	const lines: ListLine[] = []
	for (const cardId of cardIds) {
		const orders = amounts[cardId] ?? []
		orders.forEach((amount, i) => {
			if (amount > 0) lines.push(withMerchant(withNote({ cardId, amount }, notes[cardId]?.[i]), merchants[cardId]?.[i]))
		})
	}
	return lines
}

/**
 * A draft's lines: every card stays, so a draft is a list of cards with amounts optional. An
 * order is kept when it has an amount, a note or a shop; a card with none keeps one line of 0,
 * which on a draft means no amount yet.
 */
export function keptLines(
	cardIds: string[],
	amounts: Record<string, number[]>,
	notes: Record<string, string[]> = {},
	merchants: Record<string, string[]> = {},
): ListLine[] {
	return cardIds.flatMap((cardId) => {
		const order = (amount: number, i: number) =>
			withMerchant(withNote({ cardId, amount }, notes[cardId]?.[i]), merchants[cardId]?.[i])
		const orders = (amounts[cardId] ?? []).map(order)
		const count = Math.max(orders.length, notes[cardId]?.length ?? 0, merchants[cardId]?.length ?? 0)
		for (let i = orders.length; i < count; i++) orders.push(order(0, i))
		const kept = orders.filter((line) => line.amount > 0 || line.note || line.merchant)
		return kept.length > 0 ? kept : [{ cardId, amount: 0 }]
	})
}

export function composeList(input: {
	id: string
	date: PlainDate
	lines: ListLine[]
	send: boolean
	now: string
}): PurchaseList {
	const base = { id: input.id, date: input.date, lines: input.lines }
	return input.send ? { ...base, status: "sent", sentAt: input.now } : { ...base, status: "draft" }
}

/** `${prefix}-0`, `${prefix}-1`, … one per call. */
export function sequentialIds(prefix: string): () => string {
	let n = 0
	return () => `${prefix}-${n++}`
}
