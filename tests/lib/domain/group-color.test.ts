import type { LimitGroup } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	assignColors,
	GROUP_COLORS,
	GROUP_PATTERNS,
	type GroupColor,
	type GroupPattern,
	patternOf,
	pickColor,
	pickMark,
	toGroupColor,
	toGroupPattern,
} from "#lib/domain/group-color"

function group(id: string, color?: unknown): LimitGroup {
	return { id, name: id, limit: 100, color } as LimitGroup
}

describe("toGroupColor", () => {
	test("accepts a palette name", () => {
		expect(toGroupColor("teal")).toBe("teal")
	})

	test("rejects anything else", () => {
		expect(toGroupColor("Teal")).toBeNull()
		expect(toGroupColor(3)).toBeNull()
		expect(toGroupColor(undefined)).toBeNull()
	})
})

describe("pickColor", () => {
	test("takes the only free colour whatever the random draw", () => {
		const used = GROUP_COLORS.filter((c) => c !== "cyan").map((c) => group(c, c))
		for (const r of [0, 0.5, 0.999]) {
			expect(pickColor(used, () => r)).toBe("cyan")
		}
	})

	test("falls back to the whole palette when none is free", () => {
		const used = GROUP_COLORS.map((c) => group(c, c))
		expect(pickColor(used, () => 0.999)).toBe(GROUP_COLORS[11])
		expect(pickColor(used, () => 0)).toBe(GROUP_COLORS[0])
	})

	test("clamps a draw of 1 into range", () => {
		expect(pickColor([], () => 1)).toBe(GROUP_COLORS[11])
	})
})

describe("assignColors", () => {
	test("colourless groups take the first four in order, then pick free ones", () => {
		const groups = ["a", "b", "c", "d", "e"].map((id) => group(id))
		const out = assignColors(groups, () => 0)
		expect(out.map((g) => g.color)).toEqual(["blue", "green", "purple", "orange", "teal"])
	})

	test("a group does not take its positional colour when another holds it", () => {
		const groups = [group("a"), group("b", "green"), group("c", "red"), group("d", "blue")]
		const out = assignColors(groups, () => 0)
		const a = out.find((g) => g.id === "a")
		expect(a?.color).toBeDefined()
		expect(a?.color).not.toBe("blue")
	})

	test("returns nothing when every group already has a valid colour", () => {
		const groups = [group("a", "blue"), group("b", "rose")]
		expect(assignColors(groups)).toEqual([])
	})

	test("repairs an invalid colour", () => {
		const out = assignColors([group("a", "nope")])
		expect(out).toHaveLength(1)
		expect(toGroupColor(out[0]?.color)).not.toBeNull()
	})

	test("two new groups never draw the same free colour", () => {
		const groups = Array.from({ length: 6 }, (_, i) => group(`g${i}`))
		const colors: GroupColor[] = assignColors(groups, () => 0).map((g) => g.color as GroupColor)
		expect(new Set(colors).size).toBe(6)
	})
})

describe("toGroupPattern and patternOf", () => {
	test("accepts one of the six patterns", () => {
		expect(GROUP_PATTERNS).toEqual(["plain", "stripes", "dots", "grid", "cross", "checks"])
		expect(toGroupPattern("dots")).toBe("dots")
	})

	test("rejects anything else", () => {
		expect(toGroupPattern("Dots")).toBeNull()
		expect(toGroupPattern(1)).toBeNull()
		expect(toGroupPattern(undefined)).toBeNull()
	})

	test("a group without a valid pattern is plain", () => {
		expect(patternOf({ pattern: "grid" } as LimitGroup)).toBe("grid")
		expect(patternOf({} as LimitGroup)).toBe("plain")
		expect(patternOf({ pattern: "nope" } as unknown as LimitGroup)).toBe("plain")
	})
})

describe("pickMark", () => {
	const marked = (id: string, color: GroupColor, pattern?: GroupPattern): LimitGroup =>
		({ id, name: id, limit: 100, color, ...(pattern ? { pattern } : {}) }) as LimitGroup

	test("with no groups, the colour and the pattern are both drawn at random", () => {
		expect(pickMark([], () => 0)).toEqual({ color: GROUP_COLORS[0], pattern: "plain" })
		expect(pickMark([], () => 0.999)).toEqual({ color: GROUP_COLORS.at(-1), pattern: "checks" })
		const patterns = new Set([0.01, 0.03, 0.05, 0.07, 0.09, 0.11].map((r) => pickMark([], () => r).pattern))
		expect(patterns.size).toBeGreaterThan(1)
	})

	test("with a colour free, a new group takes it, in a pattern no group wears", () => {
		const taken = GROUP_COLORS.filter((c) => c !== "plum").map((c) => marked(c, c))
		const picks = [0, 0.5, 0.999].map((r) => pickMark(taken, () => r))
		for (const mark of picks) {
			expect(mark.color).toBe("plum")
			expect(mark.pattern).not.toBe("plain")
		}
		expect(new Set(picks.map((m) => m.pattern)).size).toBe(3)
	})

	test("with every colour taken plain, it takes a pattern no group wears", () => {
		const taken = GROUP_COLORS.map((c) => marked(c, c))
		const mark = pickMark(taken, () => 0)
		expect(mark.pattern).not.toBe("plain")
	})

	test("it prefers the least used pair, then the least used colour", () => {
		const taken = [
			...GROUP_COLORS.map((c) => marked(c, c)),
			...GROUP_COLORS.filter((c) => c !== "teal").map((c) => marked(`${c}-2`, c, "dots")),
		]
		// Every colour but teal is on two groups: the pick is teal, in an unused pattern.
		for (const r of [0, 0.5, 0.999]) {
			const mark = pickMark(taken, () => r)
			expect(mark.color).toBe("teal")
			expect(mark.pattern).not.toBe("plain")
		}
	})

	test("once all 72 are taken it draws among the least used again", () => {
		const taken = GROUP_COLORS.flatMap((c) => GROUP_PATTERNS.map((p) => marked(`${c}-${p}`, c, p)))
		taken.push(marked("extra", "blue", "plain"))
		const mark = pickMark(taken, () => 0)
		expect(mark).not.toEqual({ color: "blue", pattern: "plain" })
	})

	test("an absent or bad pattern counts as plain", () => {
		const taken = GROUP_COLORS.map((c) => ({ ...marked(c, c), pattern: "nope" }) as unknown as LimitGroup)
		expect(pickMark(taken, () => 0).pattern).not.toBe("plain")
	})

	test("never lands on the mark to avoid while another is as good", () => {
		const taken = GROUP_COLORS.flatMap((c) => GROUP_PATTERNS.map((p) => marked(`${c}-${p}`, c, p))).filter(
			(g) => g.id !== "plum-dots" && g.id !== "slate-grid",
		)
		for (const r of [0, 0.999])
			expect(pickMark(taken, () => r, { color: "plum", pattern: "dots" })).toEqual({ color: "slate", pattern: "grid" })
	})
})
