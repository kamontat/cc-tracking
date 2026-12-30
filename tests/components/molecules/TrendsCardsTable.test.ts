import { afterEach, expect, test, vi } from "vitest"

import TrendsCardsTable from "#components/molecules/TrendsCardsTable.svelte"
import { setLocale } from "#lib/i18n/index"
import { clear, show, text } from "../dash-mount"

/** The dashboard's cards table (DD-232): a row a card, its spending, trend, share paid off and what it owes. */
afterEach(() => {
	clear()
	setLocale("en")
})

test("a row a card, its name opening the card", () => {
	const onpick = vi.fn()
	const rows = [
		{
			id: "7",
			name: "KTC",
			group: "G1",
			color: "blue" as const,
			spent: "฿150.00",
			series: [1, 2],
			paidOff: "53%",
			owed: "฿80.00",
		},
	]
	const root = show(TrendsCardsTable, { rows, onpick })
	expect([...root.querySelectorAll("th")].map(text)).toEqual(["Card", "Spent", "By month", "Paid off", "Owed"])
	const cells = [...root.querySelectorAll("tbody td")].map(text)
	expect(cells).toEqual(["KTC G1", "฿150.00", "", "53%", "฿80.00"])
	expect(root.querySelector("tbody svg[data-g='blue']")).not.toBeNull()
	root.querySelector<HTMLButtonElement>("tbody button")?.click()
	expect(onpick).toHaveBeenCalledWith("7")
})
