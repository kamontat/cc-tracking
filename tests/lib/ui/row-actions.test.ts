import type { Card, CardPayment, ListStatus, PurchaseList } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import { InMemoryRepository } from "#lib/storage/repository"
import { loadMoneyData } from "#lib/ui/money-data"
import {
	cancelWaitingList,
	confirmCard,
	confirmWaitingList,
	deleteDraftList,
	deletePlannedPayment,
	duplicateStoredList,
	markPlanPaid,
	mergeSameDayLists,
	moveListToDraft,
	sendDraftList,
} from "#lib/ui/row-actions"

const TODAY = "2026-10-31"
const card: Card = {
	id: "A",
	name: "A",
	last4: "0000",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 25, dueOffsetDays: 20 },
	archived: false,
	limitGroupId: "g1",
}
const planned: CardPayment = {
	id: "c1",
	cardId: "A",
	date: "2026-10-01",
	amount: 4_000_00,
	status: "planned",
}
const list = (status: ListStatus): PurchaseList => ({
	id: "l1",
	date: "2026-10-30",
	status,
	lines: [{ cardId: "A", amount: 500_00 }],
	...(status === "draft" ? {} : { sentAt: "2026-10-30T01:00:00.000Z" }),
})

const setup = async () => {
	const repo = new InMemoryRepository()
	await repo.saveCard(card)
	return repo
}

test("markPlanPaid saves the payment as paid", async () => {
	const repo = await setup()
	await repo.saveCardPayment(planned)
	const data = await loadMoneyData(repo, TODAY)
	await markPlanPaid(repo, data, planned, TODAY)
	const [stored] = await repo.listCardPayments("A")
	expect(stored?.status).toBe("paid")
})

test("deletePlannedPayment removes the payment", async () => {
	const repo = await setup()
	await repo.saveCardPayment(planned)
	await deletePlannedPayment(repo, planned)
	expect(await repo.listCardPayments("A")).toEqual([])
})

test("confirmWaitingList saves the list and makes every line", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("sent"))
	await confirmWaitingList(repo, "l1", new Date("2026-11-01T00:00:00Z"))
	const [stored] = await repo.listPurchaseLists()
	expect(stored?.status).toBe("saved")
	expect((await repo.listPurchases("A")).length).toBe(1)
})

test("deleteDraftList deletes a draft in one step", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("draft"))
	await deleteDraftList(repo, "l1")
	expect(await repo.listPurchaseLists()).toEqual([])
})

test("deleteDraftList refuses a list no longer a draft", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("sent"))
	await expect(deleteDraftList(repo, "l1")).rejects.toThrow()
	expect((await repo.listPurchaseLists()).length).toBe(1)
})

test("deleteDraftList refuses a missing list", async () => {
	const repo = await setup()
	await expect(deleteDraftList(repo, "nope")).rejects.toThrow()
})

test("mergeSameDayLists merges the other same-day lists of its status into it", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("draft"))
	await repo.savePurchaseList({ ...list("draft"), id: "l2", lines: [{ cardId: "A", amount: 200_00 }] })
	await repo.savePurchaseList({ ...list("sent"), id: "l3" })
	await mergeSameDayLists(repo, "l1")
	const stored = await repo.listPurchaseLists()
	expect(stored.map((l) => l.id).sort()).toEqual(["l1", "l3"])
	expect(stored.find((l) => l.id === "l1")?.lines).toEqual([
		{ cardId: "A", amount: 500_00 },
		{ cardId: "A", amount: 200_00 },
	])
})

test("mergeSameDayLists refuses when nothing shares the list's day and status", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("draft"))
	await repo.savePurchaseList({ ...list("sent"), id: "l3" })
	await expect(mergeSameDayLists(repo, "l1")).rejects.toThrow()
	expect((await repo.listPurchaseLists()).length).toBe(2)
})

describe("sendDraftList", () => {
	const NOW = "2026-10-31T03:00:00.000Z"
	const draft: PurchaseList = {
		id: "d1",
		date: "2026-10-30",
		status: "draft",
		lines: [
			{ cardId: "A", amount: 500_00, note: "fuel" },
			{ cardId: "A", amount: 0 },
		],
	}

	test("marks a draft sent now, dropping the orders with no amount", async () => {
		const repo = await setup()
		await repo.savePurchaseList(draft)
		expect(await sendDraftList(repo, "d1", { now: NOW, merge: false })).toBe("d1")
		expect(await repo.listPurchaseLists()).toEqual([
			{
				id: "d1",
				date: "2026-10-30",
				status: "sent",
				sentAt: NOW,
				lines: [{ cardId: "A", amount: 500_00, note: "fuel" }],
			},
		])
	})

	test("refuses a draft with no amount, and a list that is no longer a draft", async () => {
		const repo = await setup()
		await repo.savePurchaseList({ ...draft, lines: [{ cardId: "A", amount: 0 }] })
		await expect(sendDraftList(repo, "d1", { now: NOW, merge: false })).rejects.toThrow("purchaseList.error.noAmount")
		await repo.savePurchaseList({ ...draft, status: "sent", sentAt: NOW })
		await expect(sendDraftList(repo, "d1", { now: NOW, merge: false })).rejects.toThrow("purchaseList.error.notDraft")
	})

	test("with merge, adds its orders to the day's waiting list and removes the draft", async () => {
		const repo = await setup()
		await repo.savePurchaseList(draft)
		await repo.savePurchaseList({ ...list("sent"), id: "w1", date: "2026-10-30" })
		expect(await sendDraftList(repo, "d1", { now: NOW, merge: true })).toBe("w1")
		const stored = await repo.listPurchaseLists()
		expect(stored.map((l) => l.id)).toEqual(["w1"])
		expect(stored[0]?.lines).toEqual([
			{ cardId: "A", amount: 500_00 },
			{ cardId: "A", amount: 500_00, note: "fuel" },
		])
		expect(stored[0]?.sentAt).toBe("2026-10-30T01:00:00.000Z")
	})

	test("keeping it separate leaves the day's waiting list alone", async () => {
		const repo = await setup()
		await repo.savePurchaseList(draft)
		await repo.savePurchaseList({ ...list("sent"), id: "w1", date: "2026-10-30" })
		expect(await sendDraftList(repo, "d1", { now: NOW, merge: false })).toBe("d1")
		expect((await repo.listPurchaseLists()).map((l) => [l.id, l.status])).toEqual([
			["d1", "sent"],
			["w1", "sent"],
		])
	})
})

