import type { Card, Purchase, PurchaseList } from "#lib/domain/types"

import { expect, test } from "vitest"

import { linkSavedLists } from "#lib/storage/link-saved-lists"
import { InMemoryRepository } from "#lib/storage/repository"

const card = (id: string): Card => ({
	id,
	name: id,
	last4: "1234",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 10, dueOffsetDays: 25 },
	archived: false,
})

const purchase = (id: string, cardId: string, amount: number): Purchase => ({
	id,
	cardId,
	date: "2026-10-01",
	amount,
	note: "",
})

/** A list saved before the link was stored: made lines carry what was spent, no purchase id. */
const oldSaved: PurchaseList = {
	id: "l1",
	date: "2026-10-01",
	status: "saved",
	lines: [
		{ cardId: "a", amount: 100, made: true, actual: 90 },
		{ cardId: "b", amount: 200, made: false },
		{ cardId: "a", amount: 300, made: true, actual: 250 },
		{ cardId: "b", amount: 400, made: true },
	],
}

async function seeded() {
	const repo = new InMemoryRepository()
	await repo.saveCard(card("a"))
	await repo.saveCard(card("b"))
	return repo
}

test("links each made line to <list id>-k and each purchase back to its list", async () => {
	const repo = await seeded()
	await repo.savePurchase(purchase("l1-0", "a", 90))
	await repo.savePurchase(purchase("l1-1", "a", 250))
	await repo.savePurchase(purchase("l1-2", "b", 400))
	await repo.savePurchaseList(oldSaved)

	await linkSavedLists(repo)

	const [list] = await repo.listPurchaseLists()
	expect(list?.lines).toEqual([
		{ cardId: "a", amount: 100, made: true, purchaseId: "l1-0" },
		{ cardId: "b", amount: 200, made: false },
		{ cardId: "a", amount: 300, made: true, purchaseId: "l1-1" },
		{ cardId: "b", amount: 400, made: true, purchaseId: "l1-2" },
	])
	expect((await repo.listPurchases("a")).map((p) => p.listId)).toEqual(["l1", "l1"])
	expect((await repo.listPurchases("b")).map((p) => p.listId)).toEqual(["l1"])
})

test("a line whose purchase was deleted keeps what it cost", async () => {
	const repo = await seeded()
	await repo.savePurchase(purchase("l1-0", "a", 90))
	await repo.savePurchase(purchase("l1-2", "b", 400))
	await repo.savePurchaseList(oldSaved)

	await linkSavedLists(repo)

	const [list] = await repo.listPurchaseLists()
	expect(list?.lines[2]).toEqual({ cardId: "a", amount: 300, made: true, actual: 250, purchaseId: "l1-1" })
})

test("a purchase moved to another card is still found", async () => {
	const repo = await seeded()
	await repo.savePurchase(purchase("l1-0", "b", 90))
	await repo.savePurchaseList({ ...oldSaved, lines: oldSaved.lines.slice(0, 1) })

	await linkSavedLists(repo)

	expect((await repo.listPurchases("b"))[0]?.listId).toBe("l1")
	expect((await repo.listPurchaseLists())[0]?.lines[0]).toEqual({
		cardId: "a",
		amount: 100,
		made: true,
		purchaseId: "l1-0",
	})
})

test("a purchase entered by hand, and drafts, are left alone; a second run changes nothing", async () => {
	const repo = await seeded()
	await repo.savePurchase(purchase("manual", "a", 5))
	await repo.savePurchase(purchase("l1-0", "a", 90))
	const draft: PurchaseList = { id: "d", date: "2026-10-02", status: "draft", lines: [{ cardId: "a", amount: 1 }] }
	await repo.savePurchaseList(draft)
	await repo.savePurchaseList({ ...oldSaved, lines: oldSaved.lines.slice(0, 1) })

	await linkSavedLists(repo)
	const once = { lists: await repo.listPurchaseLists(), purchases: await repo.listPurchases("a") }
	await linkSavedLists(repo)

	expect(once.purchases.find((p) => p.id === "manual")?.listId).toBeUndefined()
	expect(once.lists.find((l) => l.id === "d")).toEqual(draft)
	expect({ lists: await repo.listPurchaseLists(), purchases: await repo.listPurchases("a") }).toEqual(once)
})
