import { expect, test } from "vitest"

import { GROUP_FIND, GROUP_FOLD, groupChoices } from "#lib/ui/group-choices"

const many = (n: number) =>
	Array.from({ length: n }, (_, i) => ({ value: `g${i + 1}`, label: `Group ${i + 1} (${i % 2 ? "NT" : "KC"})` }))
const values = (list: { value: string }[]) => list.map((o) => o.value)

test("folds past ten groups and offers a find past fifteen (DD-257)", () => {
	expect(GROUP_FOLD).toBe(10)
	expect(GROUP_FIND).toBe(15)
})

test("up to ten groups show whole, with no fold and no find", () => {
	const r = groupChoices(many(10), [], "", false)
	expect(values(r.shown)).toHaveLength(10)
	expect(r).toMatchObject({ hidden: 0, foldable: false, findable: false })
})

test("past ten the first ten show plus any pinned group further on; expanded shows every one", () => {
	const r = groupChoices(many(12), ["g12"], "", false)
	expect(values(r.shown)).toEqual(["g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8", "g9", "g10", "g12"])
	expect(r).toMatchObject({ hidden: 1, foldable: true, findable: false })
	expect(groupChoices(many(12), [], "", true)).toMatchObject({ hidden: 0, foldable: true })
	expect(groupChoices(many(12), [], "", true).shown).toHaveLength(12)
})

test("up to fifteen there is no find, so a query is ignored", () => {
	expect(groupChoices(many(15), [], "Group 3", false).findable).toBe(false)
	expect(groupChoices(many(15), [], "Group 3", false).shown).toHaveLength(10)
})

test("past fifteen a find narrows by name or holder, any case, and shows every match unfolded", () => {
	const groups = many(30)
	expect(groupChoices(groups, [], "", false)).toMatchObject({ findable: true, foldable: true, hidden: 20 })
	expect(values(groupChoices(groups, [], "group 2", false).shown)).toEqual([
		"g2",
		"g20",
		"g21",
		"g22",
		"g23",
		"g24",
		"g25",
		"g26",
		"g27",
		"g28",
		"g29",
	])
	expect(groupChoices(groups, [], "nt", false).shown).toHaveLength(15)
	expect(groupChoices(groups, [], "  ", false).shown).toHaveLength(10)
	expect(groupChoices(groups, [], "zzz", false).shown).toEqual([])
})
