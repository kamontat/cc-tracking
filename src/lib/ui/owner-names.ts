import type { OwnerRecord } from "#lib/domain/types"
import type { NameProblem } from "#lib/ui/location-names"

import { type Problem, problemError } from "#lib/ui/form-check.svelte"

/** How names compare: trimmed, case-insensitive. */
const key = (name: string) => name.trim().toLocaleLowerCase()

/**
 * Checks `typed` against every owner but `self`: refused when empty, or when another owner's
 * name matches it, trimmed and case-insensitive. Owners' names are never translated, so unlike
 * a location's there is only the stored name to compare.
 */
export function ownerNameProblem(typed: string, owners: readonly OwnerRecord[], self?: string): NameProblem | null {
	const wanted = key(typed)
	if (!wanted) return { kind: "empty" }
	const taken = owners.some((owner) => owner.id !== self && key(owner.name) === wanted)
	return taken ? { kind: "duplicate", name: typed.trim() } : null
}

/** A refused name as the field's error (UI-23), a catalog key so a language switch re-reads it. */
export const ownerProblem = (problem: NameProblem): Problem =>
	problem.kind === "empty"
		? problemError("owners.error.empty")
		: problemError("owners.error.duplicate", { name: problem.name })
