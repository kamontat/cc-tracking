import type { PlainDate } from "#lib/domain/types"

import { displayDate } from "#lib/domain/date"
import { getLocale, t } from "#lib/i18n/index"

/**
 * What the Delete panel hands back: how many of each kind went, and the day they were from
 * before, or `null` when it reached every date.
 */
export type PurgedDetail = { before: PlainDate | null; purchases: number; payments: number; lists: number }

const KINDS = ["purchases", "payments", "lists"] as const

/** "2 purchases", "1 payment", "12 purchase lists": one kind's count in the reader's language. */
export function kindCount(kind: (typeof KINDS)[number], count: number): string {
	return count === 1 ? t(`purge.count.${kind}.one`) : t(`purge.count.${kind}.many`, { count })
}

/** "2 purchases, 1 payment and 3 purchase lists": each kind with any, joined in the reader's language. */
export function kindsText(counts: Record<(typeof KINDS)[number], number>): string {
	const parts = KINDS.filter((kind) => counts[kind] > 0).map((kind) => kindCount(kind, counts[kind]))
	const last = parts.pop() ?? ""
	return parts.length === 0 ? last : `${parts.join(t("purge.join.comma"))}${t("purge.join.and")}${last}`
}

/** The Data section's line after a delete: each kind that went, and the day they were before. */
export function purgedMessage(detail: PurgedDetail): string {
	const things = kindsText(detail)
	return detail.before === null
		? t("purge.doneAny", { things })
		: t("purge.done", { things, date: displayDate(detail.before, getLocale()) })
}
