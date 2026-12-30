import { afterEach, expect, test } from "vitest"

import DonutChart from "#components/molecules/DonutChart.svelte"
import { clear, show, text } from "../dash-mount"

/** The dashboard's _Spend by limit group_ (DD-232): a ring cut by share, each slice named beside it. */
afterEach(clear)

const slices = [
	{ key: "g1", label: "KTC", amount: "฿7,500.00", share: 0.75, group: "blue" as const },
	{ key: "g2", label: "SCB", amount: "฿2,500.00", share: 0.25, group: "orange" as const },
]

test("cuts the ring by share, in order from the top, and names each slice with its share", () => {
	const root = show(DonutChart, { title: "Spend by limit group", slices, empty: "None." })
	expect(text(root.querySelector("h2"))).toBe("Spend by limit group")
	const arcs = [...root.querySelectorAll<SVGCircleElement>("circle[data-g]")]
	expect(
		arcs.map((a) => [a.dataset["g"], a.getAttribute("stroke-dasharray"), a.getAttribute("stroke-dashoffset")]),
	).toEqual([
		["blue", "74 26", "0"],
		["orange", "24 76", "-75"],
	])
	expect(root.querySelector("svg")?.getAttribute("aria-label")).toBe("KTC: ฿7,500.00, 75%; SCB: ฿2,500.00, 25%")
	expect([...root.querySelectorAll(".donut__legend li")].map(text)).toEqual(["KTC 75%", "SCB 25%"])
})

test("one slice takes the whole ring, and none says so", () => {
	const one = show(DonutChart, {
		title: "T",
		slices: [{ key: "g1", label: "KTC", amount: "฿7,500.00", share: 1, group: "blue" as const }],
		empty: "None.",
	})
	expect(one.querySelector("circle[data-g]")?.getAttribute("stroke-dasharray")).toBe("100 0")
	const none = show(DonutChart, { title: "T", slices: [], empty: "None." })
	expect(none.querySelector("svg")).toBeNull()
	expect(text(none.querySelector(".dash-empty"))).toBe("None.")
})
