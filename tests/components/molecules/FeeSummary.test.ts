import type { FeeProgress } from "#lib/domain/annual-fee"
import type { Card, Purchase } from "#lib/domain/types"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import FeeSummary from "#components/molecules/FeeSummary.svelte"
import { feeProgress } from "#lib/domain/annual-fee"
import { setLocale } from "#lib/i18n/index"

/**
 * A card's annual fee summed up (DD-235): the amount and bill month with a state tag, the fee
 * year, and while it can be waived a row per condition with its progress.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const flat = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""
const $ = <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector)

const card = (annualFee: Card["annualFee"]): Card => ({
	id: "12.3",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
	...(annualFee ? { annualFee } : {}),
})

const buy = (id: string, date: string, amount: number, merchant?: string): Purchase => ({
	id,
	cardId: "12.3",
	date,
	amount,
	note: "",
	...(merchant ? { merchant } : {}),
})

const progressOf = (annualFee: Card["annualFee"], purchases: Purchase[], today: string): FeeProgress => {
	const progress = feeProgress(card(annualFee), purchases, today)
	if (!progress) throw new Error("no fee")
	return progress
}

const show = (progress: FeeProgress, today = "2026-12-20") => {
	mounted = mount(FeeSummary, { target: document.body, props: { progress, today } })
	flushSync()
}

test("a fee that can't be waived: the amount and month, a muted tag, the year, and no conditions", () => {
	show(progressOf({ amount: 150_000, month: 3 }, [], "2026-12-20"))
	expect(flat($(".fee-summary__billed"))).toBe("฿1,500.00, billed in March")
	const tag = $("[data-fee-state]")
	expect(tag?.getAttribute("data-fee-state")).toBe("fixed")
	expect(flat(tag)).toBe("Can't be waived")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Mar 2026 – 28 Feb 2027")
	expect($(".row-panel")).toBeNull()
	expect($("[data-condition]")).toBeNull()
})

test("a pending waiver: days left, every condition's row with its tag and bar, and the match line", () => {
	const fee = {
		amount: 200_000,
		month: 3,
		waive: { times: 12, spend: 5_000_000, merchants: ["Lazada", "Shopee"], match: "all" as const },
	}
	const purchases = [buy("a", "2026-04-02", 1_000_000, "shopee"), buy("b", "2026-05-02", 500_000)]
	show(progressOf(fee, purchases, "2026-12-20"))
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("pending")
	expect(flat($("[data-fee-state]"))).toBe("Not waived yet")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Mar 2026 – 28 Feb 2027 · 70 days left")
	expect(flat($(".fee-summary__match"))).toBe("Needs all of these")
	expect($(".row-panel")).not.toBeNull()

	const times = $('[data-condition="times"]')
	expect(flat(times?.querySelector(".fee-summary__what"))).toBe("Used 2 of 12 times")
	expect(times?.querySelector("[data-met]")?.getAttribute("data-met")).toBe("false")
	expect(flat(times?.querySelector("[data-met]"))).toBe("Not yet")
	const bar = times?.querySelector<HTMLElement>(".fee-summary__bar")
	expect(bar?.getAttribute("role")).toBe("presentation")
	expect(bar?.querySelector<HTMLElement>("span")?.style.inlineSize).toBe("16.666666666666664%")

	const spend = $('[data-condition="spend"]')
	expect(flat(spend?.querySelector(".fee-summary__what"))).toBe("Spent ฿15,000.00 of ฿50,000.00")
	expect(spend?.querySelector<HTMLElement>(".fee-summary__bar span")?.style.inlineSize).toBe("30%")

	const merchants = $('[data-condition="merchants"]')
	expect(flat(merchants?.querySelector(".fee-summary__what"))).toBe("Used at Shopee")
	expect(merchants?.querySelector("[data-met]")?.getAttribute("data-met")).toBe("true")
	expect(flat(merchants?.querySelector("[data-met]"))).toBe("Met")
	expect(merchants?.querySelector(".fee-summary__bar")).toBeNull()
})

test("a met waiver: the met tag, a full bar clamped at 100%, no days left, and no match line for one condition", () => {
	const fee = { amount: 100_000, month: 3, waive: { times: 1, match: "any" as const } }
	show(progressOf(fee, [buy("a", "2026-04-02", 100), buy("b", "2026-04-03", 100)], "2026-12-20"))
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("met")
	expect(flat($("[data-fee-state]"))).toBe("Waived this year")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Mar 2026 – 28 Feb 2027")
	expect($(".fee-summary__match")).toBeNull()
	expect($<HTMLElement>('[data-condition="times"] .fee-summary__bar span')?.style.inlineSize).toBe("100%")
})

test("an unmet waiver in its bill month says the fee is charged, and lists the shops still to use", () => {
	const fee = { amount: 100_000, month: 12, waive: { merchants: ["Lazada", "Shopee"], match: "any" as const } }
	show(progressOf(fee, [], "2026-12-20"))
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("charged")
	expect(flat($("[data-fee-state]"))).toBe("Charged this month")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Dec 2025 – 30 Nov 2026")
	expect(flat($('[data-condition="merchants"] .fee-summary__what'))).toBe("Not used at Lazada, Shopee yet")
})

test("follows a switch to Thai", () => {
	show(progressOf({ amount: 150_000, month: 3 }, [], "2026-12-20"))
	setLocale("th")
	flushSync()
	expect(flat($("[data-fee-state]"))).toBe("ยกเว้นไม่ได้")
	expect(flat($(".fee-summary__billed"))).toContain("มีนาคม")
})
