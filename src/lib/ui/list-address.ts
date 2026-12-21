import { LISTS_ADDRESS } from "#lib/ui/tx-query"

/**
 * A purchase list's addresses (RD-26, DD-246): every list is written, edited and answered in its
 * panel. A new list is the panel's builder on the Lists tab (`/transactions/lists?list=new`, with
 * its cards as `cards`); a stored list opens its panel (`/transactions/lists?list=<id>`), whose
 * _Edit_ and _Record reply_ open their form in place, not in the address.
 */

/** The `list` that names a new list's builder; never a stored list's id. */
export const NEW_LIST = "new"

/** A new purchase list for `cardIds`, one `cards` key each, in the order given. */
export function newListAddress(cardIds: string[]): string {
	const query = new URLSearchParams({ list: NEW_LIST })
	for (const id of cardIds) query.append("cards", id)
	return `${LISTS_ADDRESS}?${query}`
}

/** The Lists tab with the list open in its panel. */
export const listPanelAddress = (id: string) => `${LISTS_ADDRESS}?${new URLSearchParams({ list: id })}`

/**
 * Where a list form goes after a write: a list's summary (the one just saved, or the one it merged
 * into), a list straight on its edit form (a duplicate, a list moved back to draft), or away, the
 * panel closed (a deleted draft, a cancelled list).
 */
export type ListLeave = { to: "list"; id: string } | { to: "edit"; id: string } | { to: "lists" }

/**
 * The add-a-card sheet over the builder: its picker, or one card's orders. Null when no sheet is
 * open. Not in the address (DD-195).
 */
export type ListSheet = { kind: "pick" } | { kind: "card"; cardId: string } | null
