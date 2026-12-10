import type { Card, CardPayment, Purchase, PurchaseList } from "#lib/domain/types"

import { expect, test } from "vitest"

import { liveLists } from "#lib/domain/saved-list"
import { InMemoryRepository } from "#lib/storage/repository"
import { deletePurchaseRecord, deleteSavedList, saveEditedPurchase } from "#lib/ui/saved-list-actions"

const card = (id: string): Card => ({
	id,
	name: id,
	last4: "0000",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 25, dueOffsetDays: 20 },
	archived: false,
})

const bought = (id: string, cardId: string, amount: number): Purchase => ({
	id,
	cardId,
	date: "2026-10-30",
	amount,
	note: "",
	listId: "l1",
})

const savedList: PurchaseList = {
	id: "l1",
	date: "2026-10-30",
	status: "saved",
	savedAt: "2026-10-30T05:00:00.000Z",
	movedTo: "l1-2",
	lines: [
		{ cardId: "A", amount: 100, made: true, purchaseId: "l1-0" },
		{ cardId: "B", amount: 200, made: false },
		{ cardId: "B", amount: 300, made: true, purchaseId: "l1-1" },
	],
}

const moved: PurchaseList = { id: "l1-2", date: "2026-10-31", status: "draft", lines: [{ cardId: "B", amount: 200 }] }
const manual: Purchase = { id: "m", cardId: "A", date: "2026-10-30", amount: 50, note: "" }
const payment: CardPayment = { id: "p", cardId: "A", date: "2026-10-30", amount: 50, status: "paid" }

const setup = async () => {
	const repo = new InMemoryRepository()
	await repo.saveCard(card("A"))
	await repo.saveCard(card("B"))
	await repo.savePurchase(bought("l1-0", "A", 90))
	await repo.savePurchase(bought("l1-1", "B", 300))
	await repo.savePurchase(manual)
	await repo.saveCardPayment(payment)
	await repo.savePurchaseList(savedList)
	await repo.savePurchaseList(moved)
	return repo
}

const all = async (repo: InMemoryRepository) => [...(await repo.listPurchases("A")), ...(await repo.listPurchases("B"))]

test("deleteSavedList deletes the list and the purchases it made, keeping the moved draft and payments", async () => {
	const repo = await setup()
	await deleteSavedList(repo, "l1", true)
	expect((await all(repo)).map((p) => p.id)).toEqual(["m"])
	expect((await repo.listPurchaseLists()).map((l) => l.id)).toEqual(["l1-2"])
	expect(await repo.listCardPayments("A")).toEqual([payment])
})

test("deleteSavedList refuses while developer mode is off", async () => {
	const repo = await setup()
	await expect(deleteSavedList(repo, "l1", false)).rejects.toMatchObject({ key: "card.error.purchaseLocked" })
	expect((await all(repo)).length).toBe(3)
})

test("deleteSavedList refuses a draft, a waiting list and a missing list", async () => {
	const repo = await setup()
	await expect(deleteSavedList(repo, "l1-2", true)).rejects.toMatchObject({ key: "purchaseList.error.notSaved" })
	await repo.savePurchaseList({ ...moved, id: "w", status: "sent" })
	await expect(deleteSavedList(repo, "w", true)).rejects.toMatchObject({ key: "purchaseList.error.notSaved" })
	await expect(deleteSavedList(repo, "nope", true)).rejects.toMatchObject({ key: "purchaseList.missing" })
})

test("deleteSavedList run again after a failure part-way finishes the job", async () => {
	const repo = await setup()
	const deletePurchase = repo.deletePurchase.bind(repo)
	let calls = 0
	repo.deletePurchase = async (cardId, id) => {
		if (++calls === 2) throw new Error("storage full")
		await deletePurchase(cardId, id)
	}
	await expect(deleteSavedList(repo, "l1", true)).rejects.toThrow("storage full")
	expect((await repo.listPurchaseLists()).map((l) => l.id)).toContain("l1")
	await deleteSavedList(repo, "l1", true)
	expect((await all(repo)).map((p) => p.id)).toEqual(["m"])
	expect((await repo.listPurchaseLists()).map((l) => l.id)).toEqual(["l1-2"])
})

test("deleting a list purchase records what it cost on its line, then deletes it", async () => {
	const repo = await setup()
	await deletePurchaseRecord(repo, bought("l1-0", "A", 90), true)
	expect((await all(repo)).map((p) => p.id)).toEqual(["m", "l1-1"])
	const [list] = (await repo.listPurchaseLists()).filter((l) => l.id === "l1")
	expect(list?.lines[0]).toEqual({ cardId: "A", amount: 100, made: true, purchaseId: "l1-0", actual: 90 })
	const [live] = liveLists([list as PurchaseList], await all(repo))
	expect(live?.lines[0]?.gone).toBe(true)
})

test("a list purchase whose delete stopped after the amount was recorded still reads as bought", async () => {
	const repo = await setup()
	repo.deletePurchase = async () => {
		throw new Error("storage full")
	}
	await expect(deletePurchaseRecord(repo, bought("l1-0", "A", 90), true)).rejects.toThrow()
	const [live] = liveLists(await repo.listPurchaseLists(), await all(repo))
	expect(live?.lines[0]).toMatchObject({ actual: 90 })
	expect(live?.lines[0]?.gone).toBeUndefined()
})

test("a list purchase is not deleted while developer mode is off; one entered by hand is", async () => {
	const repo = await setup()
	await expect(deletePurchaseRecord(repo, bought("l1-0", "A", 90), false)).rejects.toMatchObject({
		key: "card.error.purchaseLocked",
	})
	await deletePurchaseRecord(repo, manual, false)
	expect((await all(repo)).map((p) => p.id)).toEqual(["l1-0", "l1-1"])
})

test("a purchase whose list is gone deletes like one entered by hand", async () => {
	const repo = await setup()
	await repo.deletePurchaseList("l1")
	await deletePurchaseRecord(repo, bought("l1-0", "A", 90), false)
	expect((await all(repo)).map((p) => p.id)).toEqual(["m", "l1-1"])
})

test("an edit to a list purchase needs developer mode and keeps its list", async () => {
	const repo = await setup()
	const { listId: _listId, ...edited } = { ...bought("l1-0", "A", 90), amount: 95, note: "fixed" }
	await expect(saveEditedPurchase(repo, edited, false)).rejects.toMatchObject({ key: "card.error.purchaseLocked" })
	await saveEditedPurchase(repo, edited, true)
	expect((await repo.listPurchases("A")).find((p) => p.id === "l1-0")).toEqual({ ...edited, listId: "l1" })
})

test("an edit to a purchase entered by hand needs nothing", async () => {
	const repo = await setup()
	await saveEditedPurchase(repo, { ...manual, amount: 70 }, false)
	expect((await repo.listPurchases("A")).find((p) => p.id === "m")?.amount).toBe(70)
})
