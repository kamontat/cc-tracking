import type { Tombstone } from "#lib/domain/types"
import type { Backup } from "#lib/storage/transfer-backup"

import { describe, expect, test } from "vitest"

import {
	sampleCard,
	sampleCardPayment,
	sampleLimitGroup,
	sampleLocation,
	sampleOwner,
	samplePurchase,
	samplePurchaseList,
} from "#lib/storage/contract"
import { applyMergePlan, type MergeSnapshot, planMerge, snapshotOf } from "#lib/storage/merge-plan"
import { InMemoryRepository } from "#lib/storage/repository"

const T1 = "2026-11-01T00:00:00.000Z"
const T2 = "2026-11-02T00:00:00.000Z"
const T3 = "2026-11-03T00:00:00.000Z"

const empty = (): MergeSnapshot => ({
	limitGroups: [],
	cards: [],
	purchases: [],
	payments: [],
	statementDates: [],
	lists: [],
	locations: [],
	owners: [],
	deleted: [],
})

/** A snapshot holding one group, its owner, one location and one card: what each test builds on. */
const base = (patch: Partial<MergeSnapshot> = {}): MergeSnapshot => ({
	...empty(),
	owners: [sampleOwner()],
	locations: [sampleLocation()],
	limitGroups: [sampleLimitGroup({ color: "blue" })],
	cards: [sampleCard()],
	...patch,
})

const file = (patch: Partial<MergeSnapshot> = {}): Backup => ({
	version: 6,
	exportedAt: T3,
	...base(patch),
})

/** The outcome for one record, by kind and key. */
const outcomeOf = (here: MergeSnapshot, backup: Backup, kind: string, key: string) =>
	planMerge(here, backup).changes.find((change) => change.kind === kind && change.key === key)?.outcome

