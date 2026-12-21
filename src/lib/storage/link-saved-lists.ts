import type { ListLine, Purchase } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"

import { linkedLines } from "#lib/domain/saved-list"

/**
 * Links every saved list to the purchases it made, once per load and after a restore (DC-19,
 * DD-225). Each made line points at its purchase (`purchaseId`; one not linked yet gets
 * `<list id>-k`, as the reply wrote it) and each such purchase points back (`listId`), on
 * whatever card it now sits. The purchase holds what was spent, so a line whose purchase is
 * found drops its own `actual`; a line whose purchase was deleted keeps it, as what it cost.
 * Running it again changes nothing.
 */
export async function linkSavedLists(repo: Repository): Promise<void> {
	const lists = (await repo.listPurchaseLists()).filter((list) => list.status === "saved")
	if (lists.length === 0) return
	const purchases: Purchase[] = []
	for (const card of await repo.listCards()) purchases.push(...(await repo.listPurchases(card.id)))
	const byId = new Map<string, Purchase[]>()
	for (const p of purchases) byId.set(p.id, [...(byId.get(p.id) ?? []), p])

	for (const list of lists) {
		try {
			let changed = false
			const lines = linkedLines(list).map((line, index): ListLine => {
				if (line !== list.lines[index]) changed = true
				if (!line.made || !line.purchaseId) return line
				const found = (byId.get(line.purchaseId) ?? []).find((p) => !p.listId || p.listId === list.id)
				if (!found || line.actual === undefined) return line
				changed = true
				const { actual: _actual, ...rest } = line
				return rest
			})
			for (const line of lines) {
				if (!line.made || !line.purchaseId) continue
				for (const p of byId.get(line.purchaseId) ?? []) {
					if (p.listId) continue
					p.listId = list.id
					await repo.savePurchase(p, { raw: true })
				}
			}
			if (changed) await repo.savePurchaseList({ ...list, lines }, { raw: true })
		} catch (failure) {
			// One list that will not write must not hold back the rest, nor the page behind it.
			console.error(failure)
		}
	}
}
