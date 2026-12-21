import { expect, test } from "vitest"

import { clampDetailWidth, DETAIL_SIZES, DETAIL_WIDTH, maxDetailWidth } from "#lib/ui/detail-width"

test("the column may grow until the list beside it is down to its least", () => {
	expect(maxDetailWidth(1440)).toBe(1440 - DETAIL_WIDTH.listMin)
	expect(DETAIL_WIDTH.listMin).toBe(320)
	// A narrow screen still lets the column be its least.
	expect(maxDetailWidth(600)).toBe(DETAIL_WIDTH.min)
})

test("a width keeps between the column's least and its widest", () => {
	expect(clampDetailWidth(100, 1440)).toBe(DETAIL_WIDTH.min)
	expect(clampDetailWidth(5000, 1440)).toBe(maxDetailWidth(1440))
	expect(clampDetailWidth(612.4, 1440)).toBe(612)
})

test("each kind of panel has its own width, matching the tokens", () => {
	expect(DETAIL_SIZES).toEqual({ sm: 22, md: 28, lg: 40 })
})

test("nothing is kept in the browser's store", async () => {
	const source = await import("node:fs/promises").then((fs) => fs.readFile("src/lib/ui/detail-width.ts", "utf8"))
	expect(source).not.toContain("localStorage")
})
