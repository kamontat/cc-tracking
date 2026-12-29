import type { Card, CardPayment, PlainDate, Purchase, PurchaseList, StatementDates } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"

import {
	type BalanceShift,
	balanceShifts,
	type PurgeAge,
	type PurgeKind,
	type PurgePlan,
	pickPlan,
	planByType,
	planPurge,
	purgeCutoff,
} from "#lib/domain/purge"

/** Everything a clean plans from, read once so each choice in the sheet recounts at once. */
export type PurgeData = {
	cards: Card[]
	purchases: Purchase[]
	payments: CardPayment[]
	frozen: StatementDates[]
	lists: PurchaseList[]
}

export async function readPurgeData(repo: Repository): Promise<PurgeData> {
	const cards = await repo.listCards()
	const perCard = await Promise.all(
		cards.map(async (card) => ({
			purchases: await repo.listPurchases(card.id),
			payments: await repo.listCardPayments(card.id),
			frozen: await repo.listStatementDates(card.id),
		})),
	)
	return {
		cards,
		purchases: perCard.flatMap((c) => c.purchases),
		payments: perCard.flatMap((c) => c.payments),
		frozen: perCard.flatMap((c) => c.frozen),
		lists: await repo.listPurchaseLists(),
	}
}

/**
 * How *Delete data* deletes (DD-253): `paid` takes only what is paid off, a paid purchase with the
 * payments that paid it, so no balance moves; `all` takes every record it is pointed at.
 */
export type DeleteWay = "paid" | "all"

/** What the Delete panel has picked: the kinds, the first day kept, and the way. */
export type PurgeChoice = {
	/** Records dated before this day go. */
	cutoff: PlainDate
	way: DeleteWay
	kinds: ReadonlySet<PurgeKind>
}

export type PurgePreview = {
	cutoff: PlainDate
	plan: PurgePlan
	/** Cards whose owed or credit the plan moves; always none for *Paid off only*. */
	shifts: BalanceShift[]
}

/**
 * Plans a clean from what was read, for the panel's choice. *Paid off only* takes the paid
 * purchases and their payments when either is ticked, since they go together, and the saved
 * lists when ticked; *Everything matching* takes exactly the ticked kinds (DD-252).
 */
export function previewClean(data: PurgeData, choice: PurgeChoice, today: PlainDate): PurgePreview {
	const { cutoff, kinds } = choice
	if (choice.way === "paid") {
		const full = planPurge(data.cards, data.purchases, data.payments, data.frozen, data.lists, cutoff, today)
		const pairs = kinds.has("purchases") || kinds.has("payments")
		return { cutoff, plan: pickPlan(full, { pairs, lists: kinds.has("lists") }), shifts: [] }
	}
	const plan = planByType(data.purchases, data.payments, data.lists, cutoff, kinds)
	return { cutoff, plan, shifts: balanceShifts(data.cards, data.purchases, data.payments, data.frozen, plan, today) }
}

/** Plan what deleting old records would remove, keeping balances (RD-18). */
export async function previewPurge(
	repo: Repository,
	age: PurgeAge,
	today: PlainDate,
): Promise<{ plan: PurgePlan; cutoff: PlainDate }> {
	const cutoff = purgeCutoff(age, today)
	const { plan } = previewClean(
		await readPurgeData(repo),
		{ cutoff, way: "paid", kinds: new Set(["purchases", "lists"]) },
		today,
	)
	return { plan, cutoff }
}

/**
 * Write a plan to storage: delete its purchases, payments, saved lists and frozen statement
 * dates, and save the trimmed payments. Each delete leaves a tombstone, so a later merge does
 * not bring the old records back (DD-240). With `cutoff`, the tombstones from before that day
 * go too. A failure part-way leaves what was already written.
 */
export async function applyPurge(repo: Repository, plan: PurgePlan, cutoff?: PlainDate): Promise<void> {
	// A purchase knows its card, so the plan's bare ids are found in what is stored.
	const going = new Set(plan.purchaseIds)
	for (const card of await repo.listCards()) {
		for (const p of await repo.listPurchases(card.id)) {
			if (going.has(p.id)) await repo.deletePurchase(card.id, p.id)
		}
	}
	for (const p of plan.paymentIds) await repo.deleteCardPayment(p.cardId, p.id)
	for (const p of plan.trimmed) await repo.saveCardPayment(p)
	for (const id of plan.listIds) await repo.deletePurchaseList(id)
	for (const f of plan.frozenPeriods) await repo.deleteStatementDates(f.cardId, f.period)
	// The start of the cutoff day in Bangkok, where every date in the app is (DR-02).
	if (cutoff) await repo.pruneDeleted(new Date(`${cutoff}T00:00:00+07:00`).toISOString())
}
