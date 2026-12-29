import type { RecordOf } from "#lib/domain/record-key"
import type { PlainDate, RecordKind } from "#lib/domain/types"

import { clampDay, compareDates, parseDate } from "#lib/domain/date"

/**
 * The kinds Export, Restore and Delete pick from (DD-253): a card with what it names (its limit
 * group, location and owner), purchases (with the statements' frozen dates), payments and
 * purchase lists.
 */
export type DataKind = "cards" | "purchases" | "payments" | "lists"

export const DATA_KINDS: readonly DataKind[] = ["cards", "purchases", "payments", "lists"]

/** What a filter keeps: some kinds, and for a dated record only the days from `from` to `to`. */
export type DataScope = {
	kinds: readonly DataKind[]
	/** The first day kept, when there is one. */
	from?: PlainDate
	/** The last day kept, when there is one. */
	to?: PlainDate
}

/** Every kind at any date. */
export const EVERYTHING: DataScope = Object.freeze({ kinds: DATA_KINDS })

/** A scope over `kinds` (kept in `DATA_KINDS` order) and a period, with the ends that are set. */
export function scopeOf(
	kinds: readonly DataKind[],
	period: { from?: PlainDate | undefined; to?: PlainDate | undefined } = {},
): DataScope {
	const scope: DataScope = { kinds: DATA_KINDS.filter((kind) => kinds.includes(kind)) }
	if (period.from) scope.from = period.from
	if (period.to) scope.to = period.to
	return scope
}

const KIND_OF: Record<RecordKind, DataKind> = {
	owner: "cards",
	location: "cards",
	limitGroup: "cards",
	card: "cards",
	purchase: "purchases",
	statementDates: "purchases",
	payment: "payments",
	list: "lists",
}

/** The kind a stored record is picked under. */
export const dataKindOf = (kind: RecordKind): DataKind => KIND_OF[kind]

/** The day a record is filtered by: its own date, a statement's close; none for a card and what it names. */
export function recordDate<K extends RecordKind>(kind: K, record: RecordOf[K]): PlainDate | undefined {
	switch (kind) {
		case "purchase":
		case "payment":
		case "list":
			return (record as { date: PlainDate }).date
		case "statementDates":
			return (record as RecordOf["statementDates"]).closeDate
		default:
			return undefined
	}
}

/** Whether `scope` keeps the record: its kind is picked and, when dated, it falls in the period. */
export function inScope<K extends RecordKind>(kind: K, record: RecordOf[K], scope: DataScope): boolean {
	if (!scope.kinds.includes(dataKindOf(kind))) return false
	const date = recordDate(kind, record)
	if (date === undefined) return true
	if (scope.from && compareDates(date, scope.from) < 0) return false
	if (scope.to && compareDates(date, scope.to) > 0) return false
	return true
}

/** Every kind, at any date. */
export const isEverything = (scope: DataScope): boolean =>
	DATA_KINDS.every((kind) => scope.kinds.includes(kind)) && !scope.from && !scope.to

/** `kinds` with cards added when any record kind is in it, since a record needs its card. */
export const withCards = (kinds: readonly DataKind[]): DataKind[] =>
	kinds.some((kind) => kind !== "cards") ? DATA_KINDS.filter((kind) => kind === "cards" || kinds.includes(kind)) : []

/** The same day `months` months before `date`, clamped to the last day of a shorter month. */
export function monthsBefore(date: PlainDate, months: number): PlainDate {
	const { year, month, day } = parseDate(date)
	const total = year * 12 + (month - 1) - months
	return clampDay(Math.floor(total / 12), (total % 12) + 1, day)
}
