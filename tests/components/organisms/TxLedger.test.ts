import type { Card, CardLedger, CardPayment, LimitGroup, Purchase, PurchaseList } from "#lib/domain/types"
import type { Upcoming } from "#lib/ui/ledger-drawer"

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { flushSync, mount, unmount } from "svelte"
import { SvelteMap } from "svelte/reactivity"
import { afterEach, expect, test } from "vitest"

import TxLedger from "#components/organisms/TxLedger.svelte"
import { cardLedger } from "#lib/domain/ledger"
import { byDay, groupEntries, type LedgerSection, type TxEntry } from "#lib/domain/transactions"
import { setLocale } from "#lib/i18n/index"

/**
 * The Transactions ledger: Upcoming, then day-grouped or flat rows that open in place, one at a
 * time, and Show more.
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

const card = (id: string, archived = false): Card => ({
	id,
	name: `Card ${id}`,
	last4: "1111",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived,
})

const purchase = (id: string, amount: number, note = "", c = card("A")) =>
	({
		kind: "purchase",
		purchase: { id, cardId: c.id, date: "2026-10-31", amount, note },
		card: c,
	}) as TxEntry

/** A purchase a saved list made: it carries its list's id. */
const onList = (entry: TxEntry, listId: string): TxEntry =>
	entry.kind === "purchase" ? { ...entry, purchase: { ...entry.purchase, listId } } : entry

const payment = (id: string, amount: number, status: CardPayment["status"] = "paid", c = card("A")): CardPayment => ({
	id,
	cardId: c.id,
	date: "2026-10-31",
	amount,
	status,
})

const payEntry = (id: string, amount: number, c = card("A")): TxEntry => ({
	kind: "payment",
	payment: payment(id, amount, "paid", c),
	card: c,
})

const list = (id: string): PurchaseList => ({
	id,
	date: "2026-10-31",
	status: "saved",
	lines: [],
})

interface Shown {
	groups?: LedgerSection[] | null
	entries?: TxEntry[]
	lists?: PurchaseList[]
	ledgers?: Map<string, CardLedger>
	limitGroups?: LimitGroup[]
	upcoming?: Upcoming | null
	today?: string
	filtered?: boolean
	limit?: number
	developerMode?: boolean
}

const DEFAULTS: Required<Shown> = {
	groups: null,
	entries: [],
	lists: [],
	ledgers: new Map(),
	limitGroups: [],
	upcoming: null,
	today: "2026-10-31",
	filtered: false,
	limit: 50,
	developerMode: false,
}

/**
 * Mounts the ledger; `set` changes props afterwards, as the page would on a reload. The props
 * read through a `SvelteMap`, so a change reaches the mounted component. `calls` records each
 * callback's argument.
 */
const show = async (initial: Shown = {}) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	const values = new SvelteMap<string, unknown>(Object.entries({ ...DEFAULTS, ...initial }))
	const calls = {
		marked: [] as CardPayment[],
		deleted: [] as CardPayment[],
		confirmed: [] as PurchaseList[],
		cards: [] as string[],
		edited: [] as Purchase[],
		removed: [] as Purchase[],
		more: 0,
	}
	const props: Record<string, unknown> = {
		onmarkpaid: (p: CardPayment) => calls.marked.push(p),
		ondeletepayment: (p: CardPayment) => calls.deleted.push(p),
		onconfirmlist: (l: PurchaseList) => calls.confirmed.push(l),
		onopencard: (id: string) => calls.cards.push(id),
		oneditpurchase: (p: Purchase) => calls.edited.push(p),
		ondeletepurchase: (p: Purchase) => calls.removed.push(p),
		onshowmore: () => {
			calls.more++
		},
	}
	for (const key of Object.keys(DEFAULTS)) Object.defineProperty(props, key, { get: () => values.get(key) })
	mounted = mount(TxLedger, { target: document.body, props: props as never })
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

const text = (root: ParentNode, selector: string) =>
	root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim()

