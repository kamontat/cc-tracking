/** How many limit-group chips a filter sheet shows before it folds the rest (DD-257). */
export const GROUP_FOLD = 10

/** Past this many limit groups, the section offers a find box (DD-257). */
export const GROUP_FIND = 15

export type GroupOption = { value: string; label: string }

export type GroupChoices = {
	/** The chips to draw, in the options' order. */
	shown: GroupOption[]
	/** How many matching groups the fold hides. */
	hidden: number
	/** Whether there are enough groups to fold (and offer *Show all* / *Show fewer*). */
	foldable: boolean
	/** Whether there are enough groups to offer the find box. */
	findable: boolean
}

/**
 * The groups the Cards filter sheet's *Limit group* section draws (DD-257). Up to `GROUP_FOLD`
 * show whole. Past that, with no find and not `expanded`, the first `GROUP_FOLD` show plus any
 * `pinned` group (picked when the sheet opened or tapped since) further on, so a chip never
 * vanishes from under a tap. Past `GROUP_FIND` a find narrows them by label (name and holder,
 * any case) and shows every match.
 */
export function groupChoices(
	options: readonly GroupOption[],
	pinned: readonly string[],
	query: string,
	expanded: boolean,
): GroupChoices {
	const foldable = options.length > GROUP_FOLD
	const findable = options.length > GROUP_FIND
	if (!foldable) return { shown: [...options], hidden: 0, foldable, findable }
	const find = findable ? query.trim().toLocaleLowerCase() : ""
	if (find !== "") {
		const shown = options.filter((option) => option.label.toLocaleLowerCase().includes(find))
		return { shown, hidden: 0, foldable, findable }
	}
	if (expanded) return { shown: [...options], hidden: 0, foldable, findable }
	const shown = options.filter((option, i) => i < GROUP_FOLD || pinned.includes(option.value))
	return { shown, hidden: options.length - shown.length, foldable, findable }
}
