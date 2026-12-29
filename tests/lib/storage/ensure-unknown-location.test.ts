import { expect, test } from "vitest"

import { ensureUnknownLocation } from "#lib/storage/ensure-unknown-location"
import { InMemoryRepository } from "#lib/storage/repository"

const UNKNOWN = { id: "unknown", name: "Unknown", takesPurchases: false }

test("stores the Unknown location when it is missing", async () => {
	const repo = new InMemoryRepository()
	await repo.saveLocation({ id: "krabi", name: "Krabi", takesPurchases: true })
	await ensureUnknownLocation(repo)
	expect(await repo.listLocations()).toEqual([{ id: "krabi", name: "Krabi", takesPurchases: true }, UNKNOWN])
})

test("puts a changed Unknown back the way it is built", async () => {
	const repo = new InMemoryRepository()
	// A place the reader added as "Unknown" before it was built in got this id too.
	await repo.saveLocation({ id: "unknown", name: "Not sure", takesPurchases: true }, { raw: true })
	await ensureUnknownLocation(repo)
	expect(await repo.listLocations()).toEqual([UNKNOWN])
})

test("writes nothing when it is already right, so its stamp stays", async () => {
	const repo = new InMemoryRepository()
	await repo.saveLocation(UNKNOWN, { raw: true })
	let writes = 0
	const save = repo.saveLocation.bind(repo)
	repo.saveLocation = async (...args) => {
		writes++
		await save(...args)
	}
	await ensureUnknownLocation(repo)
	expect(writes).toBe(0)
})
