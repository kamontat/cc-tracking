import type { FeeProgress } from "#lib/domain/annual-fee"
import type { NeedsItem } from "#lib/domain/home"
import type { Card, CardPayment, FeeRule, LimitGroup, PurchaseList } from "#lib/domain/types"

import { flushSync, mount, unmount } from "svelte"
import { SvelteMap } from "svelte/reactivity"
import { afterEach, expect, test } from "vitest"

import NeedsYou from "#components/organisms/NeedsYou.svelte"
import { setLocale } from "#lib/i18n/index"

/**
 * Home's *Needs you* tab: overdue bills and planned payments, each a row that opens in place, and
 * waiting lists and drafts, each a row that opens the list's panel; every one shown, with no *See
 * more* (the tab has the screen to itself).
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

/** Flushes Svelte's updates and anything they await. */
const settle = async () => {
	for (let i = 0; i < 5; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const card: Card = {
	id: "SCB/K",
	name: "SCB K",
	last4: "1111",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
}

const { limitGroupId: _unused, ...noGroup } = card

const groups: LimitGroup[] = [{ id: "g1", name: "SCB", limit: 1, owner: "RI" }]

const list = (id: string, status: PurchaseList["status"], cards: string[]): PurchaseList => ({
	id,
	date: "2026-10-30",
	status,
	lines: cards.map((cardId) => ({ cardId, amount: 100 })),
})

const items = (): NeedsItem[] => [
	{
		kind: "waiting",
		list: list("w1", "sent", ["A", "B", "C"]),
		total: 39_300_00,
	},
	{
		kind: "overdue",
		card,
		remaining: 41_230_00,
		billed: 41_230_00,
		startDate: "2026-08-19",
		closeDate: "2026-09-30",
		dueDate: "2026-10-15",
		days: 16,
	},
	{
		kind: "draft",
		list: list("d1", "draft", ["KB-S", "KS-K"]),
		total: 5_000_00,
	},
]

interface Shown {
	items?: NeedsItem[]
	cards?: Card[]
	groups?: LimitGroup[]
	today?: string
	current?: string | null
}

/**
 * Mounts the section; `set` changes props afterwards, as Home would on a reload. The props read
 * through a `SvelteMap`, so a change reaches the mounted component. `calls` records each
 * callback's argument.
 */
const show = async (initial: Shown = {}) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	const values = new SvelteMap<string, unknown>(
		Object.entries({ items: [], cards: [], groups, today: "2026-10-31", current: null, ...initial }),
	)
	const calls = {
		marked: [] as CardPayment[],
		deleted: [] as CardPayment[],
		lists: [] as PurchaseList[],
		cards: [] as string[],
		paid: [] as [string, number][],
		confirmed: [] as string[],
		edited: [] as string[],
		exports: 0,
	}
	const props: Record<string, unknown> = {
		onmarkpaid: (p: CardPayment) => calls.marked.push(p),
		ondeletepayment: (p: CardPayment) => calls.deleted.push(p),
		onopenlist: (l: PurchaseList) => calls.lists.push(l),
		onopencard: (id: string) => calls.cards.push(id),
		onpay: (c: Card, amount: number) => calls.paid.push([c.id, amount]),
		onconfirmcard: (id: string) => calls.confirmed.push(id),
		oneditcard: (id: string) => calls.edited.push(id),
		onopenexport: () => {
			calls.exports++
		},
	}
	for (const key of ["items", "cards", "groups", "today", "current"])
		Object.defineProperty(props, key, { get: () => values.get(key) })
	mounted = mount(NeedsYou, { target: document.body, props: props as never })
	await settle()
	return {
		root: document.body as ParentNode,
		calls,
		set: async (changes: Shown) => {
			for (const [key, value] of Object.entries(changes)) values.set(key, value)
			await settle()
		},
	}
}

/** Taps a row's head and waits for the repaint. */
const open = async (head: string) => {
	document.body.querySelector<HTMLElement>(head)?.click()
	await settle()
}

/** Clicks an element and waits for the repaint. */
const click = async (el: Element | null | undefined) => {
	;(el as HTMLElement).click()
	await settle()
}

const text = (root: ParentNode, selector: string) =>
	root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim()

const planned = (date: string): NeedsItem & { kind: "planned" } => ({
	kind: "planned",
	payment: {
		id: "c1",
		cardId: "SCB/K",
		date,
		amount: 5_000_00,
		status: "planned",
	},
	card,
})

const slots = (row: Element) => ({
	title: text(row, ".a-title"),
	subtitle: text(row, ".a-sub"),
	amount: text(row, ".a-hit .amount"),
})

/** Each matching element's text, in order. */
const parts = (root: ParentNode, selector: string) =>
	[...root.querySelectorAll(selector)].map((e) => e.textContent?.trim())

const shownDetails = (root: ParentNode) => root.querySelector<HTMLElement>(".a-details:not([hidden])")

const overdue = (days: number, more: Partial<NeedsItem & { kind: "overdue" }> = {}): NeedsItem => ({
	kind: "overdue",
	card,
	remaining: 100,
	billed: 100,
	startDate: "2026-08-19",
	closeDate: "2026-09-18",
	dueDate: "2026-10-03",
	days,
	...more,
})

test("every row head is one button: a bill or a plan opens in place, a list opens its panel", async () => {
	const { root } = await show({ items: [...items(), planned("2026-11-02")] })
	const heads = [...root.querySelectorAll("[data-item]")]
	expect(heads.map((e) => e.getAttribute("data-item"))).toEqual(["waiting", "overdue", "draft", "planned"])
	for (const head of heads) {
		expect(head.localName).toBe("button")
		expect(head.querySelector("a, button")).toBeNull()
	}
	for (const head of root.querySelectorAll('[data-item="overdue"], [data-item="planned"]')) {
		expect(head.getAttribute("aria-expanded")).toBe("false")
		expect(document.getElementById(head.getAttribute("aria-controls") ?? "")?.hidden).toBe(true)
	}
	for (const head of root.querySelectorAll('[data-item="waiting"], [data-item="draft"]')) {
		expect(head.getAttribute("data-opens")).toBe("panel")
		expect(head.hasAttribute("aria-expanded")).toBe(false)
	}
	expect(root.querySelector("a.a-hit")).toBeNull()
})

test("rows keep their ids and details ids", async () => {
	const { root } = await show({ items: [...items(), planned("2026-11-02")] })
	expect([...root.querySelectorAll("[data-row]")].map((e) => e.getAttribute("data-row"))).toEqual([
		"list:w1",
		"due:SCB/K",
		"list:d1",
		"plan:SCB/K:c1",
	])
	expect(root.querySelector('[data-item="overdue"]')?.getAttribute("aria-controls")).toBe("cc-needs-you-due:SCB/K")
	expect(root.querySelector("#needs-list.row-panel")).not.toBeNull()
})

test("each kind fills the row's title and subtitle, with the amount on the right and no badge or button", async () => {
	const { root } = await show({
		items: [...items(), planned("2026-11-02")],
		cards: [
			{ ...card, id: "KB-S", name: "KBank S" },
			{ ...noGroup, id: "KS-K", name: "KBank K" },
		],
	})
	const [waiting, over, draft, plan] = [...root.querySelectorAll(".a-row")] as Element[]
	expect(slots(waiting as Element)).toEqual({
		title: "Waiting on list for 30 Oct 2026",
		subtitle: "c-[A], c-[B], c-[C]",
		amount: "−฿3.00",
	})
	expect(slots(over as Element)).toEqual({
		title: "Overdue: SCB K (RI)",
		subtitle: "for 16 days",
		amount: "฿41,230.00",
	})
	expect(slots(draft as Element)).toEqual({
		title: "Draft list for 30 Oct 2026",
		subtitle: "KBank S (RI), KBank K",
		amount: "−฿2.00",
	})
	expect(slots(plan as Element)).toEqual({
		title: "Planned: pay SCB K (RI)",
		subtitle: "02 Nov 2026 · in 2 days",
		amount: "+฿5,000.00",
	})
	expect(root.querySelector(".a-hit button, .a-hit a")).toBeNull()
	// The icon says the kind; no card chip besides (DD-106).
	for (const row of root.querySelectorAll("[data-item]")) {
		expect(row.querySelector(".a-ic .icon")).not.toBeNull()
		expect(row.querySelector(".mini")).toBeNull()
	}
	expect(root.querySelector('.a-ic[data-kind="draft"]')?.innerHTML).toBeTruthy()
})

test("more than three cards read as a count", async () => {
	const { root } = await show({
		items: [{ kind: "waiting", list: list("w1", "sent", ["A", "B", "C", "D"]), total: 400 }],
	})
	expect(text(root, ".a-sub")).toBe("4 cards")
})

test("the heading counts", async () => {
	expect(text((await show({ items: items().slice(0, 1) })).root, "h2")).toBe("1 thing needs you")
	const { root } = await show({ items: items() })
	// Under the page's title (Home) and its tabs, so a second-level heading.
	expect(root.querySelector("h1")).toBeNull()
	expect(text(root, "h2")).toBe("3 things need you")
	expect(root.querySelector("h2")?.getAttribute("data-refocus")).toBe("needs")
	expect(root.querySelector("h2")?.getAttribute("tabindex")).toBe("-1")
})

test("a quiet day is all caught up", async () => {
	const { root } = await show({ items: [] })
	expect(text(root, "h2")).toBe("All caught up")
	expect(root.querySelector("h2")?.getAttribute("data-refocus")).toBe("needs")
	expect(root.querySelector("[data-item]")).toBeNull()
	expect(root.querySelector('p.note[data-tone="ok"]')).not.toBeNull()
})

test("reads in Thai", async () => {
	setLocale("th")
	const { root } = await show({ items: items() })
	expect(text(root, "h2")).toBe("มี 3 เรื่องรอคุณ")
	expect(text(root, '[data-item="waiting"] .a-title')).toBe("รอคำตอบรายการรูดบัตรวันที่ 30 ต.ค. 2026")
	expect(root.querySelector(".a-badge, .tag")).toBeNull()
	expect(text(root, '[data-item="overdue"] .a-title')).toBe("เลยกำหนด: SCB K (RI)")
	expect(text(root, '[data-item="overdue"] .a-sub')).toBe("เป็นเวลา 16 วัน")
})

test("a language switch repaints the rows", async () => {
	const { root } = await show({ items: items() })
	setLocale("th")
	await settle()
	expect(text(root, "h2")).toBe("มี 3 เรื่องรอคุณ")
	expect(text(root, '[data-item="overdue"] .a-title')).toBe("เลยกำหนด: SCB K (RI)")
})

test("the overdue amount carries the danger tone, with its words", async () => {
	const { root } = await show({ items: [overdue(1, { closeDate: "2026-10-15", dueDate: "2026-10-30" })] })
	const amount = root.querySelector('[data-item="overdue"]')?.closest(".a-row")?.querySelector(".amount")
	expect(amount?.classList.contains("danger")).toBe(true)
	expect(text(root, '[data-item="overdue"] .a-title')).toContain("Overdue")
})

test("one day overdue reads in the singular", async () => {
	const { root } = await show({ items: [overdue(1, { closeDate: "2026-10-15", dueDate: "2026-10-30" })] })
	expect(text(root, '[data-item="overdue"] .a-title')).toBe("Overdue: SCB K (RI)")
	expect(text(root, '[data-item="overdue"] .a-sub')).toBe("for 1 day")
})

test("a list's row opens its panel; the open list's row is marked", async () => {
	const waiting = list("w1", "sent", ["A"])
	const draft = list("d1", "draft", ["A"])
	const { root, calls, set } = await show({
		items: [
			{ kind: "waiting", list: waiting, total: 100 },
			{ kind: "draft", list: draft, total: 100 },
		],
	})
	await open('[data-item="draft"]')
	await open('[data-item="waiting"]')
	expect(calls.lists).toEqual([draft, waiting])
	expect(root.querySelector(".a-details")).toBeNull()
	await set({ current: "d1" })
	expect(root.querySelector('[data-item="draft"]')?.getAttribute("aria-current")).toBe("true")
	expect(root.querySelector('[data-item="waiting"]')?.hasAttribute("aria-current")).toBe(false)
})

test("a planned payment says how far off it is after its date, and a past plan how long ago", async () => {
	const row = async (date: string) => {
		const { root } = await show({ items: [planned(date)] })
		return [text(root, ".a-title"), text(root, ".a-sub")]
	}
	expect(await row("2026-10-31")).toEqual(["Planned: pay SCB K (RI)", "31 Oct 2026 · today"])
	expect((await row("2026-11-01"))[1]).toBe("01 Nov 2026 · tomorrow")
	expect((await row("2026-11-03"))[1]).toBe("03 Nov 2026 · in 3 days")
	expect((await row("2026-10-30"))[1]).toBe("30 Oct 2026 · 1 day ago")
	expect((await row("2026-10-28"))[1]).toBe("28 Oct 2026 · 3 days ago")
	setLocale("th")
	expect((await row("2026-10-30"))[0]).toBe("วางแผนไว้: ชำระ SCB K (RI)")
})

const many = (count: number): NeedsItem[] =>
	Array.from({ length: count }, (_, i) => ({
		kind: "waiting" as const,
		list: list(`w${i}`, "sent", ["A"]),
		total: 100,
	}))

const shown = (root: ParentNode) => [...root.querySelectorAll("[data-row]")].map((e) => e.getAttribute("data-row"))

test("every thing shows, in order, with no See more", async () => {
	const { root } = await show({ items: many(8) })
	expect(text(root, "h2")).toBe("8 things need you")
	expect(shown(root)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => `list:w${i}`))
	expect(root.querySelector('[data-action="more"]')).toBeNull()
})

