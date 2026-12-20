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
	expect(root.querySelector("h2")?.textContent).toBe("Purchases and payments")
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

test("the flow chart draws only what Shows has", () => {
	const root = show({ kind: "flow", shows: ["payment"] })
	expect(root.querySelectorAll('i[data-series="purchase"]')).toHaveLength(0)
	expect(root.querySelectorAll('i[data-series="payment"]')).toHaveLength(2)
	expect(root.querySelectorAll(".trend__legend li")).toHaveLength(1)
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
	expect(root.querySelector("h2")?.textContent).toBe("Owed across cards")
	expect(root.querySelector("polyline")?.getAttribute("points")).toBe("0.5,0 1.5,100")
	expect(root.querySelector(".trend__tick[data-zero]")).not.toBeNull()
	expect(root.querySelector(".trend__end b")?.textContent).toBe("-1K")
})

test("names its months along the foot, the year under the first and each January", () => {
	const root = show({ kind: "flow" })
	expect(
		[...root.querySelectorAll(".trend__months li")].map((li) => li.textContent?.replace(/\s+/g, " ").trim()),
	).toEqual(["Dec 2025", "Jan 2026"])
})
