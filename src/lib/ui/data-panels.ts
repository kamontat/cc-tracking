import type { DataKind, DataScope } from "#lib/domain/data-scope"
import type { PurgeKind, PurgePlan } from "#lib/domain/purge"
import type { RecordOf } from "#lib/domain/record-key"
import type { PlainDate } from "#lib/domain/types"
import type { DeleteWay, PurgeData } from "#lib/storage/purge-run"
import type { Backup } from "#lib/storage/transfer-backup"

import { DATA_KINDS, monthsBefore, scopeOf } from "#lib/domain/data-scope"
import { addDays, compareDates, displayDate } from "#lib/domain/date"
import { formatAmount } from "#lib/domain/money"
import { purgeCutoff } from "#lib/domain/purge"
import { getLocale, t } from "#lib/i18n/index"
import { backupScope } from "#lib/storage/transfer-backup"
import { PREVIEW_ITEM_LIMIT, recordLabel } from "#lib/ui/restore-preview"

/** One record a kind's row opens on (`KindRows`). */
export type KindItem = {
	key: string
	label: string
	/** Colours the bar and badge: add, update, archive, delete, keep or same. */
	act: string
	badge: string
	reason?: string
	diffs?: readonly string[]
	warning?: string
}

/** One kind's row in a data panel's table (`KindRows`): with `items`, it opens on them. */
export type KindRow = {
	key: string
	title: string
	count: number
	sub?: string
	items?: readonly KindItem[]
	/** How many more there are than `items` shows. */
	more?: number
}

/** Export's and Restore's period presets (DD-253); none picked is any date. */
export type PeriodPreset = "" | "3m" | "1y" | "custom"

export const PERIOD_PRESETS = ["3m", "1y", "custom"] as const

/** Delete's ages: one is always picked, `all` reaching every date. */
export type OlderThan = "6m" | "1y" | "3y" | "all" | "custom"

export const OLDER_THAN = ["6m", "1y", "3y", "all", "custom"] as const

/**
 * What is wrong with a custom period (UI-23), for the date it belongs on: no day at all, or a
 * start after the end. Nothing for a preset.
 */
export function periodProblems(preset: string, from: PlainDate, to: PlainDate): { from?: string; to?: string } {
	if (preset !== "custom") return {}
	if (!from && !to) return { from: t("data.problem.pick") }
	if (from && to && compareDates(from, to) > 0) return { to: t("data.problem.order") }
	return {}
}

/** What is wrong with Delete's custom day: none picked. */
export const beforeProblems = (older: OlderThan, before: PlainDate): { to?: string } =>
	older === "custom" && !before ? { to: t("data.problem.pick") } : {}

/** The kinds and period picked, as a scope: a preset counts back from `today`, custom takes its days. */
export function periodScope(
	kinds: readonly DataKind[],
	preset: PeriodPreset,
	from: PlainDate,
	to: PlainDate,
	today: PlainDate,
): DataScope {
	if (preset === "3m") return scopeOf(kinds, { from: monthsBefore(today, 3) })
	if (preset === "1y") return scopeOf(kinds, { from: monthsBefore(today, 12) })
	if (preset === "custom") return scopeOf(kinds, { from, to })
	return scopeOf(kinds)
}

const many = (count: number, one: string, more: string): string =>
	count === 1 ? t(one as never) : t(more as never, { count })

/** "03 Jan 2025 to 28 Dec 2026": the first and last of `dates`, one day alone, or nothing for none. */
function span(dates: readonly PlainDate[]): string {
	if (dates.length === 0) return ""
	const sorted = dates.toSorted(compareDates)
	const locale = getLocale()
	const first = displayDate(sorted[0] as PlainDate, locale)
	const last = displayDate(sorted.at(-1) as PlainDate, locale)
	return first === last ? first : t("data.row.span", { from: first, to: last })
}

/** Export's table (DD-253): a row per kind the copy holds, its count and what it spans. */
export function exportRows(backup: Backup): KindRow[] {
	const kinds = backupScope(backup).kinds
	const rows: Record<DataKind, () => KindRow> = {
		cards: () => ({
			key: "cards",
			title: t("data.row.cards"),
			count: backup.cards.length,
			sub: t("data.row.cardsSub", {
				archived: backup.cards.filter((card) => card.archived).length,
				groups: many(backup.limitGroups.length, "data.count.groups.one", "data.count.groups.many"),
				places: many(backup.locations.length, "data.count.places.one", "data.count.places.many"),
				owners: many(backup.owners.length, "data.count.owners.one", "data.count.owners.many"),
			}),
		}),
		purchases: () => ({
			key: "purchases",
			title: t("data.row.purchases"),
			count: backup.purchases.length,
			sub: span(backup.purchases.map((purchase) => purchase.date)),
		}),
		payments: () => {
			const planned = backup.payments.filter((payment) => payment.status === "planned").length
			const dates = span(backup.payments.map((payment) => payment.date))
			return {
				key: "payments",
				title: t("data.row.payments"),
				count: backup.payments.length,
				sub: planned > 0 ? t("data.row.planned", { span: dates, count: planned }) : dates,
			}
		},
		lists: () => ({
			key: "lists",
			title: t("data.row.lists"),
			count: backup.lists.length,
			sub: span(backup.lists.map((list) => list.date)),
		}),
	}
	return DATA_KINDS.filter((kind) => kinds.includes(kind)).map((kind) => rows[kind]())
}

