import { afterEach, expect, test, vi } from "vitest"

import BarList from "#components/molecules/BarList.svelte"
import { clear, show, text } from "../dash-mount"

/** The dashboard's _Owed by card_ (DD-232): a row a card, a bar to the largest, each opening the card. */
afterEach(clear)

test("draws a bar a row, as long as its share of the largest, and opens a row", () => {
	const onpick = vi.fn()
	const rows = [
		{ key: "7", label: "KTC", amount: "฿800.00", share: 1, group: "blue" as const },
		{ key: "21", label: "SCB", amount: "฿200.00", share: 0.25, group: null },
	]
	const root = show(BarList, { title: "Owed by card", rows, empty: "Nothing.", onpick })
	expect(text(root.querySelector("h2"))).toBe("Owed by card")
	const buttons = [...root.querySelectorAll<HTMLButtonElement>("button")]
	expect(buttons.map(text)).toEqual(["KTC ฿800.00", "SCB ฿200.00"])
	expect(root.querySelectorAll<HTMLElement>(".bar-list__fill")[1]?.style.inlineSize).toBe("25%")
	buttons[1]?.click()
	expect(onpick).toHaveBeenCalledWith("21")
})

test("says so with no rows", () => {
	const root = show(BarList, { title: "Owed by card", rows: [], empty: "Nothing.", onpick: () => {} })
	expect(text(root.querySelector(".dash-empty"))).toBe("Nothing.")
})
