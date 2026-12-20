import type { Owner } from "#lib/domain/owner"
import type { Card, CycleRule, LimitGroup, LocationRecord } from "#lib/domain/types"
import type { MessageKey } from "#lib/i18n/catalog"

import { isCardId } from "#lib/domain/card"
import { DEFAULT_LOCATION } from "#lib/domain/location"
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
] as const
export type ErrorField = (typeof ERROR_FIELDS)[number]

/** What is wrong with each field, as a catalog key; a field that is fine is left out. */
export type CardErrors = Partial<Record<ErrorField, MessageKey>>

/** The card the form describes, or every field wrong with it, in the form's order. */
export type CardRead = { ok: true; card: Card } | { ok: false; errors: CardErrors }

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
	if (!name) errors.name = "form.error.name"
	if (!id) errors.id = "form.error.id"
	else if (!card && !isCardId(id)) errors.id = "form.error.idFormat"
	if (!/^\d{4}$/.test(last4)) errors.last4 = "form.error.last4"
	if (!groups.some((group) => group.id === draft.groupId)) errors.limitGroupId = "form.error.limitGroup"
	if (draft.supplementary && !owner) errors.owner = "form.error.owner"
	if (!inRange(closeDay, 1, 31)) errors.closeDay = "form.error.closeDay"
	if (draft.kind === "offset" && !inRange(dueOffsetDays, 1, 60)) errors.dueOffsetDays = "form.error.dueOffsetDays"
	if (draft.kind === "fixed" && !inRange(dueDay, 1, 31)) errors.dueDay = "form.error.dueDay"

	if (Object.keys(errors).length > 0) return { ok: false, errors }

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
		},
	}
}
