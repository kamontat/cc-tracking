import type { Card, CardPayment, ListLine, PlainDate, Purchase, PurchaseList, StatementDates } from "#lib/domain/types"

import { cardLedger } from "#lib/domain/ledger"

/*
 * A saved list and the purchases it made (DD-224, DD-225). The purchase is the one record of
 * what was bought; a saved list's made line only points at it (`purchaseId`), and the purchase
 * points back (`listId`). A saved list is read through its purchases, so an edit or a delete made
 * on the card statement shows on the list, and one made from the list is the same single write.
 */

/**
 * `list`'s lines with each made line of a saved list pointing at its purchase. One not linked yet
 * (saved before the link was stored) gets `<list id>-k`, k counting made lines from 0, the id the
 * reply wrote it under (DD-66). Any other list's lines come back as they are.
 */
export function linkedLines(list: PurchaseList): ListLine[] {
	if (list.status !== "saved") return list.lines
	let k = 0
	return list.lines.map((line) => {
		if (!line.made) return line
		const id = `${list.id}-${k++}`
		return line.purchaseId ? line : { ...line, purchaseId: id }
	})
}

/** The stored purchases saved list `list` made, on whatever card they now sit. */
export function listPurchasesOf(list: PurchaseList, purchases: readonly Purchase[]): Purchase[] {
	const ids = new Set(list.lines.flatMap((line) => (line.made && line.purchaseId ? [line.purchaseId] : [])))
	return purchases.filter((p) => p.listId === list.id && ids.has(p.id))
}

/**
 * Every list as it reads: a saved list's made line takes its purchase's card, amount (`actual`,
 * when not the planned one), note, shop and, when it differs from the list's, its date (`on`). A made
 * line whose purchase is gone is marked `gone` and keeps the `actual` it cost. Other lists, and
 * lines with no link, are as stored.
 */
export function liveLists(lists: readonly PurchaseList[], purchases: readonly Purchase[]): PurchaseList[] {
	const byId = new Map<string, Purchase>()
	for (const p of purchases) if (p.listId) byId.set(`${p.listId}/${p.id}`, p)
	return lists.map((list) => {
		if (list.status !== "saved") return list
		const lines = list.lines.map((line): ListLine => {
			if (!line.made || !line.purchaseId) return line
			const purchase = byId.get(`${list.id}/${line.purchaseId}`)
			if (!purchase) return { ...line, gone: true }
			const { actual: _actual, note: _note, merchant: _merchant, ...rest } = line
			return {
				...rest,
				cardId: purchase.cardId,
				...(purchase.amount !== line.amount ? { actual: purchase.amount } : {}),
				...(purchase.note ? { note: purchase.note } : {}),
				...(purchase.merchant ? { merchant: purchase.merchant } : {}),
				...(purchase.date !== list.date ? { on: purchase.date } : {}),
			}
		})
		return { ...list, lines }
	})
}

/**
 * Whether `purchase` may not be edited or deleted: it came from a saved list still stored, and
 * developer mode is off (DD-224). A purchase entered by hand, or one whose list is gone (cleaned
 * up as old data), is never locked.
 */
export function isLocked(purchase: Purchase, lists: readonly PurchaseList[], developerMode: boolean): boolean {
	if (developerMode || !purchase.listId) return false
	return lists.some((list) => list.id === purchase.listId && list.status === "saved")
}

/**
 * The money already paid that would become credit, per card, if `going` were deleted: each
 * card's ledger before and after, compared (DD-226). Only cards whose credit grows are listed.
 */
export function creditShift(
	cards: readonly Card[],
	purchases: readonly Purchase[],
	payments: readonly CardPayment[],
	frozen: readonly StatementDates[],
	going: readonly Purchase[],
	today: PlainDate,
): { cardId: string; amount: number }[] {
	const gone = new Set(going.map((p) => `${p.cardId}/${p.id}`))
	const left = purchases.filter((p) => !gone.has(`${p.cardId}/${p.id}`))
	const touched = new Set(going.map((p) => p.cardId))
	return cards.flatMap((card) => {
		if (!touched.has(card.id)) return []
		const before = cardLedger(card, [...purchases], [...payments], [...frozen], today).credit
		const after = cardLedger(card, left, [...payments], [...frozen], today).credit
		return after > before ? [{ cardId: card.id, amount: after - before }] : []
	})
}
