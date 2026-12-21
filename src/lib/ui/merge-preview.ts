import type { RecordOf } from "#lib/domain/record-key"
import type { Card, CycleRule, LimitGroup, ListLine, LocationRecord, OwnerRecord, RecordKind } from "#lib/domain/types"
import type { MessageKey } from "#lib/i18n/catalog"
import type { MergeChange, MergeOutcome, MergePlan } from "#lib/storage/merge-plan"

import { displayDate, monthName, periodLabel } from "#lib/domain/date"
import { formatAmount } from "#lib/domain/money"
import { describeCycleText, locationName } from "#lib/i18n/format"
import { getLocale, t } from "#lib/i18n/index"
import { cardName } from "#lib/ui/card-label"

/** How many records a group lists before it counts the rest. */
export const PREVIEW_ITEM_LIMIT = 50

/** One record in the preview: what it is, and for one on both sides what differs. */
export type PreviewItem = { key: string; label: string; diffs: string[] }

/** A kind's records that share an outcome, under a heading saying what Merge does with them. */
export type PreviewGroup = { outcome: MergeOutcome; heading: string; items: PreviewItem[]; more: number }

/** One row of the preview: a kind, its counts, and its records by outcome. */
export type PreviewKind = { kind: RecordKind; title: string; summary: string; groups: PreviewGroup[] }

export type MergePreview = {
	kinds: PreviewKind[]
	/** Every kind's counts together, unchanged aside ("3 added · 1 deleted"). */
	total: string
	/** Merge would write nothing. */
	nothing: boolean
	/** How many records Replace would lose: those only here, and those newer here. */
	replaceLoses: number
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

/** The outcomes in the order a kind lists them; unchanged records are counted, not listed. */
const OUTCOMES: readonly MergeOutcome[] = [
	"added",
	"updated",
	"deleted",
	"keptNewer",
	"inUse",
	"keptDeleted",
	"onlyHere",
	"unchanged",
]

/** The outcomes that write to this browser. */
const WRITES: ReadonlySet<MergeOutcome> = new Set(["added", "updated", "deleted"])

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

/** For a record on both sides, each differing field: what it becomes, or both sides when kept. */
function diffsOf(change: MergeChange, names: Names): string[] {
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
		return change.outcome === "keptNewer"
			? t("backup.diff.kept", { field, here: ours, file: theirs })
			: t("backup.diff.change", { field, from: ours, to: theirs })
	})
}

const countText = (outcome: MergeOutcome, count: number): string =>
	t(`backup.outcome.${outcome}` as MessageKey, { count })

/** How many of each outcome, in order, as "1 added · 2 updated". */
const countsLine = (changes: MergeChange[], outcomes: readonly MergeOutcome[]): string =>
	outcomes
		.flatMap((outcome) => {
			const count = changes.filter((change) => change.outcome === outcome).length
			return count > 0 ? [countText(outcome, count)] : []
		})
		.join(" · ")

/**
 * The restore question's preview of a Merge (FR-30, DD-241): for each kind with records on
 * either side, its counts and its records grouped by what Merge does with them, each named,
 * and each field that differs as it changes. In the reader's language; call it again after a
 * language switch.
 */
export function mergePreview(plan: MergePlan): MergePreview {
	const names = namesOf(plan.changes)
	const kinds = SHOWN.flatMap((kind): PreviewKind[] => {
		const changes = plan.changes.filter((change) => change.kind === kind)
		if (changes.length === 0) return []
		const groups = OUTCOMES.filter((outcome) => outcome !== "unchanged").flatMap((outcome): PreviewGroup[] => {
			const matching = changes.filter((change) => change.outcome === outcome)
			if (matching.length === 0) return []
			const items = matching.slice(0, PREVIEW_ITEM_LIMIT).map((change) => ({
				key: change.key,
				label: labelOf(kind, (change.here ?? change.file) as RecordOf[RecordKind], names),
				diffs: diffsOf(change, names),
			}))
			const heading = t(`backup.outcomeHead.${outcome}` as MessageKey)
			return [{ outcome, heading, items, more: matching.length - items.length }]
		})
		return [{ kind, title: t(`backup.kind.${kind}` as MessageKey), summary: countsLine(changes, OUTCOMES), groups }]
	})
	return {
		kinds,
		total: countsLine(
			plan.changes,
			OUTCOMES.filter((outcome) => outcome !== "unchanged"),
		),
		nothing: !plan.changes.some((change) => WRITES.has(change.outcome)),
		replaceLoses: plan.changes.filter(
			(change) => change.outcome === "onlyHere" || change.outcome === "keptNewer" || change.outcome === "inUse",
		).length,
	}
}