test("opening one row closes the other; a second tap closes it", async () => {
	const { root } = await show({ items: [...items(), planned("2026-11-02")] })
	await open('[data-item="planned"]')
	expect(root.querySelector('[data-item="planned"]')?.getAttribute("aria-expanded")).toBe("true")
	await open('[data-item="overdue"]')
	expect(
		[...root.querySelectorAll('[data-item="overdue"], [data-item="planned"]')].map((e) =>
			e.getAttribute("aria-expanded"),
		),
	).toEqual(["true", "false"])
	expect(root.querySelectorAll(".a-details:not([hidden])")).toHaveLength(1)
	await open('[data-item="overdue"]')
	expect(root.querySelector(".a-details:not([hidden])")).toBeNull()
})

test("an opened overdue bill draws its billing cycle in red to today, says what is left, and offers Pay the amount and Open card", async () => {
	const { root, calls } = await show({ items: [overdue(28, { remaining: 41_230_00, billed: 50_000_00 })] })
	await open('[data-item="overdue"]')
	const details = shownDetails(root) as HTMLElement
	const line = details.querySelector<HTMLElement>(".a-cycle")
	expect(line?.getAttribute("role")).toBe("img")
	expect(line?.getAttribute("aria-label")).toBe("Closed 18 Sep, due 3 Oct (28 days late), today 31 Oct")
	expect(
		[...(line?.querySelectorAll<HTMLElement>(".a-mk") ?? [])].map((m) => [
			m.dataset["mark"],
			m.textContent?.trim(),
			m.hasAttribute("data-late"),
		]),
	).toEqual([
		["closed", "Closed 18 Sep", false],
		["due", "Due 3 Oct", true],
		["now", "Today", false],
	])
	// The line runs from the statement's start to a few days past today, so today sits inside.
	const now = line?.querySelector<HTMLElement>('.a-mk[data-mark="now"]')
	const fill = line?.querySelector<HTMLElement>(".a-fill")
	expect(fill?.hasAttribute("data-late")).toBe(true)
	expect(fill?.style.getPropertyValue("inline-size")).toBe(now?.style.getPropertyValue("inset-inline-start") as string)
	expect(text(details, ".a-say")).toBe("฿41,230.00 left of ฿50,000.00 billed, 28 days late")
	expect(parts(details, ".a-say .a-money")).toEqual(["฿41,230.00", "฿50,000.00"])
	// Both open the card's panel over Home: Pay straight on its pay form, the amount left filled in.
	const buttons = [...details.querySelectorAll(".a-btns > *")]
	expect(buttons.map((e) => [e.localName, e.getAttribute("type"), e.getAttribute("data-variant")])).toEqual([
		["button", "button", null],
		["button", "button", "quiet"],
	])
	expect(buttons.map((e) => e.textContent?.trim())).toEqual(["Pay ฿41,230.00", "Open card"])
	expect(buttons.map((e) => e.getAttribute("data-action"))).toEqual(["pay", "open-card"])
	await click(buttons[0])
	await click(buttons[1])
	expect(calls.paid).toEqual([["SCB/K", 41_230_00]])
	expect(calls.cards).toEqual(["SCB/K"])
	// One wrapper of buttons, not one inside another.
	expect(details.querySelector(".a-btns .a-btns")).toBeNull()
})