/** The first day Delete keeps: an age counts back, custom takes its day, all reaches today. */
export function deleteCutoff(older: OlderThan, before: PlainDate, today: PlainDate): PlainDate {
	if (older === "custom") return before || addDays(today, 1)
	if (older === "all") return addDays(today, 1)
	return purgeCutoff(older, today)
}

type Listed = Pick<KindRow, "items" | "more">

/** Records as the rows a kind opens on, at most the preview's limit, each going. */
function listed<K extends "card" | "purchase" | "payment" | "list">(
	kind: K,
	records: readonly RecordOf[K][],
	cards: PurgeData["cards"],
): Listed {
	const shown = records.slice(0, PREVIEW_ITEM_LIMIT)
	const badge = t("backup.action.delete")
	return {
		items: shown.map((record, index) => ({
			key: `${index}:${(record as { id: string }).id}`,
			label: recordLabel(kind, record, cards),
			act: "delete",
			badge,
		})),
		more: records.length - shown.length,
	}
}

/**
 * Delete's table (DD-253): a row per ticked kind, what goes and why, each opening on its
 * records. `before` is the cutoff shown, or `null` when it reaches every date. A payment the
 * plan cuts down rather than deletes is listed with its new amount.
 */
export function deleteRows(
	plan: PurgePlan,
	data: PurgeData,
	kinds: ReadonlySet<PurgeKind>,
	way: DeleteWay,
	before: PlainDate | null,
): KindRow[] {
	const when =
		before === null ? t("delete.when.any") : t("delete.when.before", { date: displayDate(before, getLocale()) })
	const rows: KindRow[] = []
	if (kinds.has("purchases") || (way === "paid" && kinds.has("payments"))) {
		const ids = new Set(plan.purchaseIds)
		const going = data.purchases.filter((purchase) => ids.has(purchase.id))
		const sub = way === "paid" ? t("delete.row.paidPurchases", { when }) : t("delete.row.allPurchases", { when })
		rows.push({
			key: "purchases",
			title: t("data.row.purchases"),
			count: going.length,
			sub,
			...listed("purchase", going, data.cards),
		})
	}
	if (kinds.has("payments") || (way === "paid" && kinds.has("purchases"))) {
		const refs = new Set(plan.paymentIds.map((ref) => `${ref.cardId}|${ref.id}`))
		const going = data.payments.filter((payment) => refs.has(`${payment.cardId}|${payment.id}`))
		const sub = way === "paid" ? t("delete.row.paidPayments", { when }) : t("delete.row.allPayments", { when })
		const row: KindRow = {
			key: "payments",
			title: t("data.row.payments"),
			count: going.length,
			sub,
			...listed("payment", going, data.cards),
		}
		// A payment that paid more than what goes stays, cut down to the rest.
		const cut = plan.trimmed.map((payment) => {
			const was = data.payments.find((p) => p.cardId === payment.cardId && p.id === payment.id)
			return {
				key: `cut:${payment.cardId}:${payment.id}`,
				label: recordLabel("payment", was ?? payment, data.cards),
				act: "update",
				badge: t("backup.action.update"),
				diffs: [
					t("backup.diff.change", {
						field: t("backup.field.amount"),
						from: formatAmount(was?.amount ?? payment.amount),
						to: formatAmount(payment.amount),
					}),
				],
			}
		})
		if (cut.length > 0) row.items = [...(row.items ?? []), ...cut]
		rows.push(row)
	}
	if (kinds.has("lists")) {
		const ids = new Set(plan.listIds)
		const going = data.lists.filter((list) => ids.has(list.id))
		rows.push({
			key: "lists",
			title: t("data.row.lists"),
			count: going.length,
			sub: t("delete.row.lists", { when }),
			...listed("list", going, data.cards),
		})
	}
	return rows
}

/** Delete's table for everything: every card, purchase, payment and list, each opening on its records. */
export function everythingRows(data: PurgeData): KindRow[] {
	return [
		{
			key: "cards",
			title: t("data.row.cards"),
			count: data.cards.length,
			sub: t("delete.everything.cards"),
			...listed("card", data.cards, data.cards),
		},
		{
			key: "purchases",
			title: t("data.row.purchases"),
			count: data.purchases.length,
			...listed("purchase", data.purchases, data.cards),
		},
		{
			key: "payments",
			title: t("data.row.payments"),
			count: data.payments.length,
			...listed("payment", data.payments, data.cards),
		},
		{ key: "lists", title: t("data.row.lists"), count: data.lists.length, ...listed("list", data.lists, data.cards) },
	]
}