describe("merging saved lists", () => {
	const saved = (id: string, amount: number): PurchaseList => ({
		...list("saved"),
		id,
		lines: [{ cardId: "A", amount, made: true, purchaseId: `${id}-0` }],
	})
	const stocked = async () => {
		const repo = await setup()
		for (const [id, amount] of [
			["l1", 500_00],
			["l2", 200_00],
		] as const) {
			await repo.savePurchaseList(saved(id, amount))
			await repo.savePurchase({ id: `${id}-0`, cardId: "A", date: TODAY, amount, note: "", listId: id })
		}
		return repo
	}

	test("is refused outside developer mode, and nothing is written", async () => {
		const repo = await stocked()
		await expect(mergeSameDayLists(repo, "l1")).rejects.toThrow("card.error.purchaseLocked")
		expect((await repo.listPurchaseLists()).length).toBe(2)
	})

	test("in developer mode, joins the lines and moves the other list's purchases onto it", async () => {
		const repo = await stocked()
		await mergeSameDayLists(repo, "l1", true)
		const stored = await repo.listPurchaseLists()
		expect(stored.map((l) => l.id)).toEqual(["l1"])
		expect(stored[0]?.lines.map((l) => l.purchaseId)).toEqual(["l1-0", "l2-0"])
		expect((await repo.listPurchases("A")).map((p) => [p.id, p.listId])).toEqual([
			["l1-0", "l1"],
			["l2-0", "l1"],
		])
		const data = await loadMoneyData(repo, TODAY)
		expect(data.lists[0]?.lines.some((l) => l.gone)).toBe(false)
	})

	test("one stopped after writing the merged list finishes on a second try", async () => {
		const repo = await stocked()
		// The merged list was written, then the run stopped.
		await repo.savePurchaseList({
			...saved("l1", 500_00),
			lines: [...saved("l1", 500_00).lines, ...saved("l2", 200_00).lines],
		})
		await mergeSameDayLists(repo, "l1", true)
		const stored = await repo.listPurchaseLists()
		expect(stored.map((l) => l.id)).toEqual(["l1"])
		expect(stored[0]?.lines).toHaveLength(2)
		expect((await repo.listPurchases("A")).every((p) => p.listId === "l1")).toBe(true)
	})
})

test("duplicateStoredList writes a draft copy dated today and returns its id", async () => {
	const repo = await setup()
	await repo.savePurchaseList({ ...list("saved"), lines: [{ cardId: "A", amount: 500_00, made: false, note: "n" }] })
	const id = await duplicateStoredList(repo, "l1", { newId: () => "l9", today: TODAY })
	expect(id).toBe("l9")
	const copy = (await repo.listPurchaseLists()).find((l) => l.id === "l9")
	expect(copy).toEqual({ id: "l9", date: TODAY, status: "draft", lines: [{ cardId: "A", amount: 500_00, note: "n" }] })
	expect((await repo.listPurchaseLists()).length).toBe(2)
})

test("duplicateStoredList refuses a missing list", async () => {
	const repo = await setup()
	await expect(duplicateStoredList(repo, "nope", { newId: () => "l9", today: TODAY })).rejects.toThrow()
})

test("moveListToDraft makes a waiting list a draft again", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("sent"))
	await moveListToDraft(repo, "l1")
	const [stored] = await repo.listPurchaseLists()
	expect(stored?.status).toBe("draft")
	expect(stored?.sentAt).toBeUndefined()
})

test("moveListToDraft refuses a list no longer waiting", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("saved"))
	await expect(moveListToDraft(repo, "l1")).rejects.toThrow()
	expect((await repo.listPurchaseLists())[0]?.status).toBe("saved")
})

test("cancelWaitingList deletes a waiting list in one step", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("sent"))
	await cancelWaitingList(repo, "l1")
	expect(await repo.listPurchaseLists()).toEqual([])
})

test("cancelWaitingList refuses a list no longer waiting", async () => {
	const repo = await setup()
	await repo.savePurchaseList(list("draft"))
	await expect(cancelWaitingList(repo, "l1")).rejects.toThrow()
	expect((await repo.listPurchaseLists()).length).toBe(1)
})

describe("confirmCard (DD-259)", () => {
	test("saves the stored card as it is, stamped now", async () => {
		const repo = new InMemoryRepository({ now: () => new Date("2026-10-31T03:00:00Z") })
		await repo.saveCard({ ...card, updatedAt: "2026-01-01T00:00:00.000Z" }, { raw: true })
		await confirmCard(repo, "A")
		expect(await repo.getCard("A")).toEqual({ ...card, updatedAt: "2026-10-31T03:00:00.000Z" })
	})

	test("refuses a card gone", async () => {
		await expect(confirmCard(new InMemoryRepository(), "A")).rejects.toMatchObject({ key: "home.stale.error" })
	})
})
