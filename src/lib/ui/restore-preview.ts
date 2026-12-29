import type { RecordOf } from "#lib/domain/record-key"
import type { Card, CycleRule, LimitGroup, ListLine, LocationRecord, OwnerRecord, RecordKind } from "#lib/domain/types"
import type { MessageKey } from "#lib/i18n/catalog"
import type { MergeChange, MergePlan } from "#lib/storage/merge-plan"

import { displayDate, monthName, periodLabel } from "#lib/domain/date"
import { formatAmount } from "#lib/domain/money"
import { describeCycleText, locationName } from "#lib/i18n/format"
import { getLocale, t } from "#lib/i18n/index"
import { cardName } from "#lib/ui/card-label"

/** How many records a kind lists in a tab before it counts the rest. */
export const PREVIEW_ITEM_LIMIT = 50

/** How the copy goes in (DD-249). */
export type RestoreStrategy = "merge" | "replace"

/**
 * What restoring does to one record, the same words for Merge and Replace (DD-250): the copy's
 * record is added, it updates the one here, a card here is archived rather than deleted because
 * records here still use it (DD-253), the one here is deleted, the one here is kept as it is,
 * or both sides are the same.
 */
export type RestoreAction = "add" | "update" | "archive" | "delete" | "keep" | "same"

/** The actions in the order the tabs and a kind's records show them. */
export const RESTORE_ACTIONS: readonly RestoreAction[] = ["add", "update", "archive", "delete", "keep", "same"]

/** One record: what it is, what happens to it and why, and for one on both sides what differs. */
export type PreviewItem = {
	key: string
	action: RestoreAction
	label: string
	/** Why, where the action alone does not say it ("Only here"). */
	reason?: string
	/** What the reader loses by it: a newer change here that Replace writes over. */
	warning?: string
	diffs: string[]
}

/** A kind's records, in action order. */
export type PreviewKind = { kind: RecordKind; title: string; items: PreviewItem[] }

export type RestorePreview = {
	strategy: RestoreStrategy
	kinds: PreviewKind[]
	counts: Record<RestoreAction, number>
	/** Nothing is added, updated or deleted. */
	nothing: boolean
	/** Records here that go. */
	deletes: number
	/** Records here changed more recently than the copy's, which Replace writes over. */
	overwrites: number
}

/** One kind in a tab: its records with that action (all but the same ones in All), at most the limit. */
export type PreviewTabKind = {
	kind: RecordKind
	title: string
	count: number
	items: PreviewItem[]
	more: number
}

/** The kinds in the order the preview shows them: what the reader works with most first. */
const SHOWN: readonly RecordKind[] = [
	"card",
	"purchase",
	"payment",
	"list",
	"statementDates",
	"limitGroup",
	"location",
	"owner",
]

type Names = {
	cards: Map<string, Card>
	groups: Map<string, LimitGroup>
	locations: Map<string, LocationRecord>
	owners: Map<string, OwnerRecord>
}

/** Every card, group, location and owner either side holds, the file's copy first. */
function namesOf(changes: MergeChange[]): Names {
	const names: Names = { cards: new Map(), groups: new Map(), locations: new Map(), owners: new Map() }
	const add = <T extends { id: string }>(map: Map<string, T>, record: unknown) => {
		if (record && !map.has((record as T).id)) map.set((record as T).id, record as T)
	}
	for (const change of changes) {
		for (const record of [change.file, change.here]) {
			if (change.kind === "card") add(names.cards, record)
			if (change.kind === "limitGroup") add(names.groups, record)
			if (change.kind === "location") add(names.locations, record)
			if (change.kind === "owner") add(names.owners, record)
		}
	}
	return names
}

const date = (value: string): string => displayDate(value, getLocale())

/** The Bangkok day of an ISO instant, as a date reads. */
const instantDate = (value: string): string =>
	date(new Date(Date.parse(value) + 7 * 3_600_000).toISOString().slice(0, 10))

