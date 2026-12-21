import type { Card, FeeRule, ListLine, Purchase, PurchaseList, Shop } from "#lib/domain/types"

import { sameShopName } from "#lib/domain/annual-fee"

/** A record as version 6 and 7 stored it, with a shop's name where an id now goes. */
type Named = { merchant?: unknown }
type NamedRule = FeeRule & { shop?: unknown }

const nameOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/** The next free id on a card's shop list: `s` and one past the highest number used. */
function nextShopId(shops: readonly Shop[]): string {
	const used = shops.map((shop) => Number(/^s(\d+)$/.exec(shop.id)?.[1] ?? 0))
	return `s${Math.max(0, ...used) + 1}`
}

/** A shop list that grows as names are met, keeping the first spelling of each. */
class ShopList {
	shops: Shop[]
	grew = false
	constructor(shops: readonly Shop[]) {
		this.shops = [...shops]
	}
	idOf(name: string): string {
		const found = this.shops.find((shop) => sameShopName(shop.name, name))
		if (found) return found.id
		const shop = { id: nextShopId(this.shops), name }
		this.shops.push(shop)
		this.grew = true
		return shop.id
	}
}

/** `record` without its `merchant`, pointing at the shop that name is on `list` when given. */
function adopted<T extends Named>(record: T, list: ShopList | undefined): Omit<T, "merchant"> & { shopId?: string } {
	const { merchant, ...rest } = record
	const name = nameOf(merchant)
	return name && list ? { ...rest, shopId: list.idOf(name) } : rest
}

/**
 * Moves records saved with shop names (backup versions 6 and 7, and the browser before DD-238
 * gave shops ids) onto ids: each card's rule `shop` and each purchase's and list line's
 * `merchant` becomes the id of the card's shop by that name (trimmed, any case), added to the
 * card's `shops` when missing. A name on a record whose card is not among `cards` is dropped.
 * Records with no name come back as the same objects, so a caller can tell what changed.
 */
export function adoptShopNames(
	cards: readonly Card[],
	purchases: readonly Purchase[],
	lists: readonly PurchaseList[],
): { cards: Card[]; purchases: Purchase[]; lists: PurchaseList[] } {
	const shopLists = new Map<string, ShopList>()
	const rulesOf = new Map<string, FeeRule[]>()
	for (const card of cards) {
		const list = new ShopList(card.shops ?? [])
		shopLists.set(card.id, list)
		const rules = card.annualFee?.waive?.rules as NamedRule[] | undefined
		if (!rules?.some((rule) => "shop" in rule)) continue
		rulesOf.set(
			card.id,
			rules.map((rule) => {
				const { shop, ...rest } = rule
				const name = nameOf(shop)
				return name ? { ...rest, shopId: list.idOf(name) } : rest
			}),
		)
		list.grew = true
	}

	const nextPurchases = purchases.map((purchase) =>
		"merchant" in purchase
			? (adopted(purchase as Purchase & Named, shopLists.get(purchase.cardId)) as Purchase)
			: purchase,
	)
	const nextLists = lists.map((list) =>
		list.lines.some((line) => "merchant" in line)
			? {
					...list,
					lines: list.lines.map((line) =>
						"merchant" in line ? (adopted(line as ListLine & Named, shopLists.get(line.cardId)) as ListLine) : line,
					),
				}
			: list,
	)

	const nextCards = cards.map((card) => {
		const list = shopLists.get(card.id)
		if (!list?.grew) return card
		const rules = rulesOf.get(card.id)
		const fee = card.annualFee
		return {
			...card,
			...(fee?.waive && rules ? { annualFee: { ...fee, waive: { ...fee.waive, rules } } } : {}),
			...(list.shops.length > 0 ? { shops: list.shops } : {}),
		}
	})
	return { cards: nextCards, purchases: nextPurchases, lists: nextLists }
}