test("a bill one day late says so in the singular", async () => {
	const { root } = await show({
		items: [overdue(1, { startDate: "2026-09-19", closeDate: "2026-10-18", dueDate: "2026-10-30" })],
	})
	await open('[data-item="overdue"]')
	expect(text(shownDetails(root) as HTMLElement, ".a-say")).toBe("฿1.00 left of ฿1.00 billed, 1 day late")
})

test("an opened planned payment shows its note; Paid calls onmarkpaid", async () => {
	const item = planned("2026-11-02")
	item.payment.note = "rent"
	const { root, calls } = await show({ items: [item] })
	await open('[data-item="planned"]')
	const details = shownDetails(root) as HTMLElement
	expect(text(details, ".a-say")).toBe("Planned for 2 Nov. rent")
	expect(details.querySelector(".a-cycle, .a-parts")).toBeNull()
	const buttons = [...details.querySelectorAll(".a-btns button")]
	expect(buttons.map((b) => [b.getAttribute("data-action"), b.getAttribute("data-variant")])).toEqual([
		["mark-paid", "quiet"],
		["delete", "danger"],
	])
	await click(buttons[0])
	expect(calls.marked).toEqual([item.payment])
})

test("a planned payment's Delete asks first: Delete and Cancel, and only the second Delete calls back", async () => {
	const item = planned("2026-11-02")
	const { root, calls } = await show({ items: [item] })
	await open('[data-item="planned"]')
	await click(root.querySelector("[data-action=delete]"))
	expect(calls.deleted).toEqual([])
	const asked = [...(shownDetails(root) as HTMLElement).querySelectorAll(".a-btns button")]
	expect(asked.map((b) => b.getAttribute("data-action"))).toEqual(["confirm-delete", "cancel-delete"])
	expect(document.activeElement?.getAttribute("data-action")).toBe("confirm-delete")
	expect(asked[0]?.getAttribute("aria-label")).toBe("Delete ฿5,000.00 to SCB K?")
	await click(asked[1])
	expect(calls.deleted).toEqual([])
	expect(document.activeElement?.getAttribute("data-action")).toBe("delete")
	await click(root.querySelector("[data-action=delete]"))
	await click(root.querySelector("[data-action=confirm-delete]"))
	expect(calls.deleted).toEqual([item.payment])
})

