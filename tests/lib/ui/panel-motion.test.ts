import { expect, test } from "vitest"

import { motionMs, panelLeave } from "#lib/ui/panel-motion"

/** The detail panel leaves the way it came (DD-244): the column slides and fades, the sheet drops. */
test("the column slides back toward the edge and fades, as it came in", () => {
	const leave = panelLeave({ desktop: true, reduce: false, ms: 240 })
	expect(leave.duration).toBe(240)
	expect(leave.css?.(1, 0)).toBe("opacity: 1; transform: translateX(0px);")
	expect(leave.css?.(0, 1)).toBe("opacity: 0; transform: translateX(24px);")
})

test("the phone's sheet drops back down", () => {
	const leave = panelLeave({ desktop: false, reduce: false, ms: 240 })
	expect(leave.css?.(0, 1)).toBe("transform: translateY(100%);")
	expect(leave.css?.(0.5, 0.5)).toBe("transform: translateY(50%);")
})

test("reduced motion, or no motion token, leaves at once", () => {
	expect(panelLeave({ desktop: true, reduce: true, ms: 240 }).duration).toBe(0)
	expect(panelLeave({ desktop: true, reduce: false, ms: 0 }).duration).toBe(0)
})

test("the motion token reads in ms or s; nothing reads as no motion", () => {
	expect(motionMs("240ms")).toBe(240)
	expect(motionMs(" 0.3s")).toBe(300)
	expect(motionMs("")).toBe(0)
})
