import type { Period } from "#lib/domain/types"

import { DEFAULT_OWED_PLAN, OWED_KINDS, OWED_LAYOUTS, OWED_RANGES, type OwedPlanView } from "#lib/domain/owed-plan"
import { readCardFilter, writeCardFilter } from "#lib/ui/cards-query"

/** Home's two tabs (RD-22), each a top-level path: what needs you, and what to pay. */
export const NEEDS_ADDRESS = "/"
export const OWED_ADDRESS = "/owed"

const query = (p: URLSearchParams): string => {
	const text = p.toString()
	return text ? `?${text}` : ""
}

/** What `/owed` holds: the view and the month the calendar shows (null for its default). The open day is the panel's (`?day=`). */
export type OwedPlanAddress = { view: OwedPlanView; month: Period | null }

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * The _Owed_ tab from `/owed?q=&f.locations=&f.owners=&f.range=&f.shows=&view=&month=`
 * (RD-25, RD-29): unknown values read as the defaults (`DEFAULT_OWED_PLAN`); an `f.locations`
 * is kept only when it is one of `locationIds`, an `f.owners` one of `ownerIds`.
 */
export function readOwedPlan(
	search: string,
	locationIds: readonly string[],
	ownerIds?: readonly string[],
): OwedPlanAddress {
	const p = new URLSearchParams(search)
	const range = OWED_RANGES.find((r) => String(r) === p.get("f.range")) ?? DEFAULT_OWED_PLAN.range
	const shows = OWED_KINDS.filter((kind) => p.getAll("f.shows").includes(kind))
	const layout = OWED_LAYOUTS.find((l) => l === p.get("view")) ?? DEFAULT_OWED_PLAN.layout
	const month = p.get("month") ?? ""
	return {
		view: {
			...readCardFilter(p, locationIds, ownerIds),
			range,
			shows: shows.length > 0 ? shows : [...DEFAULT_OWED_PLAN.shows],
			layout,
		},
		month: MONTH_PATTERN.test(month) ? month : null,
	}
}

/** `""` for the defaults, else `?` and the keys that differ, the `f.` keys repeated. */
export function writeOwedPlan(view: OwedPlanView, month: Period | null): string {
	const p = new URLSearchParams()
	writeCardFilter(p, view)
	if (view.range !== DEFAULT_OWED_PLAN.range) p.set("f.range", String(view.range))
	const defaultShows = DEFAULT_OWED_PLAN.shows
	const sameShows = view.shows.length === defaultShows.length && view.shows.every((k) => defaultShows.includes(k))
	if (!sameShows) for (const kind of view.shows) p.append("f.shows", kind)
	if (view.layout !== DEFAULT_OWED_PLAN.layout) p.set("view", view.layout)
	if (month) p.set("month", month)
	return query(p)
}
