import type { Owner } from "#lib/domain/owner"
import type { AnnualFee, Card, CycleRule, FeeMatch, FeeRule, LimitGroup, LocationRecord } from "#lib/domain/types"
import type { MessageKey } from "#lib/i18n/catalog"

import { isCardId } from "#lib/domain/card"
import { DEFAULT_LOCATION } from "#lib/domain/location"
import { amountOf, formatAmountInput } from "#lib/domain/money"
import { sortLocations } from "#lib/i18n/format"

/** The card form's typed fields, by input name. */
export const TEXT_FIELDS = ["id", "name", "last4", "closeDay", "dueOffsetDays", "dueDay", "comment"] as const
export type TextField = (typeof TEXT_FIELDS)[number]

/** What the card form holds while it is typed in. */
export type CardDraft = {
	text: Record<TextField, string>
	/** The place picked, or the card's own; "" for a new card until one is picked (`keptIn`). */
	location: string
	groupId: string
	kind: CycleRule["kind"]
	supplementary: boolean
	/**
	 * Kept while the card is set back to the account holder, so switching straight back does not
	 * lose the choice; written into the saved card only for a supplementary one.
	 */
	owner: Owner | ""
	/** The annual fee section (DD-235). */
	fee: FeeDraft
}

/** The form's fields filled from `card`, or blank for a new one. */
export function draftOf(card: Card | null): CardDraft {
	const rule = card?.cycle
	return {
		text: {
			id: card?.id ?? "",
			name: card?.name ?? "",
			last4: card?.last4 ?? "",
			closeDay: rule ? String(rule.closeDay) : "",
			dueOffsetDays: rule?.kind === "offset" ? String(rule.dueOffsetDays) : "",
			dueDay: rule?.kind === "fixed" ? String(rule.dueDay) : "",
			comment: card?.comment ?? "",
		},
		location: card?.location ?? "",
		groupId: card?.limitGroupId ?? "",
		kind: rule?.kind ?? "offset",
		supplementary: card?.supplementary ?? false,
		owner: card?.owner ?? "",
		fee: feeDraftOf(card?.annualFee),
	}
}

/**
 * Where the card is kept: the place picked or stored, else for a new card Bangkok while it is
 * stored (or nothing is loaded yet), else the first location A to Z.
 */
export function keptIn(picked: string, locations: LocationRecord[]): string {
	if (picked) return picked
	if (locations.length === 0 || locations.some((record) => record.id === DEFAULT_LOCATION)) return DEFAULT_LOCATION
	return sortLocations(locations)[0]?.id ?? DEFAULT_LOCATION
}

const numberOf = (text: string): number => {
	const trimmed = text.trim()
	return trimmed === "" ? Number.NaN : Number(trimmed)
}

const inRange = (value: number, low: number, high: number) => Number.isInteger(value) && value >= low && value <= high

/** One waiver rule as typed: its goal, target, and optional shop and minimum (DD-235). */
export type RuleDraft = {
	goal: FeeRule["goal"]
	target: string
	shop: string
	minEach: string
}

/** The annual fee as typed: whether the card has one, its amount (baht), bill month and rules. */
export type FeeDraft = {
	on: boolean
	amount: string
	/** "1" to "12", or "" until picked. */
	month: string
	rules: RuleDraft[]
	match: FeeMatch
}

/** A new rule: count times, at any shop, of any amount. */
export const blankRule = (): RuleDraft => ({ goal: "times", target: "", shop: "", minEach: "" })

/** The fee section filled from `fee`, or off and blank for none. */
export function feeDraftOf(fee: AnnualFee | undefined): FeeDraft {
	return {
		on: fee !== undefined,
		amount: fee ? formatAmountInput(fee.amount) : "",
		month: fee ? String(fee.month) : "",
		rules: (fee?.waive?.rules ?? []).map((rule) => ({
			goal: rule.goal,
			target: rule.goal === "times" ? String(rule.target) : formatAmountInput(rule.target),
			shop: rule.shop ?? "",
			minEach: rule.minEach !== undefined ? formatAmountInput(rule.minEach) : "",
		})),
		match: fee?.waive?.match ?? "all",
	}
}

