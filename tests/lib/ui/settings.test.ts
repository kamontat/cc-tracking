import type { Card } from "#lib/domain/types"

import { expect, test } from "vitest"

import { defaultLocations } from "#lib/domain/locations"
import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { InMemoryRepository } from "#lib/storage/repository"
import { parseAnyBackup } from "#lib/storage/transfer-backup"
import { backupFilename, locationsSummary, prepareBackupFile } from "#lib/ui/settings"

const sampleCard: Card = {
	id: "k1",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	comment: "",
	archived: false,
	limitGroupId: "pool",
}

const seeded = async () => {
	const repo = new InMemoryRepository()
	for (const record of defaultLocations(DEFAULT_SETTINGS)) await repo.saveLocation(record)
	return repo
}

test("a backup file is named for the UTC day it was exported", () => {
	expect(backupFilename(new Date("2026-09-21T23:30:00Z"))).toBe("cc-tracking-2026-09-21.json")
	// A partial copy says so in its name (DD-253).
	expect(backupFilename(new Date("2026-09-21T03:00:00Z"), { kinds: ["cards"] })).toBe(
		"cc-tracking-cards-2026-09-21.json",
	)
	expect(backupFilename(new Date("2026-09-21T03:00:00Z"), { kinds: ["cards", "purchases"] })).toBe(
		"cc-tracking-part-2026-09-21.json",
	)
})

test("prepareBackupFile produces text that parseAnyBackup accepts and that round-trips every card, purchase, and payment", async () => {
	const repo = await seeded()
	await repo.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1 })
	await repo.saveCard(sampleCard)
	await repo.saveCard({ ...sampleCard, id: "s1", name: "SCB Mastercard", location: "bangkok" })
	await repo.savePurchase({ id: "p1", cardId: "k1", date: "2026-09-05", amount: 10_000, note: "fuel" })
	await repo.saveCardPayment({ id: "cp1", cardId: "k1", date: "2026-10-01", amount: 5_000, status: "paid" })

	const { filename, text } = await prepareBackupFile(repo, new Date("2026-09-21T03:00:00Z"))
	expect(filename).toBe("cc-tracking-2026-09-21.json")

	const backup = parseAnyBackup(text)
	expect(backup.cards).toEqual(await repo.listCards())
	expect(backup.purchases).toEqual(await repo.listPurchases("k1"))
	expect(backup.payments).toEqual(await repo.listCardPayments("k1"))
})

test("a scoped file holds only its scope, and is named for it", async () => {
	const repo = await seeded()
	await repo.saveCard(sampleCard)
	const { filename, text } = await prepareBackupFile(repo, new Date("2026-09-21T03:00:00Z"), { kinds: ["cards"] })
	expect(filename).toBe("cc-tracking-cards-2026-09-21.json")
	expect(JSON.parse(text).scope).toEqual({ kinds: ["cards"] })
})

test("the downloaded file is version 9 and carries lists, owners and tombstones", async () => {
	const repo = await seeded()
	await repo.saveCard(sampleCard)
	await repo.savePurchaseList({
		id: "l1",
		date: "2026-10-01",
		status: "draft",
		lines: [{ cardId: "k1", amount: 1_000 }],
	})
	const parsed = JSON.parse((await prepareBackupFile(repo, new Date("2026-09-21T03:00:00Z"))).text)
	expect(parsed.version).toBe(9)
	expect(parsed.owners.length).toBeGreaterThan(0)
	expect(parsed.lists).toHaveLength(1)
	expect(parsed.locations.length).toBeGreaterThan(0)
	expect(parsed.deleted).toEqual([])
})

test("the locations summary counts the places and names those taking purchases, A to Z", async () => {
	const records = await (await seeded()).listLocations()
	expect(locationsSummary(records)).toBe("3 places · Krabi takes purchases")
	expect(locationsSummary(records.map((record) => ({ ...record, takesPurchases: true })))).toBe(
		"3 places · Bangkok, Krabi, Phichit take purchases",
	)
	expect(locationsSummary([{ id: "x", name: "X", takesPurchases: false }])).toBe("1 place · none take purchases")
	// The built-in Unknown place is not one of the reader's places.
	expect(locationsSummary([...records, { id: "unknown", name: "Unknown", takesPurchases: false }])).toBe(
		"3 places · Krabi takes purchases",
	)
})
