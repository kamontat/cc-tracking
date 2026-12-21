import type { Purchase } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"

import { adoptShopNames } from "#lib/domain/shop-ids"

/** Where `migrateShopIds` records that it finished, so it never runs again. */
export const SHOP_IDS_MIGRATION_KEY = "cc:migration:shop-ids"

/**
 * The once-only startup step (DD-238): moves the cards, purchases and list lines this browser
 * saved with shop names onto the cards' shop ids (`adoptShopNames`), writing raw only what
 * changed, then sets the marker. A restore converts its file as it reads it.
 */
export async function migrateShopIds(repo: Repository, storage: Pick<Storage, "getItem" | "setItem">): Promise<void> {
	if (storage.getItem(SHOP_IDS_MIGRATION_KEY) !== null) return
	const cards = await repo.listCards()
	const purchases: Purchase[] = []
	for (const card of cards) purchases.push(...(await repo.listPurchases(card.id)))
	const lists = await repo.listPurchaseLists()
	const next = adoptShopNames(cards, purchases, lists)
	for (const [index, card] of next.cards.entries()) if (card !== cards[index]) await repo.saveCard(card, { raw: true })
	for (const [index, purchase] of next.purchases.entries()) {
		if (purchase !== purchases[index]) await repo.savePurchase(purchase, { raw: true })
	}
	for (const [index, list] of next.lists.entries()) {
		if (list !== lists[index]) await repo.savePurchaseList(list, { raw: true })
	}
	storage.setItem(SHOP_IDS_MIGRATION_KEY, "done")
}
