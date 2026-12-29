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
import { applyMergePlan, type MergeSnapshot, planMerge, planRestore, snapshotOf } from "#lib/storage/merge-plan"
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
	version: 9,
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

	test("a group's pattern: the file's when valid, else the one here (DD-254)", () => {
		const here = base({ limitGroups: [sampleLimitGroup({ color: "blue", pattern: "dots" })] })
		const noPattern = sampleLimitGroup({ color: "blue" })
		expect(outcomeOf(here, file({ limitGroups: [noPattern] }), "limitGroup", "pool")).toBe("unchanged")
		const bad = { ...noPattern, pattern: "zigzag" } as unknown as typeof noPattern
		expect(outcomeOf(here, file({ limitGroups: [bad] }), "limitGroup", "pool")).toBe("unchanged")
		const plain = sampleLimitGroup({ color: "blue", pattern: "plain", updatedAt: "2099-01-01T00:00:00.000Z" })
		expect(outcomeOf(here, file({ limitGroups: [plain] }), "limitGroup", "pool")).not.toBe("unchanged")
	})
})

describe("planMerge keeps references whole", () => {
	const cardGone: Tombstone = { kind: "card", key: "k1", deletedAt: T2 }

	test("a card the file deleted is archived while a purchase here still sits on it (DD-253)", () => {
		const here = base({ purchases: [samplePurchase({ updatedAt: T3 })] })
		expect(outcomeOf(here, file({ cards: [], deleted: [cardGone] }), "card", "k1")).toBe("archived")
	})

	test("a card already archived here just stays", () => {
		const here = base({ cards: [sampleCard({ archived: true })], purchases: [samplePurchase({ updatedAt: T3 })] })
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

	test("a draft list on a card keeps the card, archived", () => {
		const here = base({ lists: [samplePurchaseList({ updatedAt: T3 })] })
		expect(outcomeOf(here, file({ cards: [], deleted: [cardGone] }), "card", "k1")).toBe("archived")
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

describe("applyMergePlan archives", () => {
	test("a card the file deleted but a purchase here uses is archived, stamped now, and keeps no tombstone", async () => {
		const repo = new InMemoryRepository({ now: () => new Date("2026-12-01T00:00:00.000Z") })
		const here = base({ purchases: [samplePurchase({ updatedAt: T3 })] })
		for (const owner of here.owners) await repo.saveOwner(owner, { raw: true })
		for (const location of here.locations) await repo.saveLocation(location, { raw: true })
		for (const group of here.limitGroups) await repo.saveLimitGroup(group, { raw: true })
		for (const card of here.cards) await repo.saveCard(card, { raw: true })
		for (const p of here.purchases) await repo.savePurchase(p, { raw: true })
		const there = file({ cards: [], deleted: [{ kind: "card", key: "k1", deletedAt: T2 }] })
		await applyMergePlan(repo, planMerge(await snapshotOf(repo), there))
		const [card] = await repo.listCards()
		expect(card?.archived).toBe(true)
		expect(card?.updatedAt).toBe("2026-12-01T00:00:00.000Z")
		expect(await repo.listDeleted()).toEqual([])
	})
})

describe("planRestore with a scope (DD-253)", () => {
	const keyed = (plan: ReturnType<typeof planRestore>) => plan.changes.map((c) => `${c.kind} ${c.key} ${c.outcome}`)

	test("Merge over cards only touches no purchase, here or in the file", () => {
		const here = base({ purchases: [samplePurchase({ id: "mine" })] })
		const there = file({
			cards: [sampleCard({ location: "krabi", name: "Renamed", updatedAt: T3 })],
			purchases: [samplePurchase({ id: "theirs" })],
			deleted: [{ kind: "purchase", key: "k1:mine", deletedAt: T3 }],
		})
		const plan = planRestore(here, there, { scope: { kinds: ["cards"] }, strategy: "merge" })
		expect(keyed(plan).filter((line) => !line.endsWith("unchanged"))).toEqual(["card k1 updated"])
		expect(plan.tombstones).toEqual([])
	})

	test("Merge over a period takes only the file's records dated in it", () => {
		const there = file({
			purchases: [samplePurchase({ id: "old", date: "2025-01-01" }), samplePurchase({ id: "new", date: "2026-09-01" })],
		})
		const plan = planRestore(base(), there, {
			scope: { kinds: ["cards", "purchases"], from: "2026-06-01" },
			strategy: "merge",
		})
		expect(keyed(plan).filter((line) => line.startsWith("purchase"))).toEqual(["purchase k1:new added"])
	})

	test("a record needs its card: with cards not picked, a card missing here still comes in", () => {
		const there = file({ cards: [sampleCard({ id: "k2" })], purchases: [samplePurchase({ cardId: "k2" })] })
		const plan = planRestore(base(), there, { scope: { kinds: ["purchases"] }, strategy: "merge" })
		expect(keyed(plan)).toEqual(expect.arrayContaining(["card k2 added", "purchase k2:p1 added"]))
	})

	test("Replace takes the copy for what is picked: newer edits here are written over, records only here go", () => {
		const here = base({
			purchases: [samplePurchase({ id: "both", amount: 5, updatedAt: T3 }), samplePurchase({ id: "mine" })],
			payments: [sampleCardPayment()],
		})
		const there = file({ purchases: [samplePurchase({ id: "both", updatedAt: T1 })] })
		const plan = planRestore(here, there, { scope: { kinds: ["purchases"] }, strategy: "replace" })
		expect(keyed(plan)).toEqual(["purchase k1:both updated", "purchase k1:mine deleted"])
	})

	test("Replace leaves alone what is out of the period", () => {
		const here = base({ purchases: [samplePurchase({ id: "old", date: "2025-01-01" })] })
		const plan = planRestore(here, file(), {
			scope: { kinds: ["cards", "purchases"], from: "2026-01-01" },
			strategy: "replace",
		})
		expect(keyed(plan).some((line) => line.includes("old"))).toBe(false)
	})

	test("Replace over cards archives a card only here that a purchase still uses, and deletes an unused one", () => {
		const here = base({
			cards: [sampleCard(), sampleCard({ id: "k2" }), sampleCard({ id: "k3" })],
			purchases: [samplePurchase({ cardId: "k2" })],
		})
		const plan = planRestore(here, file(), { scope: { kinds: ["cards"] }, strategy: "replace" })
		expect(keyed(plan)).toEqual(expect.arrayContaining(["card k2 archived", "card k3 deleted"]))
	})

	test("Replace never deletes a group, place or owner a card still uses", () => {
		const here = base({ locations: [sampleLocation(), sampleLocation({ id: "phichit", name: "Phichit" })] })
		const plan = planRestore(here, file({ locations: [], cards: [sampleCard()] }), {
			scope: { kinds: ["cards"] },
			strategy: "replace",
		})
		expect(keyed(plan)).toEqual(expect.arrayContaining(["location krabi inUse", "location phichit deleted"]))
	})

	test("Replace over everything leaves nothing here that the copy does not hold", () => {
		const here = base({ purchases: [samplePurchase({ id: "mine" })], lists: [samplePurchaseList()] })
		const plan = planRestore(here, file(), {
			scope: { kinds: ["cards", "purchases", "payments", "lists"] },
			strategy: "replace",
		})
		expect(keyed(plan)).toEqual(expect.arrayContaining(["purchase k1:mine deleted", "list l1 deleted"]))
	})
})
