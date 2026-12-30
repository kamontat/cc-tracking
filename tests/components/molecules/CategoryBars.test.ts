import { afterEach, expect, test } from "vitest"

import CategoryBars from "#components/molecules/CategoryBars.svelte"
import { clear, show, text } from "../dash-mount"

/** The dashboard's patterns (DD-232): a bar a weekday or a day of the month, each named with its amount. */
afterEach(clear)

test("draws a bar each, scaled to the largest, named in words", () => {
	const bars = [
		{ label: "Mon", value: 200_000 },
		{ label: "Tue", value: 50_000 },
	]
	const root = show(CategoryBars, { title: "Spend by weekday", bars })
	expect(text(root.querySelector("h2"))).toBe("Spend by weekday")
	const items = [...root.querySelectorAll<HTMLElement>(".cat-bars__bar")]
	expect(items.map((i) => i.style.blockSize)).toEqual(["100%", "25%"])
	expect(items.map((i) => i.closest("li")?.getAttribute("aria-label"))).toEqual(["Mon: ฿2,000.00", "Tue: ฿500.00"])
	expect([...root.querySelectorAll(".cat-bars__label")].map(text)).toEqual(["Mon", "Tue"])
})

test("names only every so many when there are many, and the first", () => {
	const bars = Array.from({ length: 31 }, (_, i) => ({ label: String(i + 1), value: i }))
	const root = show(CategoryBars, { title: "Spend by day of month", bars, every: 5 })
	const shown = [...root.querySelectorAll(".cat-bars__label")].map(text).filter(Boolean)
	expect(shown).toEqual(["1", "5", "10", "15", "20", "25", "30"])
})
