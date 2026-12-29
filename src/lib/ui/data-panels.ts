import type { DataKind, DataScope } from "#lib/domain/data-scope"
import type { PurgeKind, PurgePlan } from "#lib/domain/purge"
import type { PlainDate } from "#lib/domain/types"
import type { DeleteWay } from "#lib/storage/purge-run"
import type { Backup } from "#lib/storage/transfer-backup"

import { DATA_KINDS, monthsBefore, scopeOf } from "#lib/domain/data-scope"
import { addDays, compareDates, displayDate } from "#lib/domain/date"
import { purgeCutoff } from "#lib/domain/purge"
import { getLocale, t } from "#lib/i18n/index"
import { backupScope } from "#lib/storage/transfer-backup"

/** One kind's row in a data panel's table (`KindRows`). */
export type KindRow = { key: string; title: string; count: number; sub?: string }

/** Export's and Restore's period presets (DD-253); none picked is any date. */
export type PeriodPreset = "" | "3m" | "1y" | "custom"

export const PERIOD_PRESETS = ["3m", "1y", "custom"] as const

/** Delete's ages; none picked is any date. */
export type OlderThan = "" | "6m" | "1y" | "3y" | "custom"

export const OLDER_THAN = ["6m", "1y", "3y", "custom"] as const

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

/** The first day Delete keeps: an age counts back, custom takes its day, any date reaches today. */
export function deleteCutoff(older: OlderThan, before: PlainDate, today: PlainDate): PlainDate {
	if (older === "custom") return before || addDays(today, 1)
	if (older === "") return addDays(today, 1)
	return purgeCutoff(older, today)
}

/**
 * Delete's table (DD-253): a row per ticked kind, what goes and why. `before` is the cutoff
 * shown, or `null` when it reaches every date.
 */
export function deleteRows(
	plan: PurgePlan,
	kinds: ReadonlySet<PurgeKind>,
	way: DeleteWay,
	before: PlainDate | null,
): KindRow[] {
	const when =
		before === null ? t("delete.when.any") : t("delete.when.before", { date: displayDate(before, getLocale()) })
	const rows: KindRow[] = []
	if (kinds.has("purchases") || (way === "paid" && kinds.has("payments"))) {
		const sub = way === "paid" ? t("delete.row.paidPurchases", { when }) : t("delete.row.allPurchases", { when })
		rows.push({ key: "purchases", title: t("data.row.purchases"), count: plan.purchaseIds.length, sub })
	}
	if (kinds.has("payments") || (way === "paid" && kinds.has("purchases"))) {
		const sub = way === "paid" ? t("delete.row.paidPayments", { when }) : t("delete.row.allPayments", { when })
		rows.push({ key: "payments", title: t("data.row.payments"), count: plan.paymentIds.length, sub })
	}
	if (kinds.has("lists")) {
		rows.push({
			key: "lists",
			title: t("data.row.lists"),
			count: plan.listIds.length,
			sub: t("delete.row.lists", { when }),
		})
	}
	return rows
}
