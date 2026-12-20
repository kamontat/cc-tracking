import { expect, test } from "vitest"

import { ownerNameProblem, ownerProblem } from "#lib/ui/owner-names"

const owners = [
	{ id: "KC", name: "KC" },
	{ id: "pim", name: "Pim" },
]

test("a name is refused when empty, or when another owner goes by it, trimmed and in any case", () => {
	expect(ownerNameProblem("  ", owners)).toEqual({ kind: "empty" })
	expect(ownerNameProblem(" pim ", owners)).toEqual({ kind: "duplicate", name: "pim" })
	expect(ownerNameProblem("Ann", owners)).toBeNull()
	// An owner's own name, in any case, is not taken from itself.
	expect(ownerNameProblem("PIM", owners, "pim")).toBeNull()
})

test("a refused name is a field error, kept as a catalog key so a language switch re-reads it", () => {
	expect(ownerProblem({ kind: "empty" })).toEqual({ level: "error", key: "owners.error.empty" })
	expect(ownerProblem({ kind: "duplicate", name: "Pim" })).toEqual({
		level: "error",
		key: "owners.error.duplicate",
		params: { name: "Pim" },
	})
})
