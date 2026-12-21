import type { IconName } from "#lib/ui/icon-paths"

/**
 * One row in the `MoreMenu` island: its icon, then its label. A `danger` item sits in the red
 * group under a rule, after the rest. `ask` makes it ask twice: the question, then *Keep* and
 * *Delete* (UI-09). `onselect` runs once it is chosen (after the second step for one that asks),
 * before the menu's own `onselect`.
 */
export type MoreItem = {
	action: string
	label: string
	icon: IconName
	variant?: "danger" | undefined
	ask?: string | undefined
	onselect?: (() => void) | undefined
}
