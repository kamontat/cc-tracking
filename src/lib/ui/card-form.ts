import type { Owner } from "#lib/domain/owner"
import type { AnnualFee, Card, CycleRule, FeeMatch, FeeRule, LimitGroup, LocationRecord, Shop } from "#lib/domain/types"
import type { MessageKey } from "#lib/i18n/catalog"

import { sameShopName } from "#lib/domain/annual-fee"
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
	/** The annual fee section (DD-237). */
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
		fee: feeDraftOf(card?.annualFee, card?.shops),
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

/** A field the form can name as wrong, by its input name, top to bottom as the form shows them. */
export const ERROR_FIELDS = [
	"name",
	"id",
	"last4",
	"limitGroupId",
	"owner",
	"closeDay",
	"dueOffsetDays",
	"dueDay",
	"feeAmount",
	"feeMonth",
] as const

/** The card's own fields, before the annual fee's. */
const CARD_FIELDS = ERROR_FIELDS.slice(0, ERROR_FIELDS.indexOf("feeAmount"))

/** A waiver rule's field that can be wrong, by input name and the rule's place (DD-237). */
export type RuleErrorField = `ruleTarget.${number}` | `ruleMinEach.${number}`

/** A shop's name that can be wrong, by the shop's place on the list (DD-238). */
export type ShopErrorField = `shopName.${number}`

export type ErrorField = (typeof ERROR_FIELDS)[number] | ShopErrorField | RuleErrorField

/** What is wrong with each field, as a catalog key; a field that is fine is left out. */
export type CardErrors = Partial<Record<ErrorField, MessageKey>>

/**
 * What is wrong with one field of the draft, or null: the check the form runs on that field
 * while it is typed in, and `readCardDraft` runs on every field at once. An edited card's id is
 * kept, and a due field the chosen kind does not use is ignored, so neither is ever wrong.
 */
export function cardFieldError(
	field: ErrorField,
	draft: CardDraft,
	card: Card | null,
	groups: LimitGroup[],
): MessageKey | null {
	const { text } = draft
	switch (field) {
		case "name":
			return text.name.trim() ? null : "form.error.name"
		case "id": {
			if (card) return null
			const id = text.id.trim()
			if (!id) return "form.error.id"
			return isCardId(id) ? null : "form.error.idFormat"
		}
		case "last4":
			return /^\d{4}$/.test(text.last4.trim()) ? null : "form.error.last4"
		case "limitGroupId":
			return groups.some((group) => group.id === draft.groupId) ? null : "form.error.limitGroup"
		case "owner":
			return draft.supplementary && !draft.owner ? "form.error.owner" : null
		case "closeDay":
			return inRange(numberOf(text.closeDay), 1, 31) ? null : "form.error.closeDay"
		case "dueOffsetDays":
			return draft.kind !== "offset" || inRange(numberOf(text.dueOffsetDays), 1, 60) ? null : "form.error.dueOffsetDays"
		case "dueDay":
			return draft.kind !== "fixed" || inRange(numberOf(text.dueDay), 1, 31) ? null : "form.error.dueDay"
		default: {
			// The annual fee's fields: the section's own check, for this one field.
			const fee = readFeeDraft(draft.fee)
			return fee.ok ? null : (fee.errors[field] ?? null)
		}
	}
}

/** The card the form describes, or every field wrong with it, in the form's order. */
export type CardRead = { ok: true; card: Card } | { ok: false; errors: CardErrors }

/** One waiver rule as typed: its goal, target, and optional shop (by id, "" for any) and minimum (DD-237). */
export type RuleDraft = {
	goal: FeeRule["goal"]
	target: string
	shopId: string
	minEach: string
}

/** The annual fee as typed: whether the card has one, its amount (baht), bill month and rules. */
export type FeeDraft = {
	on: boolean
	amount: string
	/** "1" to "12", or "" until picked. */
	month: string
	/** The card's shops (DD-238), names as typed; a rule picks one by id. */
	shops: Shop[]
	rules: RuleDraft[]
	match: FeeMatch
}

/** A new rule: count times, at any shop, of any amount. */
export const blankRule = (): RuleDraft => ({ goal: "times", target: "", shopId: "", minEach: "" })

/**
 * A new shop with no name yet, under a random id: never one a removed shop had, so a purchase
 * still pointing at that one does not show the new name.
 */
export const blankShop = (): Shop => ({ id: crypto.randomUUID().slice(0, 8), name: "" })

