import type { FeeProgress } from "#lib/domain/annual-fee"
import type { Card, Purchase } from "#lib/domain/types"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import FeeSummary from "#components/molecules/FeeSummary.svelte"
import { feeProgress } from "#lib/domain/annual-fee"
import { setLocale } from "#lib/i18n/index"

/**
 * A card's annual fee summed up (DD-237): the amount and bill month with a state tag, the fee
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
	shops: [
		{ id: "s1", name: "Shopee" },
		{ id: "s2", name: "Lazada" },
	],
})

const buy = (id: string, date: string, amount: number, shopId?: string): Purchase => ({
	id,
	cardId: "12.3",
	date,
	amount,
	note: "",
	...(shopId ? { shopId } : {}),
})

const progressOf = (annualFee: Card["annualFee"], purchases: Purchase[], today: string): FeeProgress => {
	const progress = feeProgress(card(annualFee), purchases, today)
	if (!progress) throw new Error("no fee")
	return progress
}

const show = (progress: FeeProgress, today = "2026-12-20", onlog?: () => void) => {
	mounted = mount(FeeSummary, { target: document.body, props: { progress, today, ...(onlog ? { onlog } : {}) } })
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
	expect($("[data-rule]")).toBeNull()
})

test("a pending waiver: days left, a row per rule with its tag and bar, and the match line", () => {
	const fee = {
		amount: 200_000,
		month: 3,
		waive: {
			rules: [
				{ goal: "times" as const, target: 12 },
				{ goal: "spend" as const, target: 5_000_000 },
				{ goal: "spend" as const, target: 500_000, shopId: "s1", minEach: 100_000 },
			],
			match: "all" as const,
		},
	}
	const purchases = [buy("a", "2026-04-02", 1_000_000, "s1"), buy("b", "2026-05-02", 500_000)]
	show(progressOf(fee, purchases, "2026-12-20"))
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("pending")
	expect(flat($("[data-fee-state]"))).toBe("Not waived yet")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Mar 2026 – 28 Feb 2027 · 70 days left")
	expect(flat($(".fee-summary__match"))).toBe("Needs all of these")
	expect($(".row-panel")).not.toBeNull()

	const times = $('[data-rule="0"]')
	expect(times?.getAttribute("data-goal")).toBe("times")
	expect(flat(times?.querySelector(".fee-summary__what"))).toBe("Used 2 of 12 times")
	expect(times?.querySelector("[data-met]")?.getAttribute("data-met")).toBe("false")
	expect(flat(times?.querySelector("[data-met]"))).toBe("Not yet")
	const bar = times?.querySelector<HTMLElement>(".fee-summary__bar")
	expect(bar?.getAttribute("role")).toBe("presentation")
	expect(bar?.querySelector<HTMLElement>("span")?.style.inlineSize).toBe("16.666666666666664%")

	const spend = $('[data-rule="1"]')
	expect(flat(spend?.querySelector(".fee-summary__what"))).toBe("Spent ฿15,000.00 of ฿50,000.00")
	expect(spend?.querySelector<HTMLElement>(".fee-summary__bar span")?.style.inlineSize).toBe("30%")

	const shop = $('[data-rule="2"]')
	expect(flat(shop?.querySelector(".fee-summary__what"))).toBe(
		"Spent ฿10,000.00 of ฿5,000.00 · at Shopee · each ฿1,000.00 or more",
	)
	expect(shop?.querySelector("[data-met]")?.getAttribute("data-met")).toBe("true")
	expect(flat(shop?.querySelector("[data-met]"))).toBe("Met")
	expect(shop?.querySelector<HTMLElement>(".fee-summary__bar span")?.style.inlineSize).toBe("100%")
})

test("a met waiver: the met tag, no days left, and no match line for one rule", () => {
	const fee = {
		amount: 100_000,
		month: 3,
		waive: { rules: [{ goal: "times" as const, target: 1 }], match: "any" as const },
	}
	show(progressOf(fee, [buy("a", "2026-04-02", 100), buy("b", "2026-04-03", 100)], "2026-12-20"))
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("met")
	expect(flat($("[data-fee-state]"))).toBe("Waived this year")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Mar 2026 – 28 Feb 2027")
	expect($(".fee-summary__match")).toBeNull()
	expect($<HTMLElement>('[data-rule="0"] .fee-summary__bar span')?.style.inlineSize).toBe("100%")
})

test("an unmet waiver in its bill month says the fee is charged", () => {
	const fee = {
		amount: 100_000,
		month: 12,
		waive: { rules: [{ goal: "times" as const, target: 10, shopId: "s2" }], match: "any" as const },
	}
	show(progressOf(fee, [], "2026-12-20"))
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("charged")
	expect(flat($("[data-fee-state]"))).toBe("Charged this month")
	expect(flat($(".fee-summary__year"))).toBe("Counts 01 Dec 2025 – 30 Nov 2026")
	expect(flat($('[data-rule="0"] .fee-summary__what'))).toBe("Used 0 of 10 times · at Lazada")
})

test("in its bill month an unwaived fee offers Log the fee; once logged it says when (DD-242)", () => {
	let logs = 0
	const fixed = { amount: 100_000, month: 12 }
	show(progressOf(fixed, [], "2026-12-20"), "2026-12-20", () => logs++)
	expect($("[data-fee-state]")?.getAttribute("data-fee-state")).toBe("charged")
	expect(flat($(".fee-summary__log"))).toBe(
		"Charged this month? Log it as a purchase so it counts in your statement. Log the fee",
	)
	$<HTMLButtonElement>('[data-action="log-fee"]')?.click()
	expect(logs).toBe(1)
	if (mounted) unmount(mounted)
	const logged = { ...buy("f", "2026-12-02", 100_000), annualFee: true as const }
	show(progressOf(fixed, [logged], "2026-12-20"), "2026-12-20", () => logs++)
	expect($('[data-action="log-fee"]')).toBeNull()
	expect(flat($("[data-fee-logged]"))).toBe("Logged as a purchase on 02 Dec 2026.")
})

test("no Log the fee outside the bill month, or without a handler", () => {
	show(progressOf({ amount: 100_000, month: 12 }, [], "2026-11-20"), "2026-11-20", () => {})
	expect($('[data-action="log-fee"]')).toBeNull()
	if (mounted) unmount(mounted)
	show(progressOf({ amount: 100_000, month: 12 }, [], "2026-12-20"))
	expect($('[data-action="log-fee"]')).toBeNull()
})

test("follows a switch to Thai", () => {
	show(progressOf({ amount: 150_000, month: 3 }, [], "2026-12-20"))
	setLocale("th")
	flushSync()
	expect(flat($("[data-fee-state]"))).toBe("ยกเว้นไม่ได้")
	expect(flat($(".fee-summary__billed"))).toContain("มีนาคม")
})
