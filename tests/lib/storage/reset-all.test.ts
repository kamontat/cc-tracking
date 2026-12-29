import { expect, test } from "vitest"

import { sampleCard, sampleLimitGroup, samplePurchase } from "#lib/storage/contract"
import { InMemoryRepository } from "#lib/storage/repository"
import { resetAll } from "#lib/storage/reset-all"
import { seedLocations } from "#lib/storage/seed-locations"
import { seedOwners } from "#lib/storage/seed-owners"

const memoryStorage = (): Storage => {
	const map = new Map<string, string>()
	return {
		get length() {
			return map.size
		},
		clear: () => map.clear(),
		getItem: (key) => map.get(key) ?? null,
		key: (index) => [...map.keys()][index] ?? null,
		removeItem: (key) => void map.delete(key),
		setItem: (key, value) => void map.set(key, value),
	}
}

test("deletes every record, then seeds the starting places, Unknown and the starting owners again", async () => {
	const repo = new InMemoryRepository()
	const storage = memoryStorage()
	await seedLocations(repo, storage)
	await seedOwners(repo, storage)
	await repo.saveLimitGroup(sampleLimitGroup())
	await repo.saveCard(sampleCard())
	await repo.savePurchase(samplePurchase())
	await resetAll(repo, storage)
	expect(await repo.listCards()).toEqual([])
	expect(await repo.listLimitGroups()).toEqual([])
	expect((await repo.listLocations()).map((record) => record.id)).toEqual(
		expect.arrayContaining(["bangkok", "krabi", "phichit", "unknown"]),
	)
	expect((await repo.listOwners()).length).toBe(3)
})
