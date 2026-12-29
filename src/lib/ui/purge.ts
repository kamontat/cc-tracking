import type { PurgeAge } from "#lib/domain/purge"

import { t } from "#lib/i18n/index"

/** What the purge sheet hands back: how many of each kind went, and the age they were older than. */
export type PurgedDetail = { age: PurgeAge; purchases: number; payments: number; lists: number }

/** The ages *Clean old data* offers, youngest first; a year is the default. */
export const PURGE_AGES: readonly PurgeAge[] = ["6m", "1y", "3y", "all"]

const KINDS = ["purchases", "payments", "lists"] as const

/** "2 purchases", "1 payment", "12 purchase lists": one kind's count in the reader's language. */
export function kindCount(kind: (typeof KINDS)[number], count: number): string {
	return count === 1 ? t(`purge.count.${kind}.one`) : t(`purge.count.${kind}.many`, { count })
}

/**
 * The Reset panel's line after a clean: each kind that went, joined in the reader's language
 * ("2 purchases, 1 payment and 3 purchase lists"), and the age.
 */
export function purgedMessage(detail: PurgedDetail): string {
	const parts = KINDS.filter((kind) => detail[kind] > 0).map((kind) => kindCount(kind, detail[kind]))
	const last = parts.pop() ?? ""
	const things = parts.length === 0 ? last : `${parts.join(t("purge.join.comma"))}${t("purge.join.and")}${last}`
	return t("purge.done", { things, age: t(`purge.span.${detail.age}`) })
}