const yesNo = (value: unknown): string => t(value ? "backup.value.yes" : "backup.value.no")

const STATUS: Record<string, MessageKey> = {
	draft: "tx.lists.status.draft",
	sent: "tx.lists.status.sent",
	saved: "tx.lists.status.saved",
	planned: "backup.value.planned",
	paid: "backup.value.paid",
}

const FIELDS: Record<string, MessageKey> = {
	name: "backup.field.name",
	last4: "backup.field.last4",
	location: "backup.field.location",
	supplementary: "backup.field.supplementary",
	owner: "backup.field.owner",
	cycle: "backup.field.cycle",
	comment: "backup.field.comment",
	archived: "backup.field.archived",
	limitGroupId: "backup.field.limitGroupId",
	limit: "backup.field.limit",
	color: "backup.field.color",
	cardId: "backup.field.cardId",
	date: "backup.field.date",
	amount: "backup.field.amount",
	note: "backup.field.note",
	addedAt: "backup.field.addedAt",
	listId: "backup.field.listId",
	status: "backup.field.status",
	period: "backup.field.period",
	closeDate: "backup.field.closeDate",
	dueDate: "backup.field.dueDate",
	lines: "backup.field.lines",
	sentAt: "backup.field.sentAt",
	savedAt: "backup.field.savedAt",
	movedTo: "backup.field.movedTo",
	takesPurchases: "backup.field.takesPurchases",
	annualFee: "form.section.fee",
	shopId: "merchant.label",
	shops: "form.fee.shops",
}

/** A field's value as the reader reads it: money as baht, dates as dates, ids as names. */
function valueText(field: string, value: unknown, names: Names): string {
	if (value === undefined || value === null || value === "") return t("common.none")
	switch (field) {
		case "amount":
		case "limit":
			return formatAmount(value as number)
		case "date":
		case "closeDate":
		case "dueDate":
			return date(value as string)
		case "addedAt":
		case "sentAt":
		case "savedAt":
			return instantDate(value as string)
		case "period":
			return periodLabel(value as string, getLocale())
		case "archived":
		case "supplementary":
		case "takesPurchases":
			return yesNo(value)
		case "status":
			return STATUS[value as string] ? t(STATUS[value as string] as MessageKey) : String(value)
		case "cycle":
			return describeCycleText(value as CycleRule)
		case "cardId":
			return cardName(value as string, names.cards.get(value as string))
		case "location": {
			const record = names.locations.get(value as string)
			return record ? locationName(record) : String(value)
		}
		case "limitGroupId":
			return names.groups.get(value as string)?.name ?? String(value)
		case "owner":
			return names.owners.get(value as string)?.name ?? String(value)
		case "shops":
			return (value as { name: string }[]).map((shop) => shop.name).join(", ")
		case "annualFee": {
			// The waive rules are summed up by the card panel; here the fee and its month say enough.
			const fee = value as { amount: number; month: number; waive?: { rules: unknown[] } }
			const month = monthName(`2000-${String(fee.month).padStart(2, "0")}-01`, getLocale())
			const rules = fee.waive
				? [
						fee.waive.rules.length === 1
							? t("backup.value.feeRules.one")
							: t("backup.value.feeRules.many", { count: fee.waive.rules.length }),
					]
				: []
			return [formatAmount(fee.amount), month, ...rules].join(" · ")
		}
		case "lines": {
			const lines = value as ListLine[]
			const total = lines.reduce((sum, line) => sum + line.amount, 0)
			return t("backup.value.lines", { count: lines.length, total: formatAmount(total) })
		}
		default:
			return typeof value === "object" ? JSON.stringify(value) : String(value)
	}
}

