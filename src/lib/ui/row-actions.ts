import type { CardPayment, PlainDate, PurchaseList } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"
import type { MoneyData } from "#lib/ui/money-data"

import { markPaid } from "#lib/domain/pay"
import { backToDraft, duplicateList, mergeCandidates, mergeLists } from "#lib/domain/purchase-list"
import { MessageError } from "#lib/i18n/error"
import { deletePayment, savePayment } from "#lib/ui/record-payment"
import { writeListReply } from "#lib/ui/save-list-reply"

/*
 * The write actions an opened row runs, shared by Home, Transactions and Lists. Each is a
 * plain storage call: the page wraps it in its own `state.guard` with its own error key.
 */

/** Marks a planned payment paid, keeping the statement dates it now reaches (DD-49). */
export async function markPlanPaid(
	repo: Repository,
	data: MoneyData,
	payment: CardPayment,
	now: PlainDate,
): Promise<void> {
	await savePayment(repo, data, markPaid(payment, now), now)
}

/** A waiting list's *Confirm*: saved as is, every line made (DD-108). */
export async function confirmWaitingList(repo: Repository, listId: string, at: Date): Promise<void> {
	await writeListReply(repo, listId, { now: at })
}

/**
 * *Still up to date* on a card not updated for a while (DD-259): the stored card saved as it is,
 * so its `updatedAt` stamp moves to now; refuses a card gone.
 */
export async function confirmCard(repo: Repository, id: string): Promise<void> {
	const card = await repo.getCard(id)
	if (!card) throw new MessageError("home.stale.error")
	await repo.saveCard(card)
}

export function deletePlannedPayment(repo: Repository, payment: CardPayment): Promise<void> {
	return deletePayment(repo, payment)
}

/**
 * The draft as stored now: one sent or saved since (in another tab, say) is not written
 * over, as the reply page refuses a list already saved.
 */
export async function storedDraft(repo: Repository, id: string): Promise<PurchaseList> {
	const current = (await repo.listPurchaseLists()).find((l) => l.id === id)
	if (!current) throw new MessageError("purchaseList.missing")
	if (current.status !== "draft") throw new MessageError("purchaseList.error.notDraft")
	return current
}

/** Deletes a draft (DD-74; its menu asks first); refuses a list gone or no longer a draft. */
export async function deleteDraftList(repo: Repository, id: string): Promise<void> {
	await storedDraft(repo, id)
	await repo.deletePurchaseList(id)
}

/**
 * Merges every other list on the same day with the same status (drafts, or lists waiting for
 * the spender, or saved lists in Developer mode, DD-227) into the stored list `id` (DD-187). The
 * merged list is written before the others go, so a failure part-way leaves a line twice rather
 * than losing it.
 */
export async function mergeSameDayLists(repo: Repository, id: string, developerMode = false): Promise<void> {
	const lists = await repo.listPurchaseLists()
	const into = lists.find((l) => l.id === id)
	if (!into) throw new MessageError("purchaseList.missing")
	if (into.status === "saved" && !developerMode) throw new MessageError("card.error.purchaseLocked")
	const others = mergeCandidates(into, lists)
	if (others.length === 0) throw new MessageError("purchaseList.error.nothingToMerge")
	// The merged list first, then the purchases pointed at it, then the others gone: a run that
	// stops partway leaves a line on two lists, and running it again finishes (DD-227).
	await repo.savePurchaseList(mergeLists(into, others))
	if (into.status === "saved") {
		const moving = new Set(others.map((other) => other.id))
		for (const card of await repo.listCards()) {
			for (const purchase of await repo.listPurchases(card.id)) {
				if (purchase.listId && moving.has(purchase.listId)) await repo.savePurchase({ ...purchase, listId: into.id })
			}
		}
	}
	for (const other of others) await repo.deletePurchaseList(other.id)
}

/**
 * The list panel's _Mark as sent_ on a draft (DD-228): the stored draft goes to the spender as
 * it is, its orders with no amount dropped, sent `now`. Refused when nothing on it has an amount.
 * With `merge`, its orders join the first list already waiting on its day (the rest of that day's
 * waiting lists folded in too, as the builder does, DD-187), written before the draft goes.
 * Returns the id of the list that now holds the orders.
 */
export async function sendDraftList(
	repo: Repository,
	id: string,
	opts: { now: string; merge: boolean },
): Promise<string> {
	const draft = await storedDraft(repo, id)
	const lines = draft.lines.filter((line) => line.amount > 0)
	if (lines.length === 0) throw new MessageError("purchaseList.error.noAmount")
	const { movedTo: _movedTo, ...rest } = draft
	const sent: PurchaseList = { ...rest, status: "sent", sentAt: opts.now, lines }
	const lists = await repo.listPurchaseLists()
	const [into, ...others] = opts.merge
		? lists.filter((l) => l.id !== id && l.date === draft.date && l.status === "sent")
		: []
	if (!into) {
		await repo.savePurchaseList(sent)
		return id
	}
	await repo.savePurchaseList(mergeLists(into, [sent, ...others]))
	await repo.deletePurchaseList(id)
	for (const other of others) await repo.deletePurchaseList(other.id)
	return into.id
}

/** The stored list `id`, or a refusal when it is gone. */
async function storedList(repo: Repository, id: string): Promise<PurchaseList> {
	const current = (await repo.listPurchaseLists()).find((l) => l.id === id)
	if (!current) throw new MessageError("purchaseList.missing")
	return current
}

/**
 * _Duplicate_: writes a new draft dated `today` with the stored list's cards, planned amounts
 * and notes, whatever its status, and returns the new draft's id.
 */
export async function duplicateStoredList(
	repo: Repository,
	id: string,
	opts: { newId: () => string; today: PlainDate },
): Promise<string> {
	const copy = duplicateList(await storedList(repo, id), { id: opts.newId(), date: opts.today })
	await repo.savePurchaseList(copy)
	return copy.id
}

/** _Move back to draft_: a waiting list becomes a draft again; one no longer waiting is refused. */
export async function moveListToDraft(repo: Repository, id: string): Promise<void> {
	const current = await storedList(repo, id)
	if (current.status !== "sent") throw new MessageError("reply.error.notWaitingMove")
	await repo.savePurchaseList(backToDraft(current))
}

/**
 * _Cancel list_: deletes a waiting list (DD-74), so it stops holding room; nothing was bought. A
 * list no longer waiting (saved in another tab, say) is refused.
 */
export async function cancelWaitingList(repo: Repository, id: string): Promise<void> {
	const current = await storedList(repo, id)
	if (current.status !== "sent") throw new MessageError("reply.error.notWaiting")
	await repo.deletePurchaseList(id)
}
