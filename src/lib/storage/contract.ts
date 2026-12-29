import type { Location } from "#lib/domain/location"
import type {
	Card,
	CardPayment,
	LimitGroup,
	LocationRecord,
	OwnerRecord,
	Purchase,
	PurchaseList,
	StatementDates,
} from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"

import { beforeEach, describe, expect, test } from "vitest"

import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { MessageError } from "#lib/i18n/error"

export const sampleCard = (overrides: Partial<Card> = {}): Card => ({
	id: "k1",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	supplementary: false,
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "pool",
	...overrides,
})

export const samplePurchase = (overrides: Partial<Purchase> = {}): Purchase => ({
	id: "p1",
	cardId: "k1",
	date: "2026-09-05",
	amount: 10_000,
	note: "fuel",
	...overrides,
})

export const sampleLimitGroup = (overrides: Partial<LimitGroup> = {}): LimitGroup => ({
	id: "pool",
	name: "KBank account",
	limit: 500_000,
	owner: "KC",
	...overrides,
})

export const sampleCardPayment = (overrides: Partial<CardPayment> = {}): CardPayment => ({
	id: "cp1",
	cardId: "k1",
	date: "2026-10-01",
	amount: 5_000,
	status: "paid",
	...overrides,
})

export const sampleStatementDates = (overrides: Partial<StatementDates> = {}): StatementDates => ({
	cardId: "k1",
	period: "2026-09",
	closeDate: "2026-09-18",
	dueDate: "2026-10-03",
	...overrides,
})

export const samplePurchaseList = (overrides: Partial<PurchaseList> = {}): PurchaseList => ({
	id: "l1",
	date: "2026-10-05",
	status: "draft",
	lines: [{ cardId: "k1", amount: 10_000 }],
	...overrides,
})

export const sampleLocation = (overrides: Partial<LocationRecord> = {}): LocationRecord => ({
	id: "krabi",
	name: "Krabi",
	takesPurchases: true,
	...overrides,
})

/** A limit group saved before the owner field existed. */
const ownerless = (): LimitGroup => {
	const { owner: _, ...group } = sampleLimitGroup()
	return group
}

export const sampleOwner = (overrides: Partial<OwnerRecord> = {}): OwnerRecord => ({
	id: "KC",
	name: "KC",
	...overrides,
})

const guardKey = async (action: Promise<unknown>): Promise<string | null> => {
	try {
		await action
		return null
	} catch (error) {
		return error instanceof MessageError ? error.key : "other"
	}
}

/**
 * A `Storage` held in a map, private to one test. Tests hand it to code that takes a storage
 * so nothing they write lands in the shared happy-dom `localStorage`.
 */
export const memoryStorage = (): Storage => {
	const map = new Map<string, string>()
	return {
		get length() {
			return map.size
		},
		clear: () => map.clear(),
		getItem: (key) => map.get(key) ?? null,
		key: (i) => [...map.keys()][i] ?? null,
		removeItem: (key) => {
			map.delete(key)
		},
		setItem: (key, value) => {
			map.set(key, value)
		},
	}
}