/** The head of the row `id` (`buy:`, `pay:`, `plan:`, `list:` and the ids). */
const head = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-row="${id}"] button.a-hit`)

/** Taps a row's head and waits for the repaint. */
const tap = async (id: string) => {
	head(document.body, id)?.click()
	await settle()
}

/** The one opened details region. */
const shown = (root: ParentNode) => root.querySelector<HTMLElement>(".a-details:not([hidden])")

/** The opened row's sentence. */
const sentence = (root: ParentNode) => text(shown(root) as HTMLElement, ".a-say")

/** The opened row's parts, each as label and amount. */
const partsOf = (root: ParentNode) =>
	[...(shown(root)?.querySelectorAll(".a-part") ?? [])].map((p) => [...p.children].map((c) => c.textContent?.trim()))

/** The opened row's cycle markers: kind, label, position, late. */
const marks = (root: ParentNode) =>
	[...(shown(root)?.querySelectorAll<HTMLElement>(".a-cycle .a-mk") ?? [])].map((m) => [
		m.dataset["mark"],
		m.textContent?.trim(),
		m.style.getPropertyValue("inset-inline-start"),
		m.hasAttribute("data-late"),
	])

const source = (path: string) => readFileSync(join(import.meta.dirname, "../../../src/components", path), "utf8")

/** Card A's ledger: `old` on the October statement, `x` on November's; `p1` pays both. */
const ledgers = () => {
	const c = card("A")
	const old = purchase("old", 500_00)
	if (old.kind === "purchase") old.purchase.date = "2026-09-20"
	const x = purchase("x", 1_000_00, "lunch")
	const pay = payment("p1", 700_00)
	return {
		entries: [x, payEntry("p1", 700_00), old],
		ledgers: new Map([
			[
				"A",
				cardLedger(
					c,
					[old, x].map((e) => (e as TxEntry & { kind: "purchase" }).purchase),
					[pay],
					[],
					"2026-10-31",
				),
			],
		]),
	}
}

test("ledger rows are buttons that open in place, never links", async () => {
	const entries = [purchase("L1-1", 1_000_00), purchase("zz", 50_00, "coffee"), payEntry("p1", 700_00)]
	const { root } = await show({ entries, lists: [list("L1")] })
	expect(root.querySelector("a.crow, .crow")).toBeNull()
	const heads = [...root.querySelectorAll(".a-hit")]
	expect(heads.map((h) => h.getAttribute("data-item"))).toEqual(["purchase", "purchase", "payment"])
	for (const h of heads) {
		expect(h.localName).toBe("button")
		expect(h.getAttribute("aria-expanded")).toBe("false")
		expect(h.querySelector("a, button")).toBeNull()
	}
	const [a, b, c] = heads
	expect(text(a as Element, "[data-numeric]")).toBe("−฿1,000.00")
	expect(a?.querySelector(".amount.out")).not.toBeNull()
	// The sign and the colour say which way the money went; no word repeats it.
	expect(a?.textContent).not.toContain("Purchase")
	expect(a?.querySelector(".word")).toBeNull()
	expect(a?.querySelector(".mini")).not.toBeNull()
	expect(b?.textContent).toContain("coffee")
	expect(text(c as Element, "[data-numeric]")).toBe("+฿700.00")
	expect(c?.querySelector(".amount.in")).not.toBeNull()
	expect(c?.textContent).not.toContain("Payment")
	expect(root.querySelector(".a-details:not([hidden])")).toBeNull()
})

test("an opened purchase on an open statement draws its billing cycle and says the total so far, with Open card and Open list", async () => {
	const { entries, ledgers: books } = ledgers()
	const fromList = { ...list("L1"), date: "2026-10-29" as const }
	const listed = purchase("L1-0", 300_00, "gift")
	if (listed.kind === "purchase") Object.assign(listed.purchase, { date: "2026-10-29", listId: "L1" })
	const { root, calls } = await show({
		entries: [...entries, listed],
		lists: [fromList],
		ledgers: books,
	})
	await tap("buy:A:x")
	expect(head(root, "buy:A:x")?.getAttribute("aria-expanded")).toBe("true")
	// November's statement: 19 Oct = 0, bought and today 31 Oct = 12, closes 18 Nov = 30,
	// due 3 Dec = 45.
	expect(marks(root)).toEqual([
		["buy", "Bought 31 Oct", "26.67%", false],
		["now", "Today", "26.67%", false],
		["closes", "Closes 18 Nov", "66.67%", false],
		["due", "Due 3 Dec", "100%", false],
	])
	const line = shown(root)?.querySelector(".a-cycle")
	expect(line?.getAttribute("aria-label")).toBe("Bought 31 Oct, closes 18 Nov, due 3 Dec, today 31 Oct")
	expect(line?.querySelector(".a-fill[data-late]")).toBeNull()
	expect(sentence(root)).toBe("On the November statement: ฿1,000.00 so far, closes in 18 days.")
	expect([...(shown(root)?.querySelectorAll(".a-say .a-money") ?? [])].map((e) => e.textContent)).toEqual(["฿1,000.00"])
	const plain = [...(shown(root)?.querySelectorAll(".a-btns > *") ?? [])]
	expect(plain.map((b) => b.getAttribute("data-action"))).toEqual(["open-card", "edit-purchase", "delete"])
	// The card opens in its panel over the ledger (RD-23): a button, not a page.
	expect(plain[0]?.localName).toBe("button")
	expect(plain[0]?.getAttribute("data-variant")).toBe("quiet")
	expect(plain[0]?.textContent?.trim()).toBe("Open card")
	;(plain[0] as HTMLElement).click()
	expect(calls.cards).toEqual(["A"])

	await tap("buy:A:L1-0")
	expect(head(root, "buy:A:x")?.getAttribute("aria-expanded")).toBe("false")
	const row = root.querySelector('[data-row="buy:A:L1-0"]')
	expect(row?.textContent?.split("From list").length).toBe(2)
	const both = [...(shown(root)?.querySelectorAll(".a-btns > *") ?? [])]
	expect(both.map((b) => b.getAttribute("data-action"))).toEqual(["open-card", "open-list"])
	expect(both[1]?.getAttribute("href")).toBe("/transactions/lists?list=L1")
	expect(both[1]?.getAttribute("data-variant")).toBe("quiet")
	expect(both[1]?.textContent?.trim()).toBe("Open list")
})

test("a purchase on a statement that closes today says so", async () => {
	const c = card("A")
	const x = purchase("x", 100_00)
	if (x.kind === "purchase") x.purchase.date = "2026-10-20"
	const books = new Map([["A", cardLedger(c, [(x as TxEntry & { kind: "purchase" }).purchase], [], [], "2026-11-18")]])
	const { root } = await show({
		entries: [x],
		ledgers: books,
		today: "2026-11-18",
	})
	await tap("buy:A:x")
	expect(sentence(root)).toBe("On the November statement: ฿100.00 so far, closes today.")
})

test("a purchase made the day before its statement closes shows Closes, and Bought keeps only its dot", async () => {
	const c = card("A")
	const x = purchase("x", 100_00)
	if (x.kind === "purchase") x.purchase.date = "2026-11-17"
	const books = new Map([["A", cardLedger(c, [(x as TxEntry & { kind: "purchase" }).purchase], [], [], "2026-11-17")]])
	const { root } = await show({
		entries: [x],
		ledgers: books,
		today: "2026-11-17",
	})
	await tap("buy:A:x")
	expect(
		[...(shown(root)?.querySelectorAll<HTMLElement>(".a-mk") ?? [])].map((m) => [
			m.dataset["mark"],
			m.hasAttribute("data-quiet"),
		]),
	).toEqual([
		["buy", true],
		["now", false],
		["closes", false],
		["due", false],
	])
	expect(shown(root)?.querySelector('.a-mk[data-mark="buy"] i')).not.toBeNull()
})

test("an opened purchase on a paid statement draws Bought, Closed and Due and says it was paid", async () => {
	const { entries, ledgers: books } = ledgers()
	const { root } = await show({ entries, ledgers: books })
	await tap("buy:A:old")
	// October's statement: 19 Sep = 0, bought 20 Sep = 1, closed 18 Oct = 29, due 2 Nov = 44.
	expect(marks(root)).toEqual([
		["buy", "Bought 20 Sep", "2.27%", false],
		["closed", "Closed 18 Oct", "65.91%", false],
		["due", "Due 2 Nov", "100%", false],
	])
	expect(sentence(root)).toBe("Statement ฿500.00 paid.")
	setLocale("th")
	await settle()
	expect(sentence(root)).toBe("ยอดรอบบิล ฿500.00 ชำระแล้ว")
	setLocale("en")
})

/** Card A's October statement (฿500.00) with ฿100.00 paid toward it, seen on `today`. */
const owing = (today: string) => {
	const c = card("A")
	const old = purchase("old", 500_00)
	if (old.kind === "purchase") old.purchase.date = "2026-09-20"
	const pay = { ...payment("p1", 100_00), date: "2026-10-20" as const }
	return {
		entries: [old],
		today,
		ledgers: new Map([["A", cardLedger(c, [(old as TxEntry & { kind: "purchase" }).purchase], [pay], [], today)]]),
	}
}

test("an opened purchase on a closed statement with money left says what is left and when it is due", async () => {
	const { root } = await show(owing("2026-10-31"))
	await tap("buy:A:old")
	expect(marks(root)).toEqual([
		["buy", "Bought 20 Sep", "2.27%", false],
		["closed", "Closed 18 Oct", "65.91%", false],
		["now", "Today", "95.45%", false],
		["due", "Due 2 Nov", "100%", false],
	])
	expect(sentence(root)).toBe("฿400.00 left of ฿500.00 billed, due in 2 days")
	expect([...(shown(root)?.querySelectorAll(".a-say .a-money") ?? [])].map((e) => e.textContent)).toEqual([
		"฿400.00",
		"฿500.00",
	])
	expect(shown(root)?.querySelector(".a-say .a-late")).toBeNull()
})

test("a closed statement past its due date draws the overdue bill's line and says how late in red", async () => {
	const { root } = await show(owing("2026-11-05"))
	await tap("buy:A:old")
	// 19 Sep = 0 .. 8 Nov (today + 3) = 50: bought 20 Sep = 1, closed 18 Oct = 29,
	// due 2 Nov = 44, today 5 Nov = 47.
	expect(marks(root)).toEqual([
		["buy", "Bought 20 Sep", "2%", false],
		["closed", "Closed 18 Oct", "58%", false],
		["due", "Due 2 Nov", "88%", true],
		["now", "Today", "94%", false],
	])
	const line = shown(root)?.querySelector<HTMLElement>(".a-cycle")
	expect(line?.querySelector(".a-fill")?.hasAttribute("data-late")).toBe(true)
	expect(line?.getAttribute("aria-label")).toBe("Bought 20 Sep, closed 18 Oct, due 2 Nov (3 days late), today 5 Nov")
	expect(sentence(root)).toBe("฿400.00 left of ฿500.00 billed, 3 days late")
	expect(text(shown(root) as HTMLElement, ".a-say .a-late")).toBe("3 days late")
	expect(source("molecules/ActionRow.svelte")).toMatch(/\.a-late\s*\{[^}]*color: var\(--cc-danger\)/)
})

test("an opened row is a drawer under the text: its cycle or parts, then the foot", () => {
	const css = source("molecules/ActionRow.svelte")
	expect(css).toMatch(
		/\.a-details\s*\{[^}]*display: grid;[^}]*padding-block: var\(--cc-space-3\);[^}]*padding-inline-start: var\(--a-lead-inline\)/,
	)
	// The details never turn into a row of details and buttons at 900px.
	expect(css).not.toMatch(/\.a-details\s*\{[^}]*flex-direction: row/)
})

test("a purchase is on a list by its listId, not by how its id reads", async () => {
	const named = purchase("L1-0", 100_00)
	const { root } = await show({ entries: [named], lists: [{ ...list("L1"), date: "2026-10-31" as const }] })
	await tap("buy:A:L1-0")
	expect(root.querySelector("[data-action=open-list]")).toBeNull()
})

test("a purchase named like a list id opens to its card alone when no such list exists", async () => {
	const { root } = await show({
		entries: [purchase("L9-1", 100_00, "", card("A/1"))],
		lists: [],
	})
	await tap("buy:A/1:L9-1")
	expect(root.querySelector("[data-action=open-list]")).toBeNull()
	expect(shown(root)?.querySelector("[data-action=open-card]")).not.toBeNull()
})

test("an opened payment says how much went to each statement, oldest first", async () => {
	const { entries, ledgers: books } = ledgers()
	const { root } = await show({ entries, ledgers: books })
	await tap("pay:A:p1")
	expect(partsOf(root)).toEqual([
		["October statement", "฿500.00"],
		["November statement", "฿200.00"],
	])
	expect(sentence(root)).toBe("Paid 31 Oct.")
	expect(shown(root)?.querySelector(".a-cycle")).toBeNull()
	setLocale("th")
	await settle()
	expect(partsOf(root)).toEqual([
		["รอบบิลตุลาคม", "฿500.00"],
		["รอบบิลพฤศจิกายน", "฿200.00"],
	])
	expect(sentence(root)).toBe("ชำระเมื่อ 31 ต.ค.")
})

test("a payment that left credit says how much was kept and where it goes", async () => {
	const c = card("A")
	const x = purchase("x", 1_000_00)
	const pay = payment("p1", 1_500_00)
	const books = new Map([
		["A", cardLedger(c, [(x as TxEntry & { kind: "purchase" }).purchase], [pay], [], "2026-10-31")],
	])
	const { root } = await show({
		entries: [payEntry("p1", 1_500_00)],
		ledgers: books,
	})
	await tap("pay:A:p1")
	expect(partsOf(root)).toEqual([
		["November statement", "฿1,000.00"],
		["Kept as credit", "฿500.00"],
	])
	expect(sentence(root)).toBe("Paid 31 Oct. Credit goes to the next statement first.")
})

test("card sections are headed by the card in the line form, each row saying its date", async () => {
	const a = purchase("x", 100_00, "", card("A"))
	const b = purchase("y", 10_00, "", card("B"))
	const { root } = await show({ groups: groupEntries([a, b], "card", "date", "desc") })
	const sections = [...root.querySelectorAll("section.card")]
	expect(sections.map((s) => s.getAttribute("data-section"))).toEqual(["card:A", "card:B"])
	expect(sections[0]?.querySelector("h3")?.getAttribute("data-refocus")).toBe("card:A")
	expect(sections[0]?.querySelector("h3")?.textContent?.trim()).toBe("A) Card A (1111)")
	expect(sections[0]?.querySelector(".a-sub")?.textContent).toMatch(/2026/)
})

test("at most one row is open across Upcoming and every day panel", async () => {
	const c = card("A")
	const other = purchase("y", 10_00)
	if (other.kind === "purchase") other.purchase.date = "2026-10-30"
	const { root } = await show({
		groups: byDay([purchase("x", 100_00), other]),
		upcoming: {
			lists: [],
			planned: [{ payment: payment("pl1", 900_00, "planned", c), card: c }],
			cards: [c],
		},
	})
	const expanded = () =>
		[...root.querySelectorAll('.a-hit[aria-expanded="true"]')].map((h) =>
			h.closest("[data-row]")?.getAttribute("data-row"),
		)
	await tap("plan:A:pl1")
	expect(expanded()).toEqual(["plan:A:pl1"])
	await tap("buy:A:x")
	expect(expanded()).toEqual(["buy:A:x"])
	await tap("buy:A:y")
	expect(expanded()).toEqual(["buy:A:y"])
	await tap("buy:A:y")
	expect(expanded()).toEqual([])
	expect(root.querySelectorAll("section.day .panel")).toHaveLength(2)
})

test("a half-done swap survives a repaint, ends when its row closes, and a row that goes is forgotten", async () => {
	const entries = [payEntry("p1", 700_00), purchase("x", 10_00)]
	const { root, set } = await show({ entries })
	await tap("pay:A:p1")
	;(root.querySelector(".a-details:not([hidden]) [data-action=delete]") as HTMLElement).click()
	await settle()
	await set({ entries: [...entries] })
	expect(head(root, "pay:A:p1")?.getAttribute("aria-expanded")).toBe("true")
	expect(root.querySelector("[data-action=confirm-delete]")).not.toBeNull()
	await tap("pay:A:p1")
	await tap("pay:A:p1")
	expect(root.querySelector("[data-action=confirm-delete]")).toBeNull()
	expect(shown(root)?.querySelector("[data-action=delete]")).not.toBeNull()
	await set({ entries: [entries[1] as TxEntry] })
	await set({ entries })
	expect(head(root, "pay:A:p1")?.getAttribute("aria-expanded")).toBe("false")
})

test("archived cards are tagged", async () => {
	const { root } = await show({
		entries: [purchase("x", 100_00, "", card("A", true))],
	})
	expect(root.querySelector(".archived")?.textContent).toContain("Archived")
})

test("day groups head with Today and a date", async () => {
	const other = purchase("y", 10_00)
	if (other.kind === "purchase") other.purchase.date = "2026-10-30"
	const groups = byDay([purchase("x", 100_00), other])
	const { root } = await show({ groups })
	const heads = Array.from(root.querySelectorAll("h3")).map((h) => h.textContent?.trim())
	expect(heads).toEqual(["Today · Sat, 31 Oct", "Fri, 30 Oct"])
})

test("a flat list shows the date on each row", async () => {
	const { root } = await show({ entries: [purchase("x", 100_00)] })
	expect(root.querySelector("h3")).toBeNull()
	expect(root.querySelector("[data-item]")?.textContent).toContain("31 Oct 2026")
})

test("a filtered ledger has no results line: the glance panel above it counts and sums the matches", async () => {
	const { root } = await show({
		entries: [purchase("x", 100_00), payEntry("p", 30_00)],
		filtered: true,
	})
	expect(root.querySelector(".result-head")).toBeNull()
	expect(root.querySelectorAll("[data-item]")).toHaveLength(2)
})

test("an empty ledger names the way on", async () => {
	const { root } = await show({ entries: [] })
	expect(text(root, ".empty")).toContain("Add a purchase from Home")
	const filtered = await show({ entries: [], filtered: true })
	expect(text(filtered.root, ".empty")).toContain("Clear the search")
})

test("a purchase's Edit asks the page to edit it; its Delete asks twice", async () => {
	const { root, calls } = await show({ entries: [purchase("x", 1_000_00)] })
	const right = () => shown(root) as HTMLElement
	await tap("buy:A:x")
	const edit = right().querySelector("[data-action=edit-purchase]") as HTMLElement
	expect(edit.getAttribute("data-variant")).toBe("quiet")
	expect(edit.textContent?.trim()).toBe("Edit")
	edit.click()
	expect(calls.edited.map((p) => p.id)).toEqual(["x"])

	const del = right().querySelector("[data-action=delete]") as HTMLElement
	expect(del.getAttribute("data-variant")).toBe("danger")
	del.click()
	await settle()
	expect(calls.removed).toEqual([])
	const confirm = right().querySelector("[data-action=confirm-delete]") as HTMLElement
	expect(confirm.getAttribute("aria-label")).toBe("Delete ฿1,000.00 on Card A?")
	expect(document.activeElement).toBe(confirm)
	confirm.click()
	await settle()
	expect(calls.removed.map((p) => p.id)).toEqual(["x"])
})

test("a purchase locked to its saved list has no Edit or Delete, except in Developer mode", async () => {
	const entry = onList(purchase("x", 1_000_00), "L1")
	const { root, set } = await show({ entries: [entry], lists: [list("L1")] })
	await tap("buy:A:x")
	const actions = () =>
		[...(shown(root)?.querySelectorAll(".a-btns > *") ?? [])].map((b) => b.getAttribute("data-action"))
	expect(actions()).toEqual(["open-card", "open-list"])
	await set({ developerMode: true })
	expect(actions()).toEqual(["open-card", "open-list", "edit-purchase", "delete"])
})

test("a payment's Delete waits in its opened row and swaps in place for Delete and Cancel", async () => {
	const { root, calls } = await show({
		entries: [payEntry("p1", 700_00)],
	})
	const deleted = calls.deleted
	const right = () => shown(root) as HTMLElement
	expect(head(root, "pay:A:p1")?.querySelector(".amount")?.textContent).toBe("+฿700.00")
	expect(right()).toBeNull()
	await tap("pay:A:p1")
	const del = right().querySelector("[data-action=delete]") as HTMLElement
	expect(del.getAttribute("data-variant")).toBe("danger")
	expect(del.textContent?.trim()).toBe("Delete")
	del.click()
	await settle()
	expect(deleted).toEqual([])
	const confirm = right().querySelector("[data-action=confirm-delete]") as HTMLElement
	expect(confirm.getAttribute("data-variant")).toBe("danger")
	expect(confirm.getAttribute("aria-label")).toBe("Delete ฿700.00 to Card A?")
	const cancel = right().querySelector("[data-action=cancel-delete]") as HTMLElement
	expect(cancel.hasAttribute("data-variant")).toBe(false)
	expect(right().querySelector("[data-action=delete]")).toBeNull()
	cancel.click()
	await settle()
	expect(right().querySelector("[data-action=delete]")).not.toBeNull()
	expect(deleted).toEqual([])
	;(right().querySelector("[data-action=delete]") as HTMLElement).click()
	await settle()
	;(right().querySelector("[data-action=confirm-delete]") as HTMLElement).click()
	expect(deleted.length).toBe(1)
	expect(deleted[0]?.id).toBe("p1")
})

test("Upcoming rows open in place: a waiting list with Confirm and Modify, a plan with Paid and Delete", async () => {
	const sent: PurchaseList = {
		id: "w1",
		date: "2026-10-30",
		status: "sent",
		lines: [
			{ cardId: "A", amount: 100_00 },
			{ cardId: "B", amount: 50_00 },
		],
	}
	const c = { ...card("A"), last4: "1029", limitGroupId: "g1" }
	const planned = {
		...payment("pl1", 900_00, "planned", c),
		date: "2026-11-02" as const,
	}
	const { root, calls } = await show({
		entries: [],
		limitGroups: [{ id: "g1", name: "G", limit: 1, owner: "KC" }],
		upcoming: {
			lists: [sent],
			planned: [{ payment: planned, card: c }],
			cards: [c],
		},
	})
	expect(text(root, ".upcoming h2")).toBe("Upcoming")
	// Upcoming's heading carries no note.
	expect(root.querySelector(".upcoming .sec-head small")).toBeNull()
	const waiting = root.querySelector('[data-row="list:w1"]') as HTMLElement
	expect(waiting.querySelector("a.a-hit")).toBeNull()
	expect(head(root, "list:w1")?.getAttribute("data-item")).toBe("waiting")
	expect(text(waiting, ".a-title")).toBe("Waiting on list for 30 Oct 2026")
	expect(text(waiting, ".a-sub")).toBe("Card A (KC), c-[B]")
	expect(waiting.querySelector(".tag")).toBeNull()
	expect(text(waiting, ".a-hit [data-numeric]")).toBe("−฿150.00")
	expect(shown(root)).toBeNull()
	await tap("list:w1")
	expect(partsOf(root)).toEqual([
		["A) Card A (1029)", "฿100.00"],
		["B) —", "฿50.00"],
	])
	expect(sentence(root)).toBe("Sent 30 Oct. Record reply to change it; All bought saves every line as planned.")
	const reply = shown(root)?.querySelector("[data-action=record-reply]")
	expect(reply?.getAttribute("href")).toBe("/transactions/lists?list=w1")
	expect(reply?.textContent?.trim()).toBe("Record reply")
	expect(reply?.hasAttribute("data-variant")).toBe(false)
	expect(text(shown(root) as HTMLElement, "[data-action=confirm-list]")).toBe("All bought")
	// Record reply leads; All bought, which saves at once and can't be undone, is quiet (DD-248).
	const listButtons = [...(shown(root)?.querySelectorAll(".a-btns > a, .a-btns > button") ?? [])]
	expect(listButtons.map((b) => b.getAttribute("data-action"))).toEqual(["record-reply", "confirm-list"])
	expect(listButtons[1]?.getAttribute("data-variant")).toBe("quiet")

	const row = root.querySelector('[data-row="plan:A:pl1"]') as HTMLElement
	expect(text(row, ".a-title")).toBe("Planned: pay Card A (KC)")
	expect(text(row, ".a-sub")).toBe("02 Nov 2026 · in 2 days")
	expect(row.querySelector(".tag")).toBeNull()
	expect(row.querySelector(".a-hit .amount.in")?.textContent).toBe("+฿900.00")
	expect(row.querySelector(".a-details")?.hasAttribute("hidden")).toBe(true)
	await tap("plan:A:pl1")
	expect(sentence(root)).toBe("Planned for 2 Nov.")
	expect(text(row, "[data-action=mark-paid]")).toBe("Paid")
	// The buttons sit in the opened area, none in the head. Delete is a danger button after Paid.
	expect(head(root, "plan:A:pl1")?.querySelector("a, button")).toBeNull()
	const buttons = [...row.querySelectorAll(".a-details .a-btns button")]
	expect(buttons.map((b) => b.getAttribute("data-action"))).toEqual(["mark-paid", "delete"])
	expect(buttons[1]?.getAttribute("data-variant")).toBe("danger")
	;(root.querySelector("[data-action=mark-paid]") as HTMLElement).click()
	expect(calls.marked[0]?.id).toBe("pl1")
})

test("a planned payment's Delete swaps in place for Delete and Cancel; Cancel writes nothing", async () => {
	const c = card("A")
	const planned = payment("pl1", 900_00, "planned", c)
	const { root, calls } = await show({
		entries: [],
		upcoming: {
			lists: [],
			planned: [{ payment: planned, card: c }],
			cards: [c],
		},
	})
	const deleted = calls.deleted
	await tap("plan:A:pl1")
	;(root.querySelector("[data-action=delete]") as HTMLElement).click()
	await settle()
	// The same buttons swap in place.
	expect(root.querySelector(".confirm")).toBeNull()
	expect(root.querySelector('[data-row="plan:A:pl1"] .actions')).toBeNull()
	const buttons = [...root.querySelectorAll('[data-row="plan:A:pl1"] .a-btns button')]
	expect(buttons.map((b) => b.getAttribute("data-action"))).toEqual(["confirm-delete", "cancel-delete"])
	expect(buttons[0]?.getAttribute("data-variant")).toBe("danger")
	expect(buttons[1]?.getAttribute("data-variant")).toBeNull()
	expect(buttons[0]?.getAttribute("aria-label")).toBe("Delete ฿900.00 to Card A?")
	;(buttons[1] as HTMLElement).click()
	await settle()
	expect(deleted).toEqual([])
	expect(root.querySelector("[data-confirming]")).toBeNull()
	expect(root.querySelector("[data-action=mark-paid]")).not.toBeNull()
	;(root.querySelector("[data-action=delete]") as HTMLElement).click()
	await settle()
	;(root.querySelector("[data-action=confirm-delete]") as HTMLElement).click()
	expect(deleted[0]?.id).toBe("pl1")
})

test("Confirm swaps in place for Save and Cancel, and Cancel writes nothing", async () => {
	const sent: PurchaseList = {
		id: "w1",
		date: "2026-10-30",
		status: "sent",
		lines: ["A", "B", "C", "D"].map((cardId) => ({ cardId, amount: 10_00 })),
	}
	const { root, calls } = await show({
		entries: [],
		upcoming: { lists: [sent], planned: [], cards: [] },
	})
	expect(text(root, '[data-row="list:w1"] .a-sub')).toBe("4 cards")
	const saved = calls.confirmed
	await tap("list:w1")
	;(root.querySelector("[data-action=confirm-list]") as HTMLElement).click()
	await settle()
	expect(saved).toEqual([])
	expect(root.querySelector(".confirm")).toBeNull()
	expect(root.querySelector("[data-confirming=w1] [data-action=save-list]")?.getAttribute("aria-label")).toBe(
		"Save 4 purchases? The list can't go back.",
	)
	expect(root.querySelector("[data-action=confirm-list]")).toBeNull()
	// While it asks, Record reply steps aside.
	expect(root.querySelector('[data-row="list:w1"] [data-action=record-reply]')).toBeNull()
	expect(text(root, "[data-action=save-list]")).toBe("Save 4 purchases")
	;(root.querySelector("[data-action=cancel-confirm]") as HTMLElement).click()
	await settle()
	expect(saved).toEqual([])
	expect(root.querySelector("[data-confirming]")).toBeNull()
	;(root.querySelector("[data-action=confirm-list]") as HTMLElement).click()
	await settle()
	;(root.querySelector("[data-action=save-list]") as HTMLElement).click()
	await settle()
	expect(saved[0]?.id).toBe("w1")
	expect(root.querySelector("[data-confirming]")).toBeNull()
})

test("Upcoming reads in Thai", async () => {
	setLocale("th")
	const sent: PurchaseList = {
		id: "w1",
		date: "2026-10-30",
		status: "sent",
		lines: [{ cardId: "A", amount: 10_00 }],
	}
	const { root } = await show({
		entries: [],
		upcoming: { lists: [sent], planned: [], cards: [card("A")] },
	})
	expect(text(root, ".a-title")).toBe("รอคำตอบรายการรูดบัตรวันที่ 30 ต.ค. 2026")
	expect(root.querySelector(".tag")).toBeNull()
	expect(text(root, "[data-action=confirm-list]")).toBe("ซื้อตามแผน")
	expect(text(root, "[data-action=record-reply]")).toBe("แก้คำตอบ")
})

test("no Upcoming section when nothing is upcoming", async () => {
	const { root } = await show({
		entries: [],
		upcoming: { lists: [], planned: [], cards: [] },
	})
	expect(root.querySelector(".upcoming")).toBeNull()
})

test("Thai words after a language switch", async () => {
	const { root } = await show({
		entries: [onList(purchase("L1-1", 100_00), "L1")],
		lists: [{ ...list("L1"), date: "2026-10-29" }],
	})
	setLocale("th")
	await settle()
	expect(root.querySelector("[data-item]")?.textContent).toContain("จากรายการรูดบัตร")
})

test("rows name the card in the panel form and say which list a purchase came from", async () => {
	const c = { ...card("A"), limitGroupId: "g2" }
	const { root } = await show({
		groups: byDay([onList(purchase("L1-1", 100_00, "", c), "L1"), purchase("zz", 10_00, "", c)]),
		lists: [{ ...list("L1"), date: "2026-10-29" }],
		limitGroups: [
			{ id: "g1", name: "One", limit: 1, color: "blue" },
			{ id: "g2", name: "Two", limit: 1, color: "rose", pattern: "grid" },
		],
	})
	const [fromList, plain] = Array.from(root.querySelectorAll("[data-item]"))
	expect(fromList?.querySelector(".card-label")?.textContent).toBe("A) Card A")
	expect(fromList?.querySelector(".mini")?.textContent).toBe("1111")
	expect(fromList?.querySelector(".mini")?.getAttribute("data-g")).toBe("rose")
	expect(fromList?.querySelector(".mini")?.getAttribute("data-p")).toBe("grid")
	expect(fromList?.textContent).toContain("From list Thu, 29 Oct")
	expect(text(plain as Element, ".a-sub")).toBe("")
	expect(root.querySelectorAll(".panel")).toHaveLength(1)
})

test("a card no longer stored keeps its id", async () => {
	const entry = purchase("x", 10_00)
	const { root } = await show({ entries: [{ ...entry, card: undefined }] })
	expect(root.querySelector("[data-item] .card-label")?.textContent).toBe("A) —")
})

test("a paid payment's note shows on its sub line; a plan's says when instead", async () => {
	const c = card("A")
	const paid: TxEntry = {
		kind: "payment",
		payment: { ...payment("p1", 700_00, "paid", c), note: "From savings" },
		card: c,
	}
	const planned = {
		...payment("pl1", 900_00, "planned", c),
		note: "Salary day",
	}
	const { root } = await show({
		entries: [paid, payEntry("p2", 100_00)],
		upcoming: {
			lists: [],
			planned: [{ payment: planned, card: c }],
			cards: [],
		},
	})
	const rows = [...root.querySelectorAll("[data-item=payment]")]
	expect(text(rows[0] as Element, ".a-sub")).toBe("From savings · 31 Oct 2026")
	expect(text(rows[1] as Element, ".a-sub")).toBe("31 Oct 2026")
	expect(text(root, '[data-row="plan:A:pl1"] .a-sub')).toBe("31 Oct 2026 · today")
})

test("a paid payment's Delete moves focus to the asking Delete, and Cancel moves it back", async () => {
	const { root } = await show({
		entries: [payEntry("p1", 700_00)],
	})
	await tap("pay:A:p1")
	;(root.querySelector("[data-action=delete]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(root.querySelector("[data-action=confirm-delete]"))
	;(root.querySelector("[data-action=cancel-delete]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(root.querySelector("[data-action=delete]"))
})

test("a planned payment's Delete moves focus to the asking Delete, and Cancel moves it back", async () => {
	const c = card("A")
	const { root } = await show({
		entries: [payEntry("p0", 100_00)],
		upcoming: {
			lists: [],
			planned: [{ payment: payment("pl1", 900_00, "planned", c), card: c }],
			cards: [c],
		},
	})
	const planned = () => root.querySelector('[data-row="plan:A:pl1"]') as HTMLElement
	await tap("plan:A:pl1")
	;(planned().querySelector("[data-action=delete]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(planned().querySelector("[data-action=confirm-delete]"))
	;(planned().querySelector("[data-action=cancel-delete]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(planned().querySelector("[data-action=delete]"))
})

test("Confirm moves focus to Save, and Cancel moves it back to Confirm", async () => {
	const sent: PurchaseList = {
		id: "w1",
		date: "2026-10-30",
		status: "sent",
		lines: [{ cardId: "A", amount: 10_00 }],
	}
	const { root } = await show({
		entries: [],
		upcoming: { lists: [sent], planned: [], cards: [] },
	})
	await tap("list:w1")
	;(root.querySelector("[data-action=confirm-list]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(root.querySelector("[data-action=save-list]"))
	;(root.querySelector("[data-action=cancel-confirm]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(root.querySelector("[data-action=confirm-list]"))
})

test("after a second step the host keeps the row: focus lands on the first-step button", async () => {
	const sent: PurchaseList = {
		id: "w1",
		date: "2026-10-30",
		status: "sent",
		lines: [{ cardId: "A", amount: 10_00 }],
	}
	const c = card("A")
	const { root } = await show({
		entries: [payEntry("p0", 100_00)],
		upcoming: {
			lists: [sent],
			planned: [{ payment: payment("pl1", 900_00, "planned", c), card: c }],
			cards: [c],
		},
	})
	await tap("list:w1")
	;(root.querySelector("[data-action=confirm-list]") as HTMLElement).click()
	await settle()
	;(root.querySelector("[data-action=save-list]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(root.querySelector("[data-action=confirm-list]"))
	await tap("plan:A:pl1")
	const planned = () => root.querySelector('[data-row="plan:A:pl1"]') as HTMLElement
	;(planned().querySelector("[data-action=delete]") as HTMLElement).click()
	await settle()
	;(planned().querySelector("[data-action=confirm-delete]") as HTMLElement).click()
	await settle()
	expect(document.activeElement).toBe(planned().querySelector("[data-action=delete]"))
})

test("a limit cuts the rows, keeps the day headings whole, and asks for more", async () => {
	const day = (date: string, n: number): TxEntry[] =>
		Array.from({ length: n }, (_, i) => {
			const e = purchase(`${date}-${i}`, 100_00) as TxEntry & {
				kind: "purchase"
			}
			return { ...e, purchase: { ...e.purchase, date } }
		})
	const entries = [...day("2026-10-31", 3), ...day("2026-10-30", 4)]
	const { root, calls, set } = await show({ groups: byDay(entries), limit: 5 })
	expect(root.querySelectorAll("[data-row] > .a-row").length).toBe(5)
	const days = [...root.querySelectorAll("section.day")]
	expect(days.length).toBe(2)
	expect(days[1]?.querySelectorAll(".a-wrap").length).toBe(2)
	const more = root.querySelector('[data-action="show-more"]') as HTMLElement
	expect(more.textContent?.trim()).toBe("Show 2 more")
	more.click()
	expect(calls.more).toBe(1)
	await set({ limit: 50 })
	expect(root.querySelectorAll("[data-row] > .a-row").length).toBe(7)
	expect(root.querySelector('[data-action="show-more"]')).toBeNull()
	setLocale("th")
	await set({ limit: 1, entries, groups: null })
	expect(root.querySelectorAll("[data-row] > .a-row").length).toBe(1)
	expect(root.querySelector('[data-action="show-more"]')?.textContent?.trim()).toBe("แสดงเพิ่มอีก 6 รายการ")
})

/** How many times `word` appears in the row `id`, head and details together. */
const times = (root: ParentNode, id: string, word: string) =>
	(root.querySelector(`[data-row="${id}"]`)?.textContent ?? "").split(word).length - 1

test("an opened row says its note once", async () => {
	const c = card("A")
	const paid: TxEntry = {
		kind: "payment",
		payment: { ...payment("p1", 700_00, "paid", c), note: "From savings" },
		card: c,
	}
	const { root } = await show({
		entries: [purchase("x", 100_00, "p3"), paid],
		upcoming: {
			lists: [],
			planned: [
				{
					payment: {
						...payment("pl1", 900_00, "planned", c),
						note: "Salary day",
					},
					card: c,
				},
			],
			cards: [c],
		},
	})
	await tap("buy:A:x")
	expect(times(root, "buy:A:x", "p3")).toBe(1)
	await tap("pay:A:p1")
	expect(times(root, "pay:A:p1", "From savings")).toBe(1)
	await tap("plan:A:pl1")
	expect(times(root, "plan:A:pl1", "Salary day")).toBe(1)
	// Upcoming's plan, as Needs you's, says its note in the sentence, not on the sub line.
	expect(sentence(root)).toBe("Planned for 31 Oct. Salary day")
	expect(text(root, '[data-row="plan:A:pl1"] .a-sub')).not.toContain("Salary day")
	expect(shown(root)?.querySelector(".a-parts, .a-cycle")).toBeNull()
})

const deepActive = () => document.activeElement

test("when Paid takes an Upcoming plan away, focus moves to the next plan, then the one before, then the heading", async () => {
	const c = card("A")
	const plan = (id: string, date: string) => ({
		payment: { ...payment(id, 100_00, "planned", c), date },
		card: c,
	})
	const all = [plan("p1", "2026-11-01"), plan("p2", "2026-11-02"), plan("p3", "2026-11-03")]
	const { root, set } = await show({
		entries: [],
		upcoming: { lists: [], planned: all, cards: [c] },
	})
	const paid = async (id: string, left: typeof all) => {
		await tap(`plan:A:${id}`)
		root.querySelector<HTMLElement>(`[data-row="plan:A:${id}"] [data-action="mark-paid"]`)?.focus()
		await set({ upcoming: { lists: [], planned: left, cards: [c] } })
	}
	await paid("p2", [all[0], all[2]] as typeof all)
	expect(deepActive()).toBe(head(root, "plan:A:p3"))
	await paid("p3", [all[0]] as typeof all)
	expect(deepActive()).toBe(head(root, "plan:A:p1"))
	await paid("p1", [])
	// Upcoming is gone with its last plan: the ledger's empty note takes focus.
	const empty = root.querySelector<HTMLElement>(".empty")
	expect(empty?.getAttribute("tabindex")).toBe("-1")
	expect(deepActive()).toBe(empty)
})

test("focus stays put when the open row goes but did not hold it", async () => {
	const c = card("A")
	const planned = payment("p1", 100_00, "planned", c)
	const { set } = await show({
		entries: [],
		upcoming: {
			lists: [],
			planned: [{ payment: planned, card: c }],
			cards: [c],
		},
	})
	await tap("plan:A:p1")
	;(document.activeElement as HTMLElement | null)?.blur()
	await set({ upcoming: { lists: [], planned: [], cards: [c] } })
	expect(document.activeElement).toBe(document.body)
})

test("when a row alone on its day goes, focus moves to the next day's heading", async () => {
	const c = card("A")
	const on = (id: string, date: string): TxEntry => ({
		kind: "payment",
		payment: { ...payment(id, 100_00, "paid", c), date },
		card: c,
	})
	const days = [on("p1", "2026-10-31"), on("p2", "2026-10-30"), on("p3", "2026-10-29")]
	const { root, set } = await show({ groups: byDay(days) })
	await tap("pay:A:p2")
	root.querySelector<HTMLElement>('[data-row="pay:A:p2"] [data-action="delete"]')?.focus()
	await set({ groups: byDay([days[0], days[2]] as TxEntry[]) })
	expect(deepActive()).toBe(root.querySelector('[data-refocus="day:2026-10-29"]'))
})

const withShop = (entry: TxEntry, shopId: string, extra: Partial<Purchase> = {}): TxEntry => {
	if (entry.kind !== "purchase") throw new Error("expected a purchase")
	const shops = [
		{ id: "s1", name: "Big C" },
		{ id: "s2", name: "Tops" },
	]
	return {
		...entry,
		card: entry.card ? { ...entry.card, shops } : entry.card,
		purchase: { ...entry.purchase, shopId, ...extra },
	}
}

test("a purchase's shop shows beside its note on the sub line", async () => {
	const shopped = purchase("s1", 50_00, "milk")
	const bare = purchase("s2", 20_00)
	const { root } = await show({
		entries: [withShop(shopped, "s1"), withShop(bare, "s2", { annualFee: true })],
	})
	expect(text(root, '[data-row="buy:A:s1"] .a-sub')).toBe("milk · at Big C · 31 Oct 2026")
	expect(text(root, '[data-row="buy:A:s2"] .a-sub')).toBe("Annual fee · at Tops · 31 Oct 2026")
})