test("the open row and a half-done swap survive a repaint; a row that goes is forgotten", async () => {
	const item = planned("2026-11-02")
	const { root, set } = await show({ items: [...items(), item] })
	await open('[data-item="planned"]')
	await click(root.querySelector("[data-action=delete]"))
	await set({ items: [...items(), item] })
	expect(root.querySelector('[data-item="planned"]')?.getAttribute("aria-expanded")).toBe("true")
	expect(root.querySelector("[data-action=confirm-delete]")).not.toBeNull()
	await set({ items: items() })
	await set({ items: [...items(), item] })
	expect(root.querySelector('[data-item="planned"]')?.getAttribute("aria-expanded")).toBe("false")
})

test("opened rows read in Thai", async () => {
	setLocale("th")
	const { root } = await show({ items: [overdue(28)] })
	await open('[data-item="overdue"]')
	const due = shownDetails(root) as HTMLElement
	expect(parts(due, ".a-btns > *")).toEqual(["ชำระ ฿1.00", "เปิดบัตร"])
	expect(text(due, ".a-say")).toBe("เหลือ ฿1.00 จากยอด ฿1.00 เลยกำหนดมา 28 วัน")
	expect(parts(due, ".a-mk")).toEqual(["สรุปยอดแล้ว 18 ก.ย.", "ครบกำหนด 3 ต.ค.", "วันนี้"])
})

