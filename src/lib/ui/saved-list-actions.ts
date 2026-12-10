import type { Purchase, PurchaseList } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"

import { isLocked, listPurchasesOf } from "#lib/domain/saved-list"
import { MessageError } from "#lib/i18n/error"

/*
 * The writes that change a saved list or a purchase it made (DD-224, DD-226). A saved list is
 * locked: only developer mode edits or deletes it, or its purchases. A purchase entered by hand
 * is never locked. Each is a plain storage call; the page wraps it in its own guard.
 */

async function everyPurchase(repo: Repository): Promise<Purchase[]> {
	const purchases: Purchase[] = []
	for (const card of await repo.listCards()) purchases.push(...(await repo.listPurchases(card.id)))
	return purchases
}

/** The purchase as stored now, by card and id, or a refusal when it is gone. */
async function storedPurchase(repo: Repository, purchase: Purchase): Promise<Purchase> {
	const found = (await repo.listPurchases(purchase.cardId)).find((p) => p.id === purchase.id)
	if (!found) throw new MessageError("card.error.purchaseMissing")
	return found
}

/**
 * _Delete list_ on a saved list (DD-226): its purchases go first, then the list, so a delete that
 * stops part-way leaves the list to delete again. The draft its unmade lines went to and every
 * payment stay. Refused while developer mode is off, and for a list that is not saved or is gone.
 */
export async function deleteSavedList(repo: Repository, id: string, developerMode: boolean): Promise<void> {
	if (!developerMode) throw new MessageError("card.error.purchaseLocked")
	const list = (await repo.listPurchaseLists()).find((l) => l.id === id)
	if (!list) throw new MessageError("purchaseList.missing")
	if (list.status !== "saved") throw new MessageError("purchaseList.error.notSaved")
	for (const purchase of listPurchasesOf(list, await everyPurchase(repo))) {
		await repo.deletePurchase(purchase.cardId, purchase.id)
	}
	await repo.deletePurchaseList(id)
}

/**
 * Deletes a purchase, from the card statement or from its saved list's line (DD-226). One from a
 * saved list still stored needs developer mode: its line first records what it cost (`actual`),
 * then the purchase goes, so the list says _Deleted · was ฿X_. If the delete stops after the
 * record, the purchase still stands and the line reads it as before. Any other purchase is
 * simply deleted.
 */
export async function deletePurchaseRecord(
	repo: Repository,
	purchase: Purchase,
	developerMode: boolean,
): Promise<void> {
	const stored = await storedPurchase(repo, purchase)
	const lists = await repo.listPurchaseLists()
	if (isLocked(stored, lists, developerMode)) throw new MessageError("card.error.purchaseLocked")
	const list = stored.listId ? lists.find((l) => l.id === stored.listId && l.status === "saved") : undefined
	if (list) await recordCost(repo, list, stored)
	await repo.deletePurchase(stored.cardId, stored.id)
}

/** Writes `purchase`'s amount on the saved line that points at it, when it is not there yet. */
async function recordCost(repo: Repository, list: PurchaseList, purchase: Purchase): Promise<void> {
	let changed = false
	const lines = list.lines.map((line) => {
		if (line.purchaseId !== purchase.id || line.actual === purchase.amount) return line
		changed = true
		return { ...line, actual: purchase.amount }
	})
	if (changed) await repo.savePurchaseList({ ...list, lines })
}

/**
 * Saves an edit to a stored purchase. One from a saved list still stored needs developer mode
 * (DD-224) and keeps its list, whatever the form sent; one entered by hand needs nothing.
 */
export async function saveEditedPurchase(repo: Repository, purchase: Purchase, developerMode: boolean): Promise<void> {
	const stored = await storedPurchase(repo, purchase)
	if (isLocked(stored, await repo.listPurchaseLists(), developerMode))
		throw new MessageError("card.error.purchaseLocked")
	const { listId: _listId, ...rest } = purchase
	await repo.savePurchase(stored.listId ? { ...rest, listId: stored.listId } : rest)
}