/** What a record is, in a line: a card by name and last 4, a purchase by date, amount and card. */
function labelOf(kind: RecordKind, record: RecordOf[RecordKind], names: Names): string {
	switch (kind) {
		case "card": {
			const card = record as Card
			return `${card.name} ·${card.last4}`
		}
		case "purchase": {
			const p = record as RecordOf["purchase"]
			return [date(p.date), formatAmount(p.amount), valueText("cardId", p.cardId, names)].join(" · ")
		}
		case "payment": {
			const p = record as RecordOf["payment"]
			const parts = [date(p.date), formatAmount(p.amount), valueText("status", p.status, names)]
			return [...parts, valueText("cardId", p.cardId, names)].join(" · ")
		}
		case "statementDates": {
			const d = record as RecordOf["statementDates"]
			return `${valueText("cardId", d.cardId, names)} · ${periodLabel(d.period, getLocale())}`
		}
		case "list": {
			const list = record as RecordOf["list"]
			return [date(list.date), valueText("status", list.status, names), valueText("lines", list.lines, names)].join(
				" · ",
			)
		}
		case "location":
			return locationName(record as LocationRecord)
		default:
			return (record as { name: string }).name
	}
}

/**
 * What a record is, in a line, as the preview names it (a purchase by date, amount and card):
 * for a list of records outside a restore, the Delete panel's (DD-253).
 */
export function recordLabel(kind: RecordKind, record: RecordOf[RecordKind], cards: readonly Card[]): string {
	const names: Names = {
		cards: new Map(cards.map((card) => [card.id, card])),
		groups: new Map(),
		locations: new Map(),
		owners: new Map(),
	}
	return labelOf(kind, record, names)
}

/** For a record on both sides, each differing field: what it becomes, or both sides when kept. */
function diffsOf(change: MergeChange, names: Names, kept: boolean): string[] {
	if (!change.here || !change.file) return []
	const here = change.here as Record<string, unknown>
	const file = change.file as Record<string, unknown>
	return change.fields.map((name) => {
		const field = FIELDS[name] ? t(FIELDS[name] as MessageKey) : name
		// A shop is named on its card's list, the file's copy first (DD-238).
		const shopOf = (value: unknown) => {
			const card = names.cards.get(String(here["cardId"] ?? file["cardId"]))
			return card?.shops?.find((shop) => shop.id === value)?.name ?? (value === undefined ? value : String(value))
		}
		const shown = (value: unknown) => (name === "shopId" ? shopOf(value) : value)
		const ours = valueText(name, shown(here[name]), names)
		const theirs = valueText(name, shown(file[name]), names)
		return kept
			? t("backup.diff.kept", { field, here: ours, file: theirs })
			: t("backup.diff.change", { field, from: ours, to: theirs })
	})
}

/** The record here carries a later stamp than the copy's (or the copy's has none). */
function newerHere(change: MergeChange): boolean {
	const here = change.here?.updatedAt
	if (here === undefined) return false
	const file = change.file?.updatedAt
	return file === undefined || Date.parse(here) > Date.parse(file)
}

type Sorted = { action: RestoreAction; reason?: MessageKey; warning?: MessageKey; kept?: boolean }

/** What Merge does with a record, in the five words, and why (DD-239, DD-240). */
function mergeAction(change: MergeChange): Sorted {
	switch (change.outcome) {
		case "added":
			return { action: "add" }
		case "updated":
			return { action: "update" }
		case "deleted":
			return { action: "delete", reason: "backup.reason.deletedInCopy" }
		case "keptNewer":
			return {
				action: "keep",
				reason: newerHere(change) ? "backup.reason.newerHere" : "backup.reason.keptLocal",
				kept: true,
			}
		case "inUse":
			return { action: "keep", reason: "backup.reason.inUse" }
		case "archived":
			return { action: "archive", reason: "backup.reason.archivedDeleted" }
		case "keptDeleted":
			return { action: "keep", reason: "backup.reason.deletedHere" }
		case "onlyHere":
			return { action: "keep", reason: "backup.reason.onlyHere" }
		default:
			return { action: "same" }
	}
}

