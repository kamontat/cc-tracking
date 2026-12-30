import { afterEach, expect, test } from "vitest"

import Sparkline from "#components/atoms/Sparkline.svelte"
import { clear, show } from "../dash-mount"

/** A stat tile's or a table row's trend (DD-232): a line through a value a month, over a faint area. */
afterEach(clear)

test("draws a point a month, scaled to the largest, with the area under it", () => {
	const root = show(Sparkline, { values: [0, 50, 100], series: "purchase" as const })
	const svg = root.querySelector("svg")
	expect(svg?.getAttribute("aria-hidden")).toBe("true")
	expect(svg?.getAttribute("data-series")).toBe("purchase")
	expect(svg?.getAttribute("viewBox")).toBe("0 0 3 100")
	expect(root.querySelector("polyline")?.getAttribute("points")).toBe("0.5,100 1.5,50 2.5,0")
	expect(root.querySelector("polygon")?.getAttribute("points")).toBe("0.5,100 0.5,100 1.5,50 2.5,0 2.5,100")
})

test("takes a group's colour, leaves out the area, and lays credit below a zero line", () => {
	const root = show(Sparkline, { values: [-100, 100], group: "teal" as const, area: false })
	expect(root.querySelector("svg")?.getAttribute("data-g")).toBe("teal")
	expect(root.querySelector("polygon")).toBeNull()
	expect(root.querySelector("polyline")?.getAttribute("points")).toBe("0.5,100 1.5,0")
})

test("draws nothing for no values, and a flat line for all zero", () => {
	expect(show(Sparkline, { values: [] }).querySelector("svg")).toBeNull()
	expect(
		show(Sparkline, { values: [0, 0] })
			.querySelector("polyline")
			?.getAttribute("points"),
	).toBe("0.5,100 1.5,100")
})
