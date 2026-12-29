import type { FeeProgress } from "#lib/domain/annual-fee"
import type { GroupColor, GroupPattern } from "#lib/domain/group-color"
import type { Card, LimitGroup } from "#lib/domain/types"

import { feeNeedsAttention } from "#lib/domain/annual-fee"
import { patternOf, toGroupColor } from "#lib/domain/group-color"
import { t } from "#lib/i18n/index"

/**
 * The tile's colour (DD-151): its limit group's colour name, or undefined for a card with no
 * stored group or a colour outside the palette, so `data-g` is left off.
 */
export function tileTone(card: Card | undefined, groups: LimitGroup[]): GroupColor | undefined {
	const group = groups.find(({ id }) => id === card?.limitGroupId)
	return (group ? toGroupColor(group.color) : null) ?? undefined
}

/**
 * The tile's pattern (DD-254): its limit group's, or undefined when plain or when the tile wears
 * no colour (`tileTone`), so `data-p` is left off.
 */
export function tilePattern(card: Card | undefined, groups: LimitGroup[]): GroupPattern | undefined {
	const group = groups.find(({ id }) => id === card?.limitGroupId)
	if (!group || !toGroupColor(group.color)) return undefined
	const pattern = patternOf(group)
	return pattern === "plain" ? undefined : pattern
}

/** Line 1's corner on Home and Cards: `•••• 4821`, or nothing when no last 4 is stored. */
export const lastFour = (card: Card): string => (card.last4 ? `•••• ${card.last4}` : "")

/**
 * The tile's fee tag (DD-237): `Fee · 45 days left` while a waiver still to meet ends within
 * `FEE_SOON_DAYS`, `Fee · Charged this month` in the bill month of a fee not waived, until it is
 * logged (DD-243); else nothing.
 */
export function feeTag(progress: FeeProgress | null): string | undefined {
	if (!progress || !feeNeedsAttention(progress)) return undefined
	const left = progress.year.billing
		? t("fee.state.charged")
		: progress.daysLeft === 1
			? t("fee.daysLeft.one")
			: t("fee.daysLeft.many", { days: progress.daysLeft })
	return t("cards.tile.fee", { left })
}