test("a half-done swap ends when its row closes, when another opens, or when its row goes", async () => {
	const item = planned("2026-11-02")
	const { root, set } = await show({ items: [...items(), item] })
	const ask = async () => {
		await click(root.querySelector(".a-details:not([hidden]) [data-action=delete]"))
		expect(root.querySelector("[data-action=confirm-delete]")).not.toBeNull()
	}
	await open('[data-item="planned"]')
	await ask()
	await open('[data-item="planned"]')
	await open('[data-item="planned"]')
	expect(root.querySelector("[data-action=confirm-delete]")).toBeNull()
	await ask()
	await open('[data-item="overdue"]')
	await open('[data-item="planned"]')
	expect(root.querySelector("[data-action=confirm-delete]")).toBeNull()
	await ask()
	await set({ items: items() })
	await set({ items: [...items(), item] })
	await open('[data-item="planned"]')
	expect(root.querySelector("[data-action=confirm-delete]")).toBeNull()
})

test("a Needs you plan says its note once, in its details", async () => {
	const item = planned("2026-11-02")
	const noted = { ...item, payment: { ...item.payment, note: "Salary day" } }
	const { root } = await show({ items: [noted] })
	await open('[data-item="planned"]')
	const row = root.querySelector("[data-row]")?.textContent ?? ""
	expect(row.split("Salary day").length - 1).toBe(1)
	expect(root.querySelector(".a-details:not([hidden]) .a-say")?.textContent).toContain("Salary day")
})