describe("planMerge outcomes", () => {
	test("a record only in the file is added", () => {
		expect(outcomeOf(base(), file({ purchases: [samplePurchase()] }), "purchase", "k1:p1")).toBe("added")
	})

	test("a record the same on both sides is unchanged, whatever its stamps", () => {
		const here = base({ purchases: [samplePurchase({ updatedAt: T1 })] })
		const there = file({ purchases: [samplePurchase({ updatedAt: T2 })] })
		expect(outcomeOf(here, there, "purchase", "k1:p1")).toBe("unchanged")
	})

	test("a newer record in the file is updated, naming the fields that change", () => {
		const here = base({ purchases: [samplePurchase({ updatedAt: T1 })] })
		const there = file({ purchases: [samplePurchase({ amount: 20_000, note: "gas", updatedAt: T2 })] })
		const change = planMerge(here, there).changes.find((c) => c.key === "k1:p1")
		expect(change?.outcome).toBe("updated")
		expect(change?.fields).toEqual(["amount", "note"])
	})

	test("a newer record here is kept", () => {
		const here = base({ purchases: [samplePurchase({ amount: 20_000, updatedAt: T2 })] })
		const there = file({ purchases: [samplePurchase({ updatedAt: T1 })] })
		expect(outcomeOf(here, there, "purchase", "k1:p1")).toBe("keptNewer")
	})

	test("a stamped side beats an unstamped one", () => {
		const stampedHere = base({ purchases: [samplePurchase({ amount: 20_000, updatedAt: T1 })] })
		expect(outcomeOf(stampedHere, file({ purchases: [samplePurchase()] }), "purchase", "k1:p1")).toBe("keptNewer")
		const stampedThere = file({ purchases: [samplePurchase({ amount: 20_000, updatedAt: T1 })] })
		expect(outcomeOf(base({ purchases: [samplePurchase()] }), stampedThere, "purchase", "k1:p1")).toBe("updated")
	})

	test("with no stamps on either side, or the same stamp, the file wins", () => {
		const here = base({ purchases: [samplePurchase()] })
		expect(outcomeOf(here, file({ purchases: [samplePurchase({ amount: 1 })] }), "purchase", "k1:p1")).toBe("updated")
		const tied = base({ purchases: [samplePurchase({ updatedAt: T1 })] })
		const there = file({ purchases: [samplePurchase({ amount: 1, updatedAt: T1 })] })
		expect(outcomeOf(tied, there, "purchase", "k1:p1")).toBe("updated")
	})

	test("an unstamped location or owner here is kept against an unstamped file", () => {
		const here = base({ locations: [sampleLocation({ name: "Krabi town" })], owners: [sampleOwner({ name: "Kam" })] })
		expect(outcomeOf(here, file(), "location", "krabi")).toBe("keptNewer")
		expect(outcomeOf(here, file(), "owner", "KC")).toBe("keptNewer")
		const there = file({ locations: [sampleLocation({ updatedAt: T1 })] })
		expect(outcomeOf(here, there, "location", "krabi")).toBe("updated")
	})

	test("over the starting places, the file's location wins", () => {
		const here = base({ locations: [sampleLocation({ name: "Krabi" })] })
		const there = file({ locations: [sampleLocation({ name: "Krabi office" })] })
		const plan = planMerge(here, there, { overSeededLocations: true })
		expect(plan.changes.find((c) => c.kind === "location")?.outcome).toBe("updated")
	})

	test("a record only here, with no tombstone in the file, stays", () => {
		expect(outcomeOf(base({ purchases: [samplePurchase()] }), file(), "purchase", "k1:p1")).toBe("onlyHere")
	})

	test("a record the file deleted after its last change here is deleted", () => {
		const here = base({ purchases: [samplePurchase({ updatedAt: T1 })] })
		const gone: Tombstone = { kind: "purchase", key: "k1:p1", deletedAt: T2 }
		expect(outcomeOf(here, file({ deleted: [gone] }), "purchase", "k1:p1")).toBe("deleted")
		expect(outcomeOf(base({ purchases: [samplePurchase()] }), file({ deleted: [gone] }), "purchase", "k1:p1")).toBe(
			"deleted",
		)
	})

	test("a record changed here after the file deleted it stays", () => {
		const here = base({ purchases: [samplePurchase({ updatedAt: T3 })] })
		const gone: Tombstone = { kind: "purchase", key: "k1:p1", deletedAt: T2 }
		expect(outcomeOf(here, file({ deleted: [gone] }), "purchase", "k1:p1")).toBe("onlyHere")
	})

	test("a record deleted here after the file's last change stays deleted", () => {
		const here = base({ deleted: [{ kind: "purchase", key: "k1:p1", deletedAt: T2 }] })
		expect(outcomeOf(here, file({ purchases: [samplePurchase({ updatedAt: T1 })] }), "purchase", "k1:p1")).toBe(
			"keptDeleted",
		)
		expect(outcomeOf(here, file({ purchases: [samplePurchase()] }), "purchase", "k1:p1")).toBe("keptDeleted")
		expect(outcomeOf(here, file({ purchases: [samplePurchase({ updatedAt: T3 })] }), "purchase", "k1:p1")).toBe("added")
	})

	test("a group's colour: the file's when valid, else the one here", () => {
		const here = base()
		const { color: _, ...colourless } = sampleLimitGroup()
		expect(outcomeOf(here, file({ limitGroups: [colourless] }), "limitGroup", "pool")).toBe("unchanged")
	})
})