/** The fee section filled from `fee` and the card's `shops`, or off and blank for none. */
export function feeDraftOf(fee: AnnualFee | undefined, shops: readonly Shop[] = []): FeeDraft {
	return {
		on: fee !== undefined,
		amount: fee ? formatAmountInput(fee.amount) : "",
		month: fee ? String(fee.month) : "",
		shops: shops.map((shop) => ({ ...shop })),
		rules: (fee?.waive?.rules ?? []).map((rule) => ({
			goal: rule.goal,
			target: rule.goal === "times" ? String(rule.target) : formatAmountInput(rule.target),
			shopId: rule.shopId ?? "",
			minEach: rule.minEach !== undefined ? formatAmountInput(rule.minEach) : "",
		})),
		match: fee?.waive?.match ?? "all",
	}
}

/**
 * The fee the section describes (`undefined` when off) and the card's shops, or every field
 * wrong with them, in the form's order: the amount, the bill month, each shop's name (blank, or
 * another shop's in any case), then each rule's target and minimum a purchase. A rule whose shop
 * is no longer listed counts at any shop. With the fee off the shops are kept as they are, minus
 * any left unnamed.
 */
export function readFeeDraft(
	draft: FeeDraft,
): { ok: true; fee: AnnualFee | undefined; shops: Shop[] } | { ok: false; errors: CardErrors } {
	const named = draft.shops.map((shop) => ({ id: shop.id, name: shop.name.trim() }))
	if (!draft.on) return { ok: true, fee: undefined, shops: named.filter((shop) => shop.name) }
	const errors: CardErrors = {}
	const amount = amountOf(draft.amount)
	if (amount === null) errors.feeAmount = "form.error.feeAmount"
	const month = numberOf(draft.month)
	if (!inRange(month, 1, 12)) errors.feeMonth = "form.error.feeMonth"
	named.forEach((shop, index) => {
		if (!shop.name) errors[`shopName.${index}`] = "form.error.shopName"
		else if (named.slice(0, index).some((other) => sameShopName(other.name, shop.name))) {
			errors[`shopName.${index}`] = "form.error.shopSame"
		}
	})
	const ids = new Set(named.map((shop) => shop.id))
	const rules: FeeRule[] = []
	draft.rules.forEach((typed, index) => {
		let target: number | null
		if (typed.goal === "times") {
			const times = numberOf(typed.target)
			target = Number.isInteger(times) && times >= 1 ? times : null
			if (target === null) errors[`ruleTarget.${index}`] = "form.error.feeTimes"
		} else {
			target = amountOf(typed.target)
			if (target === null) errors[`ruleTarget.${index}`] = "form.error.feeSpend"
		}
		let minEach: number | null = null
		if (typed.minEach.trim() !== "") {
			minEach = amountOf(typed.minEach)
			if (minEach === null) errors[`ruleMinEach.${index}`] = "form.error.feeMinEach"
		}
		const shopId = ids.has(typed.shopId) ? typed.shopId : ""
		if (target !== null) {
			rules.push({ goal: typed.goal, target, ...(shopId ? { shopId } : {}), ...(minEach !== null ? { minEach } : {}) })
		}
	})
	if (amount === null || Object.keys(errors).length > 0) return { ok: false, errors }
	const waive = rules.length > 0 ? { waive: { rules, match: draft.match } } : {}
	return { ok: true, fee: { amount, month, ...waive }, shops: named }
}

/**
 * Reads the draft into a card: the id (kept from `card` when editing, else in the card id form,
 * `isCardId`), name, four-digit last 4,
 * close day 1-31, then due 1-60 days after close or on day 1-31, a stored limit group, and a
 * holder for a supplementary card -- which a primary card leaves off, since whoever holds its
 * group holds it. Each field is checked, so every wrong one is named at once.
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
	const dueOffsetDays = numberOf(text.dueOffsetDays)
	const dueDay = numberOf(text.dueDay)
	const owner = draft.supplementary ? draft.owner || null : null

	// Checked top to bottom, so the errors' keys come in the form's order (ERROR_FIELDS).
	const errors: CardErrors = {}
	for (const field of CARD_FIELDS) {
		const key = cardFieldError(field, draft, card, groups)
		if (key) errors[field] = key
	}
	// The fee's fields, the amount and month then each rule's, come last, as the form shows them.
	const fee = readFeeDraft(draft.fee)
	if (!fee.ok) Object.assign(errors, fee.errors)
	if (!fee.ok || Object.keys(errors).length > 0) return { ok: false, errors }

	const cycle: CycleRule =
		draft.kind === "offset" ? { kind: "offset", closeDay, dueOffsetDays } : { kind: "fixed", closeDay, dueDay }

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
			...(fee.shops.length > 0 ? { shops: fee.shops } : {}),
		},
	}
}