/** Runs the behaviour every Repository implementation must have. */
export function repositoryContract(name: string, create: () => Repository): void {
	describe(`${name} repository contract`, () => {
		let repo: Repository

		beforeEach(() => {
			repo = create()
		})

		test("returns nothing before anything is saved", async () => {
			expect(await repo.listCards()).toEqual([])
			expect(await repo.getCard("k1")).toBeNull()
			expect(await repo.listPurchases("k1")).toEqual([])
			expect(await repo.listCardPayments("k1")).toEqual([])
		})

		test("saves and reads a card back whole", async () => {
			const card = sampleCard({ comment: "company car fuel" })
			await repo.saveCard(card)
			expect(await repo.getCard("k1")).toEqual(card)
			expect(await repo.listCards()).toEqual([card])
		})

		test("saving the same id replaces the card", async () => {
			await repo.saveCard(sampleCard())
			await repo.saveCard(sampleCard({ location: "bangkok" }))
			const cards = await repo.listCards()
			expect(cards).toHaveLength(1)
			expect(cards[0]?.location).toBe("bangkok")
		})

		test("stores both cycle rule kinds", async () => {
			await repo.saveCard(
				sampleCard({
					id: "scb",
					cycle: { kind: "fixed", closeDay: 18, dueDay: 5 },
				}),
			)
			expect((await repo.getCard("scb"))?.cycle).toEqual({
				kind: "fixed",
				closeDay: 18,
				dueDay: 5,
			})
		})

		test("deletes a card", async () => {
			await repo.saveCard(sampleCard())
			await repo.deleteCard("k1")
			expect(await repo.getCard("k1")).toBeNull()
		})

		test("deleting a card removes its payments once its purchases are gone", async () => {
			// Save first card with purchase and payment
			await repo.saveCard(sampleCard({ id: "k1" }))
			await repo.savePurchase(samplePurchase({ id: "p1", cardId: "k1" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "k1" }))

			// Save second card with purchase and payment
			await repo.saveCard(sampleCard({ id: "scb" }))
			await repo.savePurchase(samplePurchase({ id: "p2", cardId: "scb" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "scb" }))

			// A card with purchases cannot be deleted (RD-07); remove them first
			await repo.deletePurchase("k1", "p1")
			await repo.deleteCard("k1")

			// Verify first card's records are gone
			expect(await repo.getCard("k1")).toBeNull()
			expect(await repo.listCardPayments("k1")).toEqual([])

			// Verify second card's records remain untouched
			expect(await repo.listPurchases("scb")).toHaveLength(1)
			expect((await repo.listPurchases("scb"))[0]?.id).toBe("p2")
			expect(await repo.listCardPayments("scb")).toHaveLength(1)
		})

		test("cascade delete does not affect cards whose id is a prefix", async () => {
			// Create cards abc and abc:def to test prefix collision vulnerability
			await repo.saveCard(sampleCard({ id: "abc" }))
			await repo.savePurchase(samplePurchase({ id: "p1", cardId: "abc" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "abc" }))

			await repo.saveCard(sampleCard({ id: "abc:def" }))
			await repo.savePurchase(samplePurchase({ id: "p2", cardId: "abc:def" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "abc:def" }))

			// Delete the shorter-id card (purchases first, RD-07)
			await repo.deletePurchase("abc", "p1")
			await repo.deleteCard("abc")

			// Verify abc's records are gone
			expect(await repo.getCard("abc")).toBeNull()
			expect(await repo.listCardPayments("abc")).toEqual([])

			// Verify abc:def's records are intact
			expect(await repo.listPurchases("abc:def")).toHaveLength(1)
			expect((await repo.listPurchases("abc:def"))[0]?.id).toBe("p2")
			expect(await repo.listCardPayments("abc:def")).toHaveLength(1)
		})

		test("lists cards sorted by id in ascending order", async () => {
			await repo.saveCard(sampleCard({ id: "scb" }))
			await repo.saveCard(sampleCard())
			const cards = await repo.listCards()
			expect(cards).toHaveLength(2)
			expect(cards[0]?.id).toBe("k1")
			expect(cards[1]?.id).toBe("scb")
		})

		test("lists purchases of one card only, sorted by date", async () => {
			await repo.savePurchase(samplePurchase({ id: "p2", date: "2026-09-20" }))
			await repo.savePurchase(samplePurchase({ id: "p1", date: "2026-09-05" }))
			await repo.savePurchase(samplePurchase({ id: "p3", cardId: "scb", date: "2026-09-06" }))

			expect((await repo.listPurchases("k1")).map((p) => p.id)).toEqual(["p1", "p2"])
		})

		test("limits purchases to a date range, inclusive at both ends", async () => {
			await repo.savePurchase(samplePurchase({ id: "p1", date: "2026-08-31" }))
			await repo.savePurchase(samplePurchase({ id: "p2", date: "2026-09-01" }))
			await repo.savePurchase(samplePurchase({ id: "p3", date: "2026-09-30" }))
			await repo.savePurchase(samplePurchase({ id: "p4", date: "2026-10-01" }))

			const inRange = await repo.listPurchases("k1", "2026-09-01", "2026-09-30")
			expect(inRange.map((p) => p.id)).toEqual(["p2", "p3"])
		})

		test("saving the same purchase id replaces it", async () => {
			await repo.savePurchase(samplePurchase({ amount: 10_000 }))
			await repo.savePurchase(samplePurchase({ amount: 25_000 }))
			const purchases = await repo.listPurchases("k1")
			expect(purchases).toHaveLength(1)
			expect(purchases[0]?.amount).toBe(25_000)
		})

		test("saves and lists purchases independently per card", async () => {
			await repo.savePurchase(samplePurchase({ id: "p1", cardId: "k1" }))
			await repo.savePurchase(samplePurchase({ id: "p1", cardId: "scb", date: "2026-09-09" }))

			const kbankPurchases = await repo.listPurchases("k1")
			const scbPurchases = await repo.listPurchases("scb")

			expect(kbankPurchases).toHaveLength(1)
			expect(kbankPurchases[0]?.date).toBe("2026-09-05")

			expect(scbPurchases).toHaveLength(1)
			expect(scbPurchases[0]?.date).toBe("2026-09-09")
		})

		test("deletes a purchase", async () => {
			await repo.savePurchase(samplePurchase())
			await repo.deletePurchase("k1", "p1")
			expect(await repo.listPurchases("k1")).toEqual([])
		})

		test("deleting something absent is not an error", async () => {
			await repo.deleteCard("nope")
			await repo.deletePurchase("nope", "nope")
			await repo.deleteCardPayment("nope", "nope")
		})

		test("returned objects are copies, not live references", async () => {
			await repo.saveCard(sampleCard())
			const card = await repo.getCard("k1")
			if (card) card.name = "mutated"
			expect((await repo.getCard("k1"))?.name).toBe("KBank Visa")
		})

		test("saving a purchase with the same id but different date replaces it, not appends", async () => {
			await repo.savePurchase(samplePurchase({ id: "p1", date: "2026-09-05" }))
			// Save the same purchase id with a different date WITHOUT deleting first.
			await repo.savePurchase(samplePurchase({ id: "p1", date: "2026-09-25" }))

			const purchases = await repo.listPurchases("k1")
			expect(purchases).toHaveLength(1)
			expect(purchases[0]?.date).toBe("2026-09-25")
		})

		test("returns no limit groups before anything is saved", async () => {
			expect(await repo.listLimitGroups()).toEqual([])
		})

		test("saves and reads a limit group back whole", async () => {
			const group = sampleLimitGroup()
			await repo.saveLimitGroup(group)
			expect(await repo.listLimitGroups()).toEqual([group])
		})

		test("saving the same limit group id replaces it", async () => {
			await repo.saveLimitGroup(sampleLimitGroup())
			await repo.saveLimitGroup(sampleLimitGroup({ limit: 750_000 }))
			const groups = await repo.listLimitGroups()
			expect(groups).toHaveLength(1)
			expect(groups[0]?.limit).toBe(750_000)
		})

		test("lists limit groups sorted by id", async () => {
			await repo.saveLimitGroup(sampleLimitGroup({ id: "scb" }))
			await repo.saveLimitGroup(sampleLimitGroup({ id: "k1" }))
			expect((await repo.listLimitGroups()).map((g) => g.id)).toEqual(["k1", "scb"])
		})

		test("deletes a limit group, and deleting an absent one is not an error", async () => {
			await repo.saveLimitGroup(sampleLimitGroup())
			await repo.deleteLimitGroup("pool")
			await repo.deleteLimitGroup("pool")
			expect(await repo.listLimitGroups()).toEqual([])
		})

		test("deleting a card leaves its limit group alone", async () => {
			await repo.saveLimitGroup(sampleLimitGroup())
			await repo.saveCard(sampleCard({ limitGroupId: "pool" }))
			await repo.deleteCard("k1")
			expect(await repo.listLimitGroups()).toHaveLength(1)
		})

		test("returned limit groups are copies, not live references", async () => {
			await repo.saveLimitGroup(sampleLimitGroup())
			const [group] = await repo.listLimitGroups()
			if (group) group.name = "mutated"
			expect((await repo.listLimitGroups())[0]?.name).toBe("KBank account")
		})

		test("reads the default settings before anything is saved", async () => {
			expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS)
		})

		test("saves and reads settings back whole", async () => {
			const settings = {
				purchaseLocations: ["bangkok", "krabi"] as Location[],
			}
			await repo.saveSettings(settings)
			expect(await repo.getSettings()).toEqual(settings)
		})

		test("saving settings replaces them rather than merging", async () => {
			await repo.saveSettings({ purchaseLocations: ["bangkok"] })
			await repo.saveSettings({ purchaseLocations: ["phichit"] })
			expect(await repo.getSettings()).toEqual({
				purchaseLocations: ["phichit"],
			})
		})

		test("an empty list of purchase locations survives a round trip", async () => {
			await repo.saveSettings({ purchaseLocations: [] })
			expect(await repo.getSettings()).toEqual({ purchaseLocations: [] })
		})

		test("the default settings handed out are a copy, not the shared constant", async () => {
			const settings = await repo.getSettings()
			settings.purchaseLocations.push("bangkok")
			expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS)
			expect(DEFAULT_SETTINGS.purchaseLocations).toEqual(["krabi"])
		})

		test("returned settings are copies, not live references", async () => {
			await repo.saveSettings({ purchaseLocations: ["krabi"] })
			const settings = await repo.getSettings()
			settings.purchaseLocations.push("bangkok")
			expect(await repo.getSettings()).toEqual({
				purchaseLocations: ["krabi"],
			})
		})

		test("clearing forgets every record and setting", async () => {
			await repo.saveCard(sampleCard())
			await repo.savePurchase(samplePurchase())
			await repo.saveCardPayment(sampleCardPayment())
			await repo.saveLimitGroup(sampleLimitGroup())
			await repo.saveSettings({ purchaseLocations: [] })

			await repo.clearAll()

			expect(await repo.listCards()).toEqual([])
			expect(await repo.listPurchases("k1")).toEqual([])
			expect(await repo.listCardPayments("k1")).toEqual([])
			expect(await repo.listLimitGroups()).toEqual([])
			expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS)
		})

		test("stays usable after it is cleared", async () => {
			await repo.saveCard(sampleCard())
			await repo.clearAll()
			await repo.saveCard(sampleCard({ id: "scb" }))
			expect((await repo.listCards()).map((card) => card.id)).toEqual(["scb"])
		})

		test("keeps a purchase's entry time, through an edit too", async () => {
			const entered = samplePurchase({ addedAt: "2026-10-27T03:00:00.000Z" })
			await repo.savePurchase(entered)
			expect(await repo.listPurchases("k1")).toEqual([entered])

			const edited = { ...entered, date: "2026-09-07", amount: 20_000 }
			await repo.savePurchase(edited)
			expect(await repo.listPurchases("k1")).toEqual([edited])
		})

		test("card payments: save, replace, list one card only by date then id, delete", async () => {
			await repo.saveCardPayment(sampleCardPayment({ id: "b", date: "2026-10-02" }))
			await repo.saveCardPayment(sampleCardPayment({ id: "c", date: "2026-10-01" }))
			await repo.saveCardPayment(sampleCardPayment({ id: "a", date: "2026-10-02" }))
			await repo.saveCardPayment(sampleCardPayment({ id: "z", cardId: "scb" }))
			expect((await repo.listCardPayments("k1")).map((p) => p.id)).toEqual(["c", "a", "b"])
			const edited = sampleCardPayment({
				id: "a",
				date: "2026-10-02",
				amount: 9,
				period: "2026-09",
			})
			await repo.saveCardPayment(edited)
			expect((await repo.listCardPayments("k1"))[1]).toEqual(edited)
			await repo.deleteCardPayment("k1", "a")
			expect((await repo.listCardPayments("k1")).map((p) => p.id)).toEqual(["c", "b"])
			expect(await repo.listCardPayments("scb")).toHaveLength(1)
		})

		test("statement dates: save, list by period, delete", async () => {
			await repo.saveStatementDates(sampleStatementDates({ period: "2026-10" }))
			await repo.saveStatementDates(sampleStatementDates({ period: "2026-09" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "scb" }))
			const dates = await repo.listStatementDates("k1")
			expect(dates.map((d) => d.period)).toEqual(["2026-09", "2026-10"])
			await repo.deleteStatementDates("k1", "2026-09")
			expect((await repo.listStatementDates("k1")).map((d) => d.period)).toEqual(["2026-10"])
			expect(await repo.listStatementDates("scb")).toHaveLength(1)
		})

		test("purchase lists: save, replace, list by date then id, delete", async () => {
			await repo.savePurchaseList(samplePurchaseList({ id: "b", date: "2026-10-06" }))
			await repo.savePurchaseList(samplePurchaseList({ id: "c", date: "2026-10-05" }))
			await repo.savePurchaseList(samplePurchaseList({ id: "a", date: "2026-10-06" }))
			expect((await repo.listPurchaseLists()).map((l) => l.id)).toEqual(["c", "a", "b"])
			const edited = samplePurchaseList({
				id: "a",
				date: "2026-10-06",
				status: "sent",
				sentAt: "2026-10-06T01:00:00.000Z",
			})
			await repo.savePurchaseList(edited)
			expect((await repo.listPurchaseLists())[1]).toEqual(edited)
			await repo.deletePurchaseList("a")
			expect((await repo.listPurchaseLists()).map((l) => l.id)).toEqual(["c", "b"])
		})

		test("locations: save, replace, list by id, delete", async () => {
			await repo.saveLocation(sampleLocation({ id: "phuket", name: "Phuket" }))
			await repo.saveLocation(sampleLocation())
			expect((await repo.listLocations()).map((l) => l.id)).toEqual(["krabi", "phuket"])
			const renamed = sampleLocation({
				name: "Krabi town",
				takesPurchases: false,
			})
			await repo.saveLocation(renamed)
			expect((await repo.listLocations())[0]).toEqual(renamed)
			await repo.deleteLocation("phuket")
			expect(await repo.listLocations()).toEqual([renamed])
		})

		test("deleting a card removes its card payments and statement dates", async () => {
			await repo.saveCard(sampleCard({ id: "k1" }))
			await repo.saveCard(sampleCard({ id: "scb" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "k1" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "k1" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "scb" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "scb" }))
			await repo.deleteCard("k1")
			expect(await repo.listCardPayments("k1")).toEqual([])
			expect(await repo.listStatementDates("k1")).toEqual([])
			expect(await repo.listCardPayments("scb")).toHaveLength(1)
			expect(await repo.listStatementDates("scb")).toHaveLength(1)
		})

		test("cascade does not touch the new records of a card whose id is a prefix", async () => {
			await repo.saveCard(sampleCard({ id: "abc" }))
			await repo.saveCard(sampleCard({ id: "abc:def" }))
			await repo.saveCardPayment(sampleCardPayment({ cardId: "abc" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "abc" }))
			await repo.saveCardPayment(sampleCardPayment({ id: "cp2", cardId: "abc:def" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "abc:def" }))
			await repo.deleteCard("abc")
			expect(await repo.listCardPayments("abc")).toEqual([])
			expect(await repo.listStatementDates("abc")).toEqual([])
			expect(await repo.listCardPayments("abc:def")).toHaveLength(1)
			expect(await repo.listStatementDates("abc:def")).toHaveLength(1)
		})

		test("a card id containing ':' does not collide with another card's records", async () => {
			await repo.saveCard(sampleCard({ id: "a:b" }))
			await repo.saveCard(sampleCard({ id: "a" }))
			await repo.savePurchase(samplePurchase({ id: "c", cardId: "a:b" }))
			await repo.savePurchase(samplePurchase({ id: "b:c", cardId: "a" }))
			await repo.saveCardPayment(sampleCardPayment({ id: "c", cardId: "a:b" }))
			await repo.saveCardPayment(sampleCardPayment({ id: "b:c", cardId: "a" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "a:b", period: "x" }))
			await repo.saveStatementDates(sampleStatementDates({ cardId: "a", period: "b:x" }))
			expect((await repo.listPurchases("a:b")).map((p) => p.id)).toEqual(["c"])
			expect((await repo.listPurchases("a")).map((p) => p.id)).toEqual(["b:c"])
			expect((await repo.listCardPayments("a:b")).map((p) => p.id)).toEqual(["c"])
			expect((await repo.listCardPayments("a")).map((p) => p.id)).toEqual(["b:c"])
			expect((await repo.listStatementDates("a:b")).map((d) => d.period)).toEqual(["x"])
			expect((await repo.listStatementDates("a")).map((d) => d.period)).toEqual(["b:x"])
		})

		test("clearAll removes the new records", async () => {
			await repo.saveCardPayment(sampleCardPayment())
			await repo.saveStatementDates(sampleStatementDates())
			await repo.savePurchaseList(samplePurchaseList())
			await repo.saveLocation(sampleLocation())
			await repo.clearAll()
			expect(await repo.listCardPayments("k1")).toEqual([])
			expect(await repo.listStatementDates("k1")).toEqual([])
			expect(await repo.listPurchaseLists()).toEqual([])
			expect(await repo.listLocations()).toEqual([])
		})

		test("refuses to delete a card that has purchases", async () => {
			await repo.saveCard(sampleCard())
			await repo.savePurchase(samplePurchase())
			expect(await guardKey(repo.deleteCard("k1"))).toBe("guard.cardHasPurchases")
			expect(await repo.getCard("k1")).not.toBeNull()
			expect(await repo.listPurchases("k1")).toHaveLength(1)
		})

		test("refuses to delete a card on a draft or sent list, not a saved one", async () => {
			await repo.saveCard(sampleCard())
			for (const status of ["draft", "sent"] as const) {
				await repo.savePurchaseList(samplePurchaseList({ status }))
				expect(await guardKey(repo.deleteCard("k1"))).toBe("guard.cardOnList")
				expect(await repo.getCard("k1")).not.toBeNull()
			}
			await repo.savePurchaseList(samplePurchaseList({ status: "saved" }))
			await repo.deleteCard("k1")
			expect(await repo.getCard("k1")).toBeNull()
		})

		test("refuses to delete a limit group a card uses", async () => {
			await repo.saveLimitGroup(sampleLimitGroup())
			await repo.saveCard(sampleCard({ limitGroupId: "pool" }))
			expect(await guardKey(repo.deleteLimitGroup("pool"))).toBe("guard.groupInUse")
			expect(await repo.listLimitGroups()).toHaveLength(1)
			await repo.saveCard(sampleCard({ limitGroupId: "other" }))
			await repo.deleteLimitGroup("pool")
			expect(await repo.listLimitGroups()).toEqual([])
		})

		test("refuses to delete a location a card is kept in", async () => {
			await repo.saveLocation(sampleLocation())
			await repo.saveCard(sampleCard({ location: "krabi" }))
			expect(await guardKey(repo.deleteLocation("krabi"))).toBe("guard.locationInUse")
			expect(await repo.listLocations()).toHaveLength(1)
		})

		test("refuses to change or delete the built-in Unknown location, except raw", async () => {
			const unknown = { id: "unknown", name: "Unknown", takesPurchases: false }
			await repo.saveLocation(unknown, { raw: true })
			expect(await guardKey(repo.saveLocation({ ...unknown, name: "Lost" }))).toBe("guard.locationBuiltIn")
			expect(await guardKey(repo.saveLocation({ ...unknown, takesPurchases: true }))).toBe("guard.locationBuiltIn")
			expect(await guardKey(repo.deleteLocation("unknown"))).toBe("guard.locationBuiltIn")
			expect(await repo.listLocations()).toEqual([unknown])
			await repo.deleteLocation("unknown", { raw: true })
			expect(await repo.listLocations()).toEqual([])
		})

		test("a location can be deleted once no card is kept there", async () => {
			await repo.saveLocation(sampleLocation())
			await repo.saveCard(sampleCard({ location: "krabi" }))
			await repo.saveCard(sampleCard({ location: "bangkok" }))
			await repo.deleteLocation("krabi")
			expect(await repo.listLocations()).toEqual([])
		})

		test("owners: save, replace, list by id, delete", async () => {
			await repo.saveOwner(sampleOwner({ id: "pim", name: "Pim" }))
			await repo.saveOwner(sampleOwner())
			expect((await repo.listOwners()).map((o) => o.id)).toEqual(["KC", "pim"])
			await repo.saveOwner(sampleOwner({ name: "Kamontat" }))
			expect((await repo.listOwners())[0]).toEqual({ id: "KC", name: "Kamontat" })
			await repo.deleteOwner("pim")
			expect(await repo.listOwners()).toEqual([{ id: "KC", name: "Kamontat" }])
		})

		test("clearAll removes the owners", async () => {
			await repo.saveOwner(sampleOwner())
			await repo.clearAll()
			expect(await repo.listOwners()).toEqual([])
		})

		test("refuses to delete an owner a limit group names", async () => {
			await repo.saveOwner(sampleOwner())
			await repo.saveLimitGroup(sampleLimitGroup({ owner: "KC" }))
			expect(await guardKey(repo.deleteOwner("KC"))).toBe("guard.ownerInUse")
			expect(await repo.listOwners()).toHaveLength(1)
		})

		test("a group with no owner holds KC, the default", async () => {
			await repo.saveOwner(sampleOwner())
			await repo.saveLimitGroup(ownerless())
			expect(await guardKey(repo.deleteOwner("KC"))).toBe("guard.ownerInUse")
		})

		test("refuses to delete an owner a supplementary card names, not a stale one on another card", async () => {
			await repo.saveOwner(sampleOwner({ id: "pim", name: "Pim" }))
			await repo.saveCard(sampleCard({ id: "a", owner: "pim" }))
			await repo.saveCard(sampleCard({ id: "b", supplementary: true, owner: "pim" }))
			expect(await guardKey(repo.deleteOwner("pim"))).toBe("guard.ownerInUse")
			await repo.saveCard(sampleCard({ id: "b", supplementary: false, owner: "pim" }))
			await repo.deleteOwner("pim")
			expect(await repo.listOwners()).toEqual([])
		})
	})
}

