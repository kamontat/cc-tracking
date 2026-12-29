import type { Card } from "#lib/domain/types"

import { expect, test } from "vitest"

import { memoryStorage, sampleCard } from "#lib/storage/contract"
import { MIGRATION_KEY, migrateLocations, takeResetNotice } from "#lib/storage/migrate-locations"
import { InMemoryRepository } from "#lib/storage/repository"

/** A card as it may exist on disk from before `location` was a closed set. */
const legacyCard = (location: string, overrides: Partial<Card> = {}): Card =>
	({ ...sampleCard(overrides), location }) as unknown as Card

// A private store per test: nothing a run records can leak into another file's test.
const freshStorage = memoryStorage

test("moves an unrecognised location to Unknown, bringing its record, and names the card", async () => {
	const repo = new InMemoryRepository()
	await repo.saveCard(legacyCard("Chiang Mai", { id: "k1", name: "KBank Visa" }))
	const storage = freshStorage()

	expect(await migrateLocations(repo, storage)).toEqual(["KBank Visa"])
	expect((await repo.getCard("k1"))?.location).toBe("unknown")
	expect(await repo.listLocations()).toEqual([{ id: "unknown", name: "Unknown", takesPurchases: false }])
})

test("leaves a card that already holds a known location alone", async () => {
	const repo = new InMemoryRepository()
	await repo.saveCard(sampleCard({ id: "scb", location: "phichit" }))
	const storage = freshStorage()

	expect(await migrateLocations(repo, storage)).toEqual([])
	expect((await repo.getCard("scb"))?.location).toBe("phichit")
	expect(storage.getItem(MIGRATION_KEY)).toBeNull()
})

test("is idempotent: a second run finds nothing", async () => {
	const repo = new InMemoryRepository()
	await repo.saveCard(legacyCard("office", { id: "k1", name: "KBank Visa" }))
	const storage = freshStorage()

	await migrateLocations(repo, storage)
	storage.removeItem(MIGRATION_KEY)

	expect(await migrateLocations(repo, storage)).toEqual([])
	expect(storage.getItem(MIGRATION_KEY)).toBeNull()
})

test("one unwritable card does not stop the others", async () => {
	const repo = new InMemoryRepository()
	await repo.saveCard(legacyCard("office", { id: "a", name: "Card A" }))
	await repo.saveCard(legacyCard("home", { id: "b", name: "Card B" }))
	const storage = freshStorage()

	const saveCard = repo.saveCard.bind(repo)
	repo.saveCard = async (card: Card) => {
		if (card.id === "a") throw new Error("storage full")
		await saveCard(card)
	}

	expect(await migrateLocations(repo, storage)).toEqual(["Card B"])
	expect((await repo.getCard("b"))?.location).toBe("unknown")
})

test("a card kept at a deleted default location gets that location's record back", async () => {
	const repo = new InMemoryRepository()
	await repo.saveLocation({ id: "krabi", name: "Krabi", takesPurchases: true })
	await repo.saveCard(sampleCard({ id: "scb", location: "bangkok" }))
	const storage = freshStorage()

	expect(await migrateLocations(repo, storage)).toEqual([])
	expect((await repo.getCard("scb"))?.location).toBe("bangkok")
	expect(await repo.listLocations()).toEqual([
		{ id: "bangkok", name: "Bangkok", takesPurchases: false },
		{ id: "krabi", name: "Krabi", takesPurchases: true },
	])
	expect(storage.getItem(MIGRATION_KEY)).toBeNull()
})

test("a card at a stored custom location is left alone", async () => {
	const repo = new InMemoryRepository()
	await repo.saveLocation({
		id: "chiang-mai",
		name: "Chiang Mai",
		takesPurchases: false,
	})
	await repo.saveCard(sampleCard({ id: "scb", location: "chiang-mai" }))
	const storage = freshStorage()

	expect(await migrateLocations(repo, storage)).toEqual([])
	expect((await repo.getCard("scb"))?.location).toBe("chiang-mai")
	expect((await repo.listLocations()).map((r) => r.id)).toEqual(["chiang-mai"])
})

test("any other unknown location moves the card to Unknown, not to a stored place, and names it", async () => {
	const repo = new InMemoryRepository()
	await repo.saveLocation({ id: "bangkok", name: "Bangkok", takesPurchases: true })
	await repo.saveLocation({ id: "unknown", name: "Unknown", takesPurchases: false }, { raw: true })
	await repo.saveCard(legacyCard("Somewhere", { id: "k1", name: "KBank Visa" }))
	const storage = freshStorage()

	expect(await migrateLocations(repo, storage)).toEqual(["KBank Visa"])
	expect((await repo.getCard("k1"))?.location).toBe("unknown")
	expect(JSON.parse(storage.getItem(MIGRATION_KEY) ?? "[]")).toEqual(["KBank Visa"])
})

test("the notice is readable once and then gone", () => {
	const storage = freshStorage()
	storage.setItem(MIGRATION_KEY, JSON.stringify(["Card A", "Card B"]))

	expect(takeResetNotice(storage)).toEqual(["Card A", "Card B"])
	expect(takeResetNotice(storage)).toEqual([])
})

test("a corrupt notice reads as no notice", () => {
	const storage = freshStorage()
	storage.setItem(MIGRATION_KEY, "{not json")

	expect(takeResetNotice(storage)).toEqual([])
	expect(storage.getItem(MIGRATION_KEY)).toBeNull()
})