test("an opened overdue bill's line is fitted by measuring its labels", async () => {
	const real = HTMLElement.prototype.getBoundingClientRect
	// Every label laid out on top of the others: only Due keeps its words.
	HTMLElement.prototype.getBoundingClientRect = function () {
		return this.classList.contains("a-lbl") ? ({ left: 0, right: 100, width: 100 } as DOMRect) : real.call(this)
	}
	try {
		const { root } = await show({ items: [overdue(28)] })
		await open('[data-item="overdue"]')
		expect(
			[...(shownDetails(root)?.querySelectorAll<HTMLElement>(".a-mk") ?? [])].map((m) => [
				m.dataset["mark"],
				m.hasAttribute("data-quiet"),
			]),
		).toEqual([
			["closed", true],
			["due", false],
			["now", false],
		])
	} finally {
		HTMLElement.prototype.getBoundingClientRect = real
	}
})

test("a draft with no amounts yet totals ฿0.00 with no sign", async () => {
	const blank = { ...list("d1", "draft", ["A"]), lines: [{ cardId: "A", amount: 0 }] }
	const { root } = await show({ items: [{ kind: "draft", list: blank, total: 0 }] })
	expect(text(root, '[data-row="list:d1"] .a-hit .amount')).toBe("฿0.00")
})

