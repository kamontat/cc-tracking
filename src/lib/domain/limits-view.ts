import type { GroupPanel } from "#lib/domain/cards-view"
import type { Card, OwnerRecord } from "#lib/domain/types"

import { byGroupName } from "#lib/domain/list-view"
import { type Owner, ownerOf, sortOwners } from "#lib/domain/owner"
import { directed, type SortDir } from "#lib/domain/sort"

/** How the Limits tab orders its groups (RD-22): by name (the default), most room, most used. */
export type LimitsSort = "name" | "room" | "used"

export const LIMITS_SORTS: readonly LimitsSort[] = ["name", "room", "used"]

/** Each sort's own direction: A to Z, most room, most used. */
export const LIMITS_DIRS: Record<LimitsSort, SortDir> = { name: "asc", room: "desc", used: "desc" }

/** How the Limits tab sections its groups (DD-255): by account holder (the default), by status, or not. */
export type LimitsGroup = "holder" | "status" | "none"

export const LIMITS_GROUPS: readonly LimitsGroup[] = ["holder", "status", "none"]

/** What narrows, orders and sections the Limits tab. An empty `owners` means any holder. */
export type LimitsView = { q: string; owners: Owner[]; sort: LimitsSort; dir: SortDir; by: LimitsGroup }

export const DEFAULT_LIMITS_VIEW: LimitsView = { q: "", owners: [], sort: "name", dir: "asc", by: "holder" }

/** A group's state, as its bar shows it (DD-117): over once the room is below zero, high from 80%. */
export type LimitLevel = "over" | "high" | "within"

export const limitLevel = (panel: GroupPanel): LimitLevel => (panel.room < 0 ? "over" : panel.full ? "high" : "within")

/** One section of the Limits tab: its groups in the list's order and their totals. */
export type LimitsSection = {
	kind: LimitsGroup
	/** The holder's id, the level, or `none` for the one section of a list not grouped. */
	key: string
	panels: GroupPanel[]
	/** The section's limits, room and cards summed; left out of the one section not grouped. */
	limit?: number
	room?: number
	cardCount?: number
}

const LEVELS: readonly LimitLevel[] = ["over", "high", "within"]

/**
 * The Limits tab's sections (DD-255), each keeping `panels`' order: by holder, one per account
 * holder A to Z by the owner's name (an id with no record after, by id); by status, over limit,
 * getting full, then room to spend; empty ones are left out. Not grouped, one section with no
 * head. No panels, no sections.
 */
export function limitsSections(
	panels: readonly GroupPanel[],
	by: LimitsGroup,
	owners: readonly OwnerRecord[],
): LimitsSection[] {
	if (panels.length === 0) return []
	if (by === "none") return [{ kind: "none", key: "none", panels: [...panels] }]
	const keyOf = (p: GroupPanel): string => (by === "holder" ? ownerOf(p.group) : limitLevel(p))
	const present = new Set(panels.map(keyOf))
	const order =
		by === "status"
			? LEVELS.filter((l) => present.has(l))
			: [
					...sortOwners(owners)
						.map((o) => o.id)
						.filter((id) => present.has(id)),
					...[...present].filter((id) => !owners.some((o) => o.id === id)).sort(),
				]
	return order.map((key) => {
		const list = panels.filter((p) => keyOf(p) === key)
		return {
			kind: by,
			key,
			panels: list,
			limit: list.reduce((sum, p) => sum + p.limit, 0),
			room: list.reduce((sum, p) => sum + p.room, 0),
			cardCount: list.reduce((sum, p) => sum + p.cardIds.length, 0),
		}
	})
}

const KEYS: Record<LimitsSort, (a: GroupPanel, b: GroupPanel) => number> = {
	name: (a, b) => byGroupName(a.group, b.group),
	room: (a, b) => a.room - b.room,
	// The share of the limit in use, as the panel's bar and *N% used* show it.
	used: (a, b) => a.usedPct - b.usedPct,
}

/**
 * The group panels the Limits tab shows: those whose name, or one of whose cards' names, holds
 * the search (trimmed, any case), held by one of `owners`, in the view's order (ties A to Z).
 */
export function limitsResults(panels: readonly GroupPanel[], cards: readonly Card[], view: LimitsView): GroupPanel[] {
	const q = view.q.trim().toLowerCase()
	const names = (panel: GroupPanel) => [
		panel.group.name,
		...cards.filter((card) => card.limitGroupId === panel.group.id).map((card) => card.name),
	]
	return panels
		.filter((panel) => view.owners.length === 0 || view.owners.includes(ownerOf(panel.group)))
		.filter((panel) => q === "" || names(panel).some((name) => name.toLowerCase().includes(q)))
		.sort(directed(KEYS[view.sort], view.dir, KEYS.name))
}
