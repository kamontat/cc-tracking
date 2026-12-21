import { describe, expect, test } from "vitest"

import { assignGroupColors } from "#lib/storage/assign-group-colors"
import { memoryStorage, sampleCard, sampleLimitGroup, samplePurchase, samplePurchaseList } from "#lib/storage/contract"
import { linkSavedLists } from "#lib/storage/link-saved-lists"
import { migrateLocations } from "#lib/storage/migrate-locations"
import { migrateOwners } from "#lib/storage/migrate-owners"
import { InMemoryRepository } from "#lib/storage/repository"
import { seedLocations } from "#lib/storage/seed-locations"
import { seedOwners } from "#lib/storage/seed-owners"

/**
 * The starting seeds and the startup repairs write raw (DD-239): a record they add has no
 * `updatedAt`, and one they change keeps the stamp it had, so a fresh or repaired browser never
 * counts as newer than a backup.
 */
const clockRepo = () => new InMemoryRepository({ now: () => new Date("2026-12-01T00:00:00.000Z") })
const OLD = "2020-01-01T00:00:00.000Z"

describe("seeds and repairs write raw", () => {
	test("the starting locations and owners carry no stamp", async () => {
		const repo = clockRepo()
		await seedLocations(repo, memoryStorage())
		await seedOwners(repo, memoryStorage())
		for (const record of [...(await repo.listLocations()), ...(await repo.listOwners())]) {
			expect(record.updatedAt).toBeUndefined()
		}
	})

	test("a card moved to a stored location keeps its stamp", async () => {
		const repo = clockRepo()
		await repo.saveLocation({ id: "krabi", name: "Krabi", takesPurchases: true }, { raw: true })
		await repo.saveCard(sampleCard({ location: "gone", updatedAt: OLD }), { raw: true })
		await migrateLocations(repo, memoryStorage())
		expect((await repo.getCard("k1"))?.updatedAt).toBe(OLD)
		expect((await repo.listLocations()).every((l) => l.updatedAt === undefined)).toBe(true)
	})

	test("a group pointed at an owner keeps its stamp", async () => {
		const repo = clockRepo()
		await repo.saveLimitGroup(sampleLimitGroup({ owner: "nobody", updatedAt: OLD }), { raw: true })
		await migrateOwners(repo)
		expect((await repo.listLimitGroups())[0]?.updatedAt).toBe(OLD)
		expect((await repo.listOwners()).every((o) => o.updatedAt === undefined)).toBe(true)
	})

	test("a group given a colour keeps its stamp", async () => {
		const repo = clockRepo()
		await repo.saveLimitGroup(sampleLimitGroup({ updatedAt: OLD }), { raw: true })
		await assignGroupColors(repo)
		const [group] = await repo.listLimitGroups()
		expect(group?.color).toBeDefined()
		expect(group?.updatedAt).toBe(OLD)
	})

	test("linking a saved list keeps the stamps", async () => {
		const repo = clockRepo()
		await repo.saveCard(sampleCard(), { raw: true })
		await repo.savePurchase(samplePurchase({ id: "l1-0", updatedAt: OLD }), { raw: true })
		await repo.savePurchaseList(
			samplePurchaseList({ status: "saved", lines: [{ cardId: "k1", amount: 10_000, made: true }], updatedAt: OLD }),
			{ raw: true },
		)
		await linkSavedLists(repo)
		const [purchase] = await repo.listPurchases("k1")
		expect(purchase?.listId).toBe("l1")
		expect(purchase?.updatedAt).toBe(OLD)
		expect((await repo.listPurchaseLists())[0]?.updatedAt).toBe(OLD)
	})
})