const RULES: FeeRule[] = [
	{ goal: "times", target: 12 },
	{ goal: "spend", target: 100_000_00 },
	{ goal: "spend", target: 1_000_00, shopId: "s1" },
]

/** A fee row's item: a 5,000 baht fee billed in December, its year ending 30 Nov, 30 days off. */
const feeItem = (more: Partial<FeeProgress> = {}, onCard: Card = card): NeedsItem => ({
	kind: "fee",
	card: onCard,
	progress: {
		fee: { amount: 5_000_00, month: 12, waive: { rules: RULES, match: "all" } },
		year: { billMonth: "2026-12", from: "2025-12-01", to: "2026-11-30", billing: false },
		daysLeft: 30,
		rules: [
			{ rule: RULES[0] as FeeRule, count: 3, total: 3_000_00, done: 3, met: false },
			{ rule: RULES[1] as FeeRule, count: 4, total: 40_000_00, done: 40_000_00, met: false },
			{ rule: RULES[2] as FeeRule, count: 0, total: 0, done: 0, met: false, shop: "Central" },
		],
		waivable: true,
		met: false,
		...more,
	},
})

test("an annual fee to waive names the card with its holder, the fee and the days left, and what is missing", async () => {
	const { root } = await show({ items: [feeItem()] })
	const row = root.querySelector('[data-row="fee:SCB/K"]')
	if (!row) throw new Error("no fee row")
	expect(text(row, ".a-title")).toBe("SCB K (RI): ฿5,000.00 fee, 30 days left")
	expect(text(row, ".a-sub")).toBe(
		"Used 3 of 12 times · Spent ฿40,000.00 of ฿100,000.00 · Spent ฿0.00 of ฿1,000.00 · at Central",
	)
	expect(row.querySelector(".a-ic")?.getAttribute("data-kind")).toBe("fee")
	expect(text(root, "h2")).toBe("1 thing needs you")
})

test("a fee row lists only the rules not met yet", async () => {
	const { root } = await show({
		items: [
			feeItem({
				rules: [
					{ rule: RULES[0] as FeeRule, count: 12, total: 12_000_00, done: 12, met: true },
					{ rule: RULES[2] as FeeRule, count: 1, total: 500_00, done: 500_00, met: false, shop: "Central" },
				],
			}),
		],
	})
	expect(text(root, '[data-row="fee:SCB/K"] .a-sub')).toBe("Spent ฿500.00 of ฿1,000.00 · at Central")
})

test("a fee billed this month, unmet, says it is charged", async () => {
	const { root } = await show({
		items: [
			feeItem({ daysLeft: 0, year: { billMonth: "2026-10", from: "2025-10-01", to: "2026-09-30", billing: true } }),
		],
	})
	expect(text(root, '[data-row="fee:SCB/K"] .a-title')).toBe("SCB K (RI): ฿5,000.00 fee charged this month")
	expect(text(root, '[data-row="fee:SCB/K"] .a-sub')).toBe("Open the card to log it as a purchase")
})

test("a fee row opens the card's panel", async () => {
	const { root, calls } = await show({ items: [feeItem()] })
	const head = root.querySelector('[data-row="fee:SCB/K"] .a-hit')
	expect(head?.getAttribute("data-opens")).toBe("panel")
	await click(head)
	expect(calls.cards).toEqual(["SCB/K"])
})

test("a fee row is in the heading's count, in Thai too", async () => {
	setLocale("th")
	const { root } = await show({ items: [...items(), feeItem()] })
	expect(root.querySelectorAll("[data-row]")).toHaveLength(4)
	expect(text(root, '[data-row="fee:SCB/K"] .a-title')).toContain("เหลือ 30 วัน")
	expect(text(root, '[data-row="fee:SCB/K"] .a-sub')).toContain("ใช้ไป 3 จาก 12 ครั้ง")
})

/** A card last saved on 2 Aug 2026, 90 days before 31 Oct (DD-259). */
const staleItem = (days = 90): NeedsItem => ({ kind: "stale", card, updated: "2026-08-02", days })