/** One rule as stored, or the key of the first thing wrong with it. */
function readRule(draft: RuleDraft): { ok: true; rule: FeeRule } | { ok: false; key: MessageKey } {
	let target: number | null
	if (draft.goal === "times") {
		const times = numberOf(draft.target)
		target = Number.isInteger(times) && times >= 1 ? times : null
		if (target === null) return { ok: false, key: "form.error.feeTimes" }
	} else {
		target = amountOf(draft.target)
		if (target === null) return { ok: false, key: "form.error.feeSpend" }
	}
	const shop = draft.shop.trim()
	let minEach: number | null = null
	if (draft.minEach.trim() !== "") {
		minEach = amountOf(draft.minEach)
		if (minEach === null) return { ok: false, key: "form.error.feeMinEach" }
	}
	return {
		ok: true,
		rule: { goal: draft.goal, target, ...(shop ? { shop } : {}), ...(minEach !== null ? { minEach } : {}) },
	}
}

/** The fee the section describes (`undefined` when off), or the key of the first thing wrong. */
export function readFeeDraft(
	draft: FeeDraft,
): { ok: true; fee: AnnualFee | undefined } | { ok: false; key: MessageKey } {
	if (!draft.on) return { ok: true, fee: undefined }
	const amount = amountOf(draft.amount)
	if (amount === null) return { ok: false, key: "form.error.feeAmount" }
	const month = numberOf(draft.month)
	if (!inRange(month, 1, 12)) return { ok: false, key: "form.error.feeMonth" }
	const rules: FeeRule[] = []
	for (const typed of draft.rules) {
		const read = readRule(typed)
		if (!read.ok) return read
		rules.push(read.rule)
	}
	return { ok: true, fee: { amount, month, ...(rules.length > 0 ? { waive: { rules, match: draft.match } } : {}) } }
}

/** The card the form describes, or the catalog key of the first thing wrong with it. */
export type CardRead = { ok: true; card: Card } | { ok: false; key: MessageKey }

/**
 * Reads the draft into a card: the id (kept from `card` when editing, else in the card id form,
 * `isCardId`), name, four-digit last 4,
 * close day 1-31, then due 1-60 days after close or on day 1-31, a stored limit group, and a
 * holder for a supplementary card -- which a primary card leaves off, since whoever holds its
 * group holds it.
 */
export function readCardDraft(
	draft: CardDraft,
	card: Card | null,
	groups: LimitGroup[],
	locations: LocationRecord[],
): CardRead {
	const { text } = draft
	const id = card ? card.id : text.id.trim()
	const name = text.name.trim()
	const last4 = text.last4.trim()
	const closeDay = numberOf(text.closeDay)

	if (!id) return { ok: false, key: "form.error.id" }
	if (!card && !isCardId(id)) return { ok: false, key: "form.error.idFormat" }
	if (!name) return { ok: false, key: "form.error.name" }
	if (!/^\d{4}$/.test(last4)) return { ok: false, key: "form.error.last4" }
	if (!inRange(closeDay, 1, 31)) return { ok: false, key: "form.error.closeDay" }

	let cycle: CycleRule
	if (draft.kind === "offset") {
		const dueOffsetDays = numberOf(text.dueOffsetDays)
		if (!inRange(dueOffsetDays, 1, 60)) return { ok: false, key: "form.error.dueOffsetDays" }
		cycle = { kind: "offset", closeDay, dueOffsetDays }
	} else {
		const dueDay = numberOf(text.dueDay)
		if (!inRange(dueDay, 1, 31)) return { ok: false, key: "form.error.dueDay" }
		cycle = { kind: "fixed", closeDay, dueDay }
	}

	if (!groups.some((group) => group.id === draft.groupId)) return { ok: false, key: "form.error.limitGroup" }
	const owner = draft.supplementary ? draft.owner || null : null
	if (draft.supplementary && !owner) return { ok: false, key: "form.error.owner" }
	const fee = readFeeDraft(draft.fee)
	if (!fee.ok) return fee

	return {
		ok: true,
		card: {
			id,
			name,
			last4,
			location: keptIn(draft.location, locations),
			supplementary: draft.supplementary,
			...(owner ? { owner } : {}),
			cycle,
			comment: text.comment.trim(),
			archived: card?.archived ?? false,
			limitGroupId: draft.groupId,
			...(fee.fee ? { annualFee: fee.fee } : {}),
		},
	}
}
