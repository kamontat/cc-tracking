import { afterEach, expect, test } from "vitest"

import GaugeTile from "#components/atoms/GaugeTile.svelte"
import { clear, show, text } from "../dash-mount"

/** The dashboard's _Paid off_ tile (DD-232): a half-ring filled to the share, the figure in it. */
afterEach(clear)

test("fills the arc to the share, capped at a full arc, and names it", () => {
	const root = show(GaugeTile, { label: "Paid off", pct: 0.71, text: "71%", note: "฿5K of ฿7K" })
	expect(text(root.querySelector(".gauge__label"))).toBe("Paid off")
	expect(root.querySelector("svg")?.getAttribute("aria-label")).toBe("Paid off: 71%")
	expect(root.querySelector(".gauge__value")?.getAttribute("stroke-dasharray")).toBe("71 100")
	expect(text(root.querySelector(".gauge__note"))).toBe("฿5K of ฿7K")
	const over = show(GaugeTile, { label: "Paid off", pct: 1.4, text: "140%", note: "" })
	expect(over.querySelector(".gauge__value")?.getAttribute("stroke-dasharray")).toBe("100 100")
})

test("with no share, draws the empty arc and a dash", () => {
	const root = show(GaugeTile, { label: "Paid off", pct: null, text: "—", note: "" })
	expect(root.querySelector(".gauge__value")).toBeNull()
	expect(text(root.querySelector("text"))).toBe("—")
})