describe("planMerge keeps references whole", () => {
	const cardGone: Tombstone = { kind: "card", key: "k1", deletedAt: T2 }

	test("a card the file deleted stays while a purchase here still sits on it", () => {
		const here = base({ purchases: [samplePurchase({ updatedAt: T3 })] })
		expect(outcomeOf(here, file({ cards: [], deleted: [cardGone] }), "card", "k1")).toBe("inUse")
	})

	test("a card the file deleted goes with its purchases", () => {
		const here = base({ purchases: [samplePurchase()] })
		const there = file({ cards: [], deleted: [cardGone, { kind: "purchase", key: "k1:p1", deletedAt: T1 }] })
		const plan = planMerge(here, there)
		expect(plan.changes.find((c) => c.kind === "card")?.outcome).toBe("deleted")
		expect(plan.changes.find((c) => c.kind === "purchase")?.outcome).toBe("deleted")
	})

	test("a card deleted here comes back when the file adds a purchase on it", () => {
		const here = base({ cards: [], deleted: [{ kind: "card", key: "k1", deletedAt: T3 }] })
		const there = file({ purchases: [samplePurchase()] })
		expect(outcomeOf(here, there, "card", "k1")).toBe("added")
	})

	test("a group, location or owner a kept card uses is not deleted", () => {
		const there = file({
			owners: [],
			locations: [],
			limitGroups: [],
			cards: [],
			deleted: [
				{ kind: "owner", key: "KC", deletedAt: T2 },
				{ kind: "location", key: "krabi", deletedAt: T2 },
				{ kind: "limitGroup", key: "pool", deletedAt: T2 },
			],
		})
		const here = base({ cards: [sampleCard({ updatedAt: T3 })] })
		const outcomes = planMerge(here, there).changes.map((c) => `${c.kind} ${c.outcome}`)
		expect(outcomes).toEqual(
			expect.arrayContaining(["owner inUse", "location inUse", "limitGroup inUse", "card onlyHere"]),
		)
	})

	test("a draft list on a card keeps the card", () => {
		const here = base({ lists: [samplePurchaseList({ updatedAt: T3 })] })
		expect(outcomeOf(here, file({ cards: [], deleted: [cardGone] }), "card", "k1")).toBe("inUse")
	})
})

describe("planMerge tombstones", () => {
	test("keeps the file's tombstones for records that end up gone", () => {
		const gone: Tombstone = { kind: "list", key: "l9", deletedAt: T1 }
		const kept: Tombstone = { kind: "purchase", key: "k1:p1", deletedAt: T1 }
		const here = base({ purchases: [samplePurchase({ updatedAt: T2 })] })
		expect(planMerge(here, file({ deleted: [gone, kept] })).tombstones).toEqual([gone])
	})
})

describe("applyMergePlan", () => {
	test("writes the plan raw, keeping the file's stamps, and leaves the reader's newer edits", async () => {
		const repo = new InMemoryRepository({ now: () => new Date("2026-12-01T00:00:00.000Z") })
		const here = base({
			purchases: [samplePurchase({ amount: 5, updatedAt: T3 }), samplePurchase({ id: "p2", updatedAt: T1 })],
			payments: [sampleCardPayment()],
		})
		for (const owner of here.owners) await repo.saveOwner(owner, { raw: true })
		for (const location of here.locations) await repo.saveLocation(location, { raw: true })
		for (const group of here.limitGroups) await repo.saveLimitGroup(group, { raw: true })
		for (const card of here.cards) await repo.saveCard(card, { raw: true })
		for (const p of here.purchases) await repo.savePurchase(p, { raw: true })
		for (const p of here.payments) await repo.saveCardPayment(p, { raw: true })

		const there = file({
			purchases: [samplePurchase({ updatedAt: T2 }), samplePurchase({ id: "p3", updatedAt: T2 })],
			deleted: [
				{ kind: "purchase", key: "k1:p2", deletedAt: T2 },
				{ kind: "payment", key: "k1:cp1", deletedAt: T2 },
			],
		})
		const plan = planMerge(await snapshotOf(repo), there)
		await applyMergePlan(repo, plan)

		const purchases = await repo.listPurchases("k1")
		expect(purchases.map((p) => [p.id, p.amount, p.updatedAt])).toEqual([
			["p1", 5, T3],
			["p3", 10_000, T2],
		])
		expect(await repo.listCardPayments("k1")).toEqual([])
		expect((await repo.listDeleted()).map((t) => `${t.key} ${t.deletedAt}`)).toEqual([`k1:cp1 ${T2}`, `k1:p2 ${T2}`])
	})

	test("re-adding a record deleted here forgets its tombstone", async () => {
		const repo = new InMemoryRepository({ now: () => new Date(T1) })
		await repo.saveCard(sampleCard())
		await repo.savePurchase(samplePurchase())
		await repo.deletePurchase("k1", "p1")
		const plan = planMerge(await snapshotOf(repo), file({ purchases: [samplePurchase({ updatedAt: T2 })] }))
		await applyMergePlan(repo, plan)
		expect(await repo.listPurchases("k1")).toHaveLength(1)
		expect(await repo.listDeleted()).toEqual([])
	})
})
