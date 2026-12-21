import type { Card, Purchase } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import { memoryStorage, sampleCard } from "#lib/storage/contract"
import { migrateShopIds, SHOP_IDS_MIGRATION_KEY } from "#lib/storage/migrate-shop-ids"
import { InMemoryRepository } from "#lib/storage/repository"

describe("migrateShopIds", () => {
	test("moves stored shop names onto ids once, then sets the marker and does nothing", async () => {
		const repo = new InMemoryRepository()
		const storage = memoryStorage()
		const card = {
			...sampleCard({ id: "5" }),
			annualFee: {
				amount: 100,
				month: 3,
				waive: { match: "all", rules: [{ goal: "times", target: 1, shop: "Shell" }] },
			},
		} as unknown as Card
		await repo.saveCard(card)
		await repo.savePurchase({
			id: "p1",
			cardId: "5",
			date: "2026-12-01",
			amount: 100,
			note: "",
			merchant: "shell",
		} as Purchase)
		await migrateShopIds(repo, storage)
		const [saved] = await repo.listCards()
		expect(saved?.shops).toEqual([{ id: "s1", name: "Shell" }])
		expect(saved?.annualFee?.waive?.rules[0]).toEqual({ goal: "times", target: 1, shopId: "s1" })
		expect((await repo.listPurchases("5"))[0]).toMatchObject({ shopId: "s1" })
		expect(storage.getItem(SHOP_IDS_MIGRATION_KEY)).not.toBeNull()

		await repo.savePurchase({
			id: "p2",
			cardId: "5",
			date: "2026-12-02",
			amount: 1,
			note: "",
			merchant: "x",
		} as Purchase)
		await migrateShopIds(repo, storage)
		expect((await repo.listPurchases("5")).find((p) => p.id === "p2")).toHaveProperty("merchant", "x")
	})
})
