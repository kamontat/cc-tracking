import { afterEach, expect, test } from "vitest"

import StatTile from "#components/molecules/StatTile.svelte"
import { clear, show, text } from "../dash-mount"

/** One of the dashboard's key figures (DD-232): its label, the figure, a note with an arrow, a trend line. */
afterEach(clear)

const stat = {
	field: "spent" as const,
	label: "Spent · Dec",
	value: "฿3,000.00",
	note: "50% above average",
	dir: "up" as const,
	tone: "warn" as const,
	series: [1, 2, 3],
	kind: "purchase" as const,
}

test("shows the label, the figure, the note with its arrow and tone, and the line", () => {
	const root = show(StatTile, { stat })
	const tile = root.querySelector<HTMLElement>(".stat")
	expect(tile?.dataset["field"]).toBe("spent")
	expect(text(root.querySelector(".stat__label"))).toBe("Spent · Dec")
	expect(text(root.querySelector(".stat__value"))).toBe("฿3,000.00")
	const note = root.querySelector<HTMLElement>(".stat__note")
	expect(text(note)).toBe("50% above average")
	expect(note?.dataset["dir"]).toBe("up")
	expect(note?.dataset["tone"]).toBe("warn")
	expect(root.querySelector("svg[data-series='purchase']")).not.toBeNull()
})

test("leaves out an empty note", () => {
	const root = show(StatTile, { stat: { ...stat, note: "", dir: null, tone: null } })
	expect(root.querySelector(".stat__note")).toBeNull()
})
