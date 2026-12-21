import { expect, test } from "vitest"

import {
	clampDetailWidth,
	DETAIL_WIDTH,
	detailExpanded,
	detailWidth,
	maxDetailWidth,
	resetDetailWidth,
	saveDetailExpanded,
	saveDetailWidth,
} from "#lib/ui/detail-width"

const root = () => document.documentElement.style.getPropertyValue("--cc-detail-panel")

test("no width is saved at first, so the column keeps the token's width", () => {
	expect(detailWidth()).toBeUndefined()
})

test("a saved width is remembered and stamped on the page for the column and the list's room", () => {
	saveDetailWidth(520, 1440)
	expect(detailWidth()).toBe(520)
	expect(root()).toBe("520px")
})

test("a width keeps between the least and what leaves the list its room", () => {
	expect(clampDetailWidth(100, 1440)).toBe(DETAIL_WIDTH.min)
	expect(clampDetailWidth(5000, 1440)).toBe(maxDetailWidth(1440))
	expect(maxDetailWidth(1440)).toBe(1440 - DETAIL_WIDTH.listRoom)
	// A narrow screen still lets the column be its least.
	expect(maxDetailWidth(600)).toBe(DETAIL_WIDTH.min)
})

test("resetting forgets the width and lets the token decide again", () => {
	saveDetailWidth(520, 1440)
	resetDetailWidth()
	expect(detailWidth()).toBeUndefined()
	expect(root()).toBe("")
})

test("full width is off until the reader turns it on, and is remembered", () => {
	expect(detailExpanded()).toBe(false)
	saveDetailExpanded(true)
	expect(detailExpanded()).toBe(true)
	saveDetailExpanded(false)
	expect(detailExpanded()).toBe(false)
})

test("a saved width that is not a number is ignored", () => {
	localStorage.setItem("cc:detail-width", "wide")
	expect(detailWidth()).toBeUndefined()
})