test("a card not updated for a while names the card with its holder, the day it was saved and the days", async () => {
	const { root } = await show({ items: [staleItem()] })
	const row = root.querySelector('[data-row="stale:SCB/K"]')
	if (!row) throw new Error("no stale row")
	expect(text(row, ".a-title")).toBe("Check SCB K (RI) is still up to date")
	expect(text(row, ".a-sub")).toBe("Last updated 02 Aug 2026")
	expect(text(row, ".amount")).toBe("90 days")
	expect(row.querySelector(".a-ic")?.getAttribute("data-kind")).toBe("stale")
})

test("a stale card's row opens in place: Still up to date confirms the card, Edit card opens its form", async () => {
	const { root, calls } = await show({ items: [staleItem()] })
	await open('[data-row="stale:SCB/K"] .a-hit')
	const row = root.querySelector('[data-row="stale:SCB/K"]')
	expect(text(row ?? root, ".a-say")).toBe(
		"Its billing cycle, limit group or annual fee may have changed at the bank since then.",
	)
	await click(row?.querySelector('[data-action="confirm-card"]'))
	expect(calls.confirmed).toEqual(["SCB/K"])
	await click(row?.querySelector('[data-action="edit-card"]'))
	expect(calls.edited).toEqual(["SCB/K"])
	expect(row?.querySelector('[data-action="edit-card"]')?.getAttribute("data-variant")).toBe("quiet")
})

test("a stale card's row reads in Thai", async () => {
	setLocale("th")
	const { root } = await show({ items: [staleItem(120)] })
	expect(text(root, '[data-row="stale:SCB/K"] .a-title')).toBe("ตรวจว่า SCB K (RI) ยังเป็นข้อมูลล่าสุด")
	expect(text(root, '[data-row="stale:SCB/K"] .amount')).toBe("120 วัน")
})

const backup = (days: number | null, step: 7 | 14 | 30, lastExport: string | null = "2026-10-17"): NeedsItem => ({
	kind: "backup",
	lastExport,
	days,
	step,
})

test("an export 7, 14 or 30 days old says how long, with the day of the last copy (DD-258)", async () => {
	const { root, set } = await show({ items: [backup(9, 7, "2026-10-22")] })
	const row = '[data-row="backup"]'
	expect(text(root, `${row} .a-title`)).toBe("No copy exported for over a week")
	expect(text(root, `${row} .a-sub`)).toBe("Last copy 22 Oct 2026. Export one in Settings")
	expect(text(root, `${row} .a-hit .amount`)).toBe("9 days")
	expect(root.querySelector(`${row} .a-ic`)?.getAttribute("data-kind")).toBe("backup")
	await set({ items: [backup(14, 14)] })
	expect(text(root, `${row} .a-title`)).toBe("No copy exported for over 2 weeks")
	await set({ items: [backup(45, 30)] })
	expect(text(root, `${row} .a-title`)).toBe("No copy exported for over a month")
	setLocale("th")
	await settle()
	expect(text(root, `${row} .a-title`)).toBe("ไม่ได้ส่งออกสำเนามากว่าหนึ่งเดือน")
	expect(text(root, `${row} .a-hit .amount`)).toBe("45 วัน")
})

test("never exported says so", async () => {
	const { root } = await show({ items: [backup(null, 30, null)] })
	expect(text(root, '[data-row="backup"] .a-title')).toBe("No copy exported yet")
	expect(text(root, '[data-row="backup"] .a-sub')).toBe(
		"Your data lives only in this browser. Export a copy in Settings",
	)
	expect(text(root, '[data-row="backup"] .a-hit .amount')).toBe("Never")
})

test("the export row opens Settings' Export a copy", async () => {
	const { root, calls } = await show({ items: [backup(14, 14)] })
	const head = root.querySelector('[data-row="backup"] .a-hit')
	expect(head?.getAttribute("data-opens")).toBe("panel")
	await click(head)
	expect(calls.exports).toBe(1)
})