/** What Replace does with a record: the copy's side always wins. */
function replaceAction(change: MergeChange): Sorted {
	if (change.outcome === "archived") return { action: "archive", reason: "backup.reason.archivedMissing" }
	if (change.outcome === "inUse") return { action: "keep", reason: "backup.reason.inUse" }
	if (change.here && change.file) {
		if (change.fields.length === 0) return { action: "same" }
		return newerHere(change) ? { action: "update", warning: "backup.warn.overwritesNewer" } : { action: "update" }
	}
	if (change.file) {
		return change.outcome === "keptDeleted" ? { action: "add", reason: "backup.reason.comesBack" } : { action: "add" }
	}
	return {
		action: "delete",
		reason: change.outcome === "onlyHere" || change.onlyHere ? "backup.reason.onlyHere" : "backup.reason.deletedInCopy",
	}
}

const emptyCounts = (): Record<RestoreAction, number> => ({
	add: 0,
	update: 0,
	archive: 0,
	delete: 0,
	keep: 0,
	same: 0,
})

/**
 * What restoring the copy does with every record (FR-30, DD-241, DD-250): for Merge or Replace,
 * each record sorted into add, update, delete, keep or same, named, with why and each field that
 * differs. Both read from the one plan Merge writes (`planMerge`). In the reader's language;
 * call it again after a language switch.
 */
export function restorePreview(plan: MergePlan, strategy: RestoreStrategy): RestorePreview {
	const names = namesOf(plan.changes)
	const counts = emptyCounts()
	let overwrites = 0
	const kinds = SHOWN.flatMap((kind): PreviewKind[] => {
		const changes = plan.changes.filter((change) => change.kind === kind)
		if (changes.length === 0) return []
		const items = changes.map((change): PreviewItem => {
			const sorted = strategy === "merge" ? mergeAction(change) : replaceAction(change)
			counts[sorted.action] += 1
			if (sorted.warning) overwrites += 1
			const item: PreviewItem = {
				key: change.key,
				action: sorted.action,
				label: labelOf(kind, (change.here ?? change.file) as RecordOf[RecordKind], names),
				diffs: sorted.action === "update" || sorted.kept ? diffsOf(change, names, sorted.kept === true) : [],
			}
			if (sorted.reason) item.reason = t(sorted.reason)
			if (sorted.warning) item.warning = t(sorted.warning)
			return item
		})
		const order = (item: PreviewItem) => RESTORE_ACTIONS.indexOf(item.action)
		items.sort((a, b) => order(a) - order(b))
		return [{ kind, title: t(`backup.kind.${kind}` as MessageKey), items }]
	})
	return {
		strategy,
		kinds,
		counts,
		nothing: counts.add + counts.update + counts.archive + counts.delete === 0,
		deletes: counts.delete,
		overwrites,
	}
}

/** "All" is every record but the same ones. */
export type PreviewTab = RestoreAction | "all"

/** How many records a tab holds. */
export const tabCount = (preview: RestorePreview, tab: PreviewTab): number =>
	tab === "all"
		? preview.counts.add + preview.counts.update + preview.counts.archive + preview.counts.delete + preview.counts.keep
		: preview.counts[tab]

/** The kinds a tab shows, each with its records in it (at most the limit) and how many. */
export function previewTab(preview: RestorePreview, tab: PreviewTab): PreviewTabKind[] {
	return preview.kinds.flatMap((kind): PreviewTabKind[] => {
		const matching = kind.items.filter((item) => (tab === "all" ? item.action !== "same" : item.action === tab))
		if (matching.length === 0) return []
		const items = matching.slice(0, PREVIEW_ITEM_LIMIT)
		return [
			{
				kind: kind.kind,
				title: kind.title,
				count: matching.length,
				items,
				more: matching.length - items.length,
			},
		]
	})
}
