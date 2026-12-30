import type { TrendsMonth } from "#lib/domain/trends"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test, vi } from "vitest"

import TrendsChart from "#components/molecules/TrendsChart.svelte"
import { setLocale } from "#lib/i18n/index"

/**
 * The _Trends_ tab's charts (DD-232): a pair of bars a month for purchases and payments, or a
 * line of what was owed at each month's end; each month a button named with its figures.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const month = (period: string, purchases: number, payments: number, owed: number): TrendsMonth => ({
	period,
	start: `${period}-01`,
	end: `${period}-28`,
	purchases,
	payments,
	purchaseCount: 1,
	paymentCount: 1,
	owed,
	cards: [],
	lines: [],
})

const months = [month("2025-12", 300_000, 100_000, 200_000), month("2026-01", 100_000, 400_000, -100_000)]

const show = (props: Record<string, unknown> & { kind: "flow" | "owed" }) => {
	const target = document.createElement("div")
	target.className = "page"
	document.body.append(target)
	mounted = mount(TrendsChart, { target, props: { months, onpick: () => {}, ...props } })
	flushSync()
	return target
}

test("the flow chart draws a purchase and a payment bar a month, with a legend", () => {
	const root = show({ kind: "flow" })
	expect(root.querySelector("h2")?.textContent).toBe("Purchases vs payments")
	expect([...root.querySelectorAll(".trend__legend li")].map((li) => li.textContent?.trim())).toEqual([
		"Purchases",
		"Payments",
	])
	const cols = [...root.querySelectorAll<HTMLButtonElement>("button.trend__col")]
	expect(cols.map((c) => c.dataset["period"])).toEqual(["2025-12", "2026-01"])
	expect(cols[0]?.querySelectorAll("i")).toHaveLength(2)
	// The scale tops out at ฿4,000: ฿3,000 is three quarters of the way up.
	expect(cols[0]?.querySelector<HTMLElement>('i[data-series="purchase"]')?.style.blockSize).toBe("75%")
})

test("one series alone takes its own title, no legend, and a dashed rule at its average", () => {
	const root = show({ kind: "flow", shows: ["payment"], average: 250_000 })
	expect(root.querySelector("h2")?.textContent).toBe("Payments by month")
	expect(root.querySelectorAll('i[data-series="purchase"]')).toHaveLength(0)
	expect(root.querySelectorAll('i[data-series="payment"]')).toHaveLength(2)
	expect(root.querySelector(".trend__legend")).toBeNull()
	const average = root.querySelector<HTMLElement>(".trend__average")
	// The payments' scale tops out at ฿4,000: ฿2,500 sits five eighths of the way up.
	expect(average?.style.insetBlockEnd).toBe("62.5%")
	expect(average?.textContent?.trim()).toBe("Average ฿2.5K")
	expect(show({ kind: "flow", shows: ["purchase"] }).querySelector("h2")?.textContent).toBe("Purchases by month")
})

test("each month is a button named with its figures, and opens the month", () => {
	const onpick = vi.fn()
	const root = show({ kind: "owed", onpick, current: "2026-01" })
	const cols = [...root.querySelectorAll<HTMLButtonElement>("button.trend__col")]
	expect(cols[0]?.getAttribute("aria-label")).toBe(
		"December 2025: purchases ฿3,000.00, payments ฿1,000.00, owed ฿2,000.00",
	)
	expect(cols.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true"])
	cols[0]?.click()
	expect(onpick).toHaveBeenCalledWith("2025-12")
})

test("the owed chart draws one line through each month, and takes credit below zero", () => {
	const root = show({ kind: "owed" })
	expect(root.querySelector("h2")?.textContent).toBe("Owed at month end")
	expect(root.querySelector("polyline")?.getAttribute("points")).toBe("0.5,0 1.5,100")
	// The area runs down to the zero rule, a third of the way up.
	expect(root.querySelector("polygon")?.getAttribute("points")).toBe("0.5,66.67 0.5,0 1.5,100 1.5,66.67")
	expect(root.querySelector(".trend__tick[data-zero]")).not.toBeNull()
	expect(root.querySelector(".trend__end b")?.textContent).toBe("-1K")
})

test("names its months along the foot, the year under the first and each January", () => {
	const root = show({ kind: "flow" })
	expect(
		[...root.querySelectorAll(".trend__months li")].map((li) => li.textContent?.replace(/\s+/g, " ").trim()),
	).toEqual(["Dec 2025", "Jan 2026"])
})
