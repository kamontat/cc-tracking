import type { Card, CardPayment, PlainDate, Purchase, PurchaseList, StatementDates } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"

import { compareDates } from "#lib/domain/date"
import {
	type BalanceShift,
	balanceShifts,
	type PurgeAge,
	type PurgeKind,
	type PurgeMode,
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

/** What the sheet has picked (DD-252). */
export type PurgeChoice = {
	age: PurgeAge
	mode: PurgeMode
	/** *Keep balances*: the paid purchases with their payments, and the saved lists. */
	pairs: boolean
	lists: boolean
	/** *By type*: the kinds ticked. */
	kinds: ReadonlySet<PurgeKind>
}

export type PurgePreview = {
	cutoff: PlainDate
	plan: PurgePlan
	/** Every purchase dated before the cutoff, so *Keep balances* can say how many stay. */
	older: number
	/** What each tick would take on its own, for the counts beside them. */
	available: { purchases: number; payments: number; lists: number }
	/** Cards whose owed or credit the plan moves; always none in *Keep balances*. */
	shifts: BalanceShift[]
}

/** Plans a clean from what was read, for the sheet's current choice. */
export function previewClean(data: PurgeData, choice: PurgeChoice, today: PlainDate): PurgePreview {
	const cutoff = purgeCutoff(choice.age, today)
	const older = data.purchases.filter((p) => compareDates(p.date, cutoff) < 0).length
	if (choice.mode === "balanced") {
		const full = planPurge(data.cards, data.purchases, data.payments, data.frozen, data.lists, cutoff, today)
		return {
			cutoff,
			plan: pickPlan(full, { pairs: choice.pairs, lists: choice.lists }),
			older,
			available: { purchases: full.purchaseIds.length, payments: full.paymentIds.length, lists: full.listIds.length },
			shifts: [],
		}
	}
	const every = planByType(
		data.purchases,
		data.payments,
		data.lists,
		cutoff,
		new Set(["purchases", "payments", "lists"]),
	)
	const plan = planByType(data.purchases, data.payments, data.lists, cutoff, choice.kinds)
	return {
		cutoff,
		plan,
		older,
		available: { purchases: every.purchaseIds.length, payments: every.paymentIds.length, lists: every.listIds.length },
		shifts: balanceShifts(data.cards, data.purchases, data.payments, data.frozen, plan, today),
	}
}

/**
 * Plan what deleting old purchases would remove, keeping balances (RD-18). `older` counts every
 * purchase dated before `cutoff`, so a screen can say how many of them stay.
 */
export async function previewPurge(
	repo: Repository,
	age: PurgeAge,
	today: PlainDate,
): Promise<{ plan: PurgePlan; older: number; cutoff: PlainDate }> {
	const data = await readPurgeData(repo)
	const { plan, older, cutoff } = previewClean(
		data,
		{ age, mode: "balanced", pairs: true, lists: true, kinds: new Set() },
		today,
	)
	return { plan, older, cutoff }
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
