import type { Card, LimitGroup, OwnerRecord } from "#lib/domain/types"

import { type GroupColor, type GroupPattern, patternOf, toGroupColor } from "#lib/domain/group-color"
import { cardOwnerOf, ownerName } from "#lib/domain/owner"
import { t } from "#lib/i18n/index"

/*
 * Every page names a card in one of three forms (UI-14, DD-98):
 * - panel: the last-4 chip, then `id) name` -- rows in lists and panels;
 * - line: `id) name (last4)` -- single-line text, the copied list text, pickers and filter
 *   chips; short `id) name`;
 * - name: the name -- buttons, notices and sentences; short `c-[id]`.
 * A short form is for a small space. The card panel uses `cardTitle` instead. A card that is no longer stored keeps its id: `id) —`, and `c-[id]` for
 * its name. These are the text forms; a component draws the chip (`.mini`) and `.card-label` around them.
 */

/** The name form's short form, and the name of a card no longer stored: `c-[5]`. */
export const cardShort = (id: string): string => `c-[${id}]`

/** The line form: `10) Card A10 (4412)`; `short` leaves the last 4 off: `10) Card A10`. */
export function cardLine(id: string, card: Card | undefined, { short = false }: { short?: boolean } = {}): string {
	if (!card) return `${id}) ${t("common.none")}`
	return short ? `${id}) ${card.name}` : `${id}) ${card.name} (${card.last4})`
}

/** Several cards' lines, comma separated, each looked up in `cards`. */
export function cardLines(ids: string[], cards: Card[], options: { short?: boolean } = {}): string {
	const byId = new Map(cards.map((card) => [card.id, card]))
	return ids.map((id) => cardLine(id, byId.get(id), options)).join(", ")
}

/** The name form: the card's name, or `c-[id]` once it is no longer stored. */
export const cardName = (id: string, card: Card | undefined): string => card?.name ?? cardShort(id)

/**
 * The colour a card wears: its limit group's stored colour name. Null when it draws on no
 * stored group, or the group's colour is not one in the palette.
 */
export function groupColor(card: Card | undefined, groups: LimitGroup[]): GroupColor | null {
	const group = groups.find(({ id }) => id === card?.limitGroupId)
	return group ? toGroupColor(group.color) : null
}

/**
 * The pattern a card wears over its colour (DD-254): its limit group's, or undefined when plain
 * or when the card wears no colour (`groupColor`), so `data-p` is left off.
 */
export function groupPattern(card: Card | undefined, groups: LimitGroup[]): GroupPattern | undefined {
	const group = groups.find(({ id }) => id === card?.limitGroupId)
	if (!group || !toGroupColor(group.color)) return undefined
	const pattern = patternOf(group)
	return pattern === "plain" ? undefined : pattern
}

/**
 * The name form with the cardholder after it, for the Needs you and Upcoming rows (DD-110):
 * `Krungsri Bangkok (RI)`. The holder is `cardOwnerOf` (DR-13); with none it is just the name.
 * A card no longer stored is `c-[id]`.
 */
export function cardOwnerName(
	id: string,
	card: Card | undefined,
	groups: LimitGroup[],
	owners: readonly OwnerRecord[] = [],
): string {
	if (!card) return cardShort(id)
	const group = groups.find((g) => g.id === card.limitGroupId) ?? null
	const owner = cardOwnerOf(card, group)
	return owner ? `${card.name} (${ownerName(owner, owners)})` : card.name
}

/**
 * A purchase list's card, in two parts (UI-14): the id `10)` and the name. The parts
 * are apart so `CardIdLabel` can drop the id when the line is too narrow for both. A card no
 * longer stored names `—`.
 */
export const cardIdParts = (id: string, card: Card | undefined): { id: string; name: string } => ({
	id: `${id})`,
	name: card?.name ?? t("common.none"),
})

/**
 * Who holds a card, by the owner record's name (`cardOwnerOf`, DR-13), or null when it has
 * no holder.
 */
export function cardHolder(card: Card, groups: LimitGroup[], owners: readonly OwnerRecord[] = []): string | null {
	const group = groups.find((g) => g.id === card.limitGroupId) ?? null
	const owner = cardOwnerOf(card, group)
	return owner ? ownerName(owner, owners) : null
}

/**
 * The title the card panel gives a card (UI-14):
 * `Krungsri Bangkok · RI (4412)`. The holder is `cardOwnerOf` (DR-13) and is left out, with its
 * `·`, when unknown; `(last4)` is left out when the card has none.
 */
export function cardTitle(card: Card, groups: LimitGroup[], owners: readonly OwnerRecord[] = []): string {
	const group = groups.find((g) => g.id === card.limitGroupId) ?? null
	const owner = cardOwnerOf(card, group)
	const holder = owner ? ` · ${ownerName(owner, owners)}` : ""
	const digits = card.last4 ? ` (${card.last4})` : ""
	return `${card.name}${holder}${digits}`
}

/**
 * The short line form with the holder after it, for rows that draw the last 4 as a chip (the
 * _Owed_ day panel): `10) Krungsri Bangkok · RI`. The holder is `cardOwnerOf` (DR-13) and is
 * left out, with its `·`, when unknown.
 */
export function cardOwnerLine(card: Card, groups: LimitGroup[], owners: readonly OwnerRecord[] = []): string {
	const group = groups.find((g) => g.id === card.limitGroupId) ?? null
	const owner = cardOwnerOf(card, group)
	return `${card.id}) ${card.name}${owner ? ` · ${ownerName(owner, owners)}` : ""}`
}