/**
 * Runs the stamping and tombstone behaviour (DD-239, DD-240) of a repository built with a clock:
 * `create(now)` must return a fresh, empty repository that reads the time from `now`.
 */
export function repositoryClockContract(name: string, create: (now: () => Date) => Repository): void {
	describe(`${name} repository stamps and tombstones`, () => {
		let time = "2026-12-01T00:00:00.000Z"
		let repo: Repository

		beforeEach(() => {
			time = "2026-12-01T00:00:00.000Z"
			repo = create(() => new Date(time))
		})

		test("a save stamps each kind with the clock's time", async () => {
			await repo.saveOwner(sampleOwner())
			await repo.saveLocation(sampleLocation())
			await repo.saveLimitGroup(sampleLimitGroup())
			await repo.saveCard(sampleCard())
			await repo.savePurchase(samplePurchase())
			await repo.saveCardPayment(sampleCardPayment())
			await repo.saveStatementDates(sampleStatementDates())
			await repo.savePurchaseList(samplePurchaseList())
			const all = [
				...(await repo.listOwners()),
				...(await repo.listLocations()),
				...(await repo.listLimitGroups()),
				...(await repo.listCards()),
				...(await repo.listPurchases("k1")),
				...(await repo.listCardPayments("k1")),
				...(await repo.listStatementDates("k1")),
				...(await repo.listPurchaseLists()),
			]
			expect(all).toHaveLength(8)
			for (const record of all) expect(record.updatedAt).toBe(time)
		})

		test("an edit moves the stamp on, whatever the record carried", async () => {
			await repo.saveCard(sampleCard({ updatedAt: "2020-01-01T00:00:00.000Z" }))
			expect((await repo.getCard("k1"))?.updatedAt).toBe(time)
		})

		test("a raw save writes the record as given", async () => {
			await repo.saveCard(sampleCard(), { raw: true })
			expect((await repo.getCard("k1"))?.updatedAt).toBeUndefined()
			await repo.saveCard(sampleCard({ updatedAt: "2020-01-01T00:00:00.000Z" }), { raw: true })
			expect((await repo.getCard("k1"))?.updatedAt).toBe("2020-01-01T00:00:00.000Z")
		})

		test("a delete leaves a tombstone with the clock's time", async () => {
			await repo.savePurchase(samplePurchase())
			time = "2026-12-02T00:00:00.000Z"
			await repo.deletePurchase("k1", "p1")
			expect(await repo.listDeleted()).toEqual([
				{ kind: "purchase", key: "k1:p1", deletedAt: "2026-12-02T00:00:00.000Z" },
			])
		})

		test("deleting what is not stored, or a raw delete, leaves no tombstone", async () => {
			await repo.deletePurchaseList("nothing")
			await repo.savePurchaseList(samplePurchaseList())
			await repo.deletePurchaseList("l1", { raw: true })
			expect(await repo.listPurchaseLists()).toEqual([])
			expect(await repo.listDeleted()).toEqual([])
		})

		test("moving a purchase to another date leaves no tombstone", async () => {
			await repo.savePurchase(samplePurchase())
			await repo.savePurchase(samplePurchase({ date: "2026-09-09" }))
			expect(await repo.listDeleted()).toEqual([])
		})

		test("a card's delete leaves tombstones for it and what it cascades", async () => {
			await repo.saveCard(sampleCard())
			await repo.saveCardPayment(sampleCardPayment())
			await repo.saveStatementDates(sampleStatementDates())
			await repo.deleteCard("k1")
			const kinds = (await repo.listDeleted()).map((t) => `${t.kind} ${t.key}`).sort()
			expect(kinds).toEqual(["card k1", "payment k1:cp1", "statementDates k1:2026-09"])
		})

		test("every kind leaves its tombstone", async () => {
			await repo.saveOwner(sampleOwner({ id: "pim", name: "Pim" }))
			await repo.saveLocation(sampleLocation({ id: "far" }))
			await repo.saveLimitGroup(sampleLimitGroup({ id: "spare" }))
			await repo.saveCardPayment(sampleCardPayment())
			await repo.saveStatementDates(sampleStatementDates())
			await repo.deleteOwner("pim")
			await repo.deleteLocation("far")
			await repo.deleteLimitGroup("spare")
			await repo.deleteCardPayment("k1", "cp1")
			await repo.deleteStatementDates("k1", "2026-09")
			const kinds = (await repo.listDeleted()).map((t) => `${t.kind} ${t.key}`).sort()
			expect(kinds).toEqual([
				"limitGroup spare",
				"location far",
				"owner pim",
				"payment k1:cp1",
				"statementDates k1:2026-09",
			])
		})

		test("a refused delete leaves no tombstone", async () => {
			await repo.saveCard(sampleCard())
			await repo.savePurchase(samplePurchase())
			await expect(repo.deleteCard("k1")).rejects.toThrow()
			expect(await repo.listDeleted()).toEqual([])
		})

		test("saving a record again forgets its tombstone, raw or not", async () => {
			await repo.saveCard(sampleCard())
			await repo.deleteCard("k1")
			await repo.saveCard(sampleCard(), { raw: true })
			expect(await repo.listDeleted()).toEqual([])
		})

		test("saveDeleted keeps the later of two times for a key", async () => {
			const early = { kind: "card", key: "k1", deletedAt: "2026-01-01T00:00:00.000Z" } as const
			const late = { ...early, deletedAt: "2026-02-01T00:00:00.000Z" }
			await repo.saveDeleted(late)
			await repo.saveDeleted(early)
			expect(await repo.listDeleted()).toEqual([late])
		})

		test("pruneDeleted drops tombstones from before a time", async () => {
			await repo.saveDeleted({ kind: "card", key: "a", deletedAt: "2026-01-01T00:00:00.000Z" })
			await repo.saveDeleted({ kind: "card", key: "b", deletedAt: "2026-03-01T00:00:00.000Z" })
			await repo.pruneDeleted("2026-02-01T00:00:00.000Z")
			expect((await repo.listDeleted()).map((t) => t.key)).toEqual(["b"])
		})

		test("clearAll forgets the tombstones", async () => {
			await repo.saveDeleted({ kind: "card", key: "a", deletedAt: "2026-01-01T00:00:00.000Z" })
			await repo.clearAll()
			expect(await repo.listDeleted()).toEqual([])
		})
	})
}
