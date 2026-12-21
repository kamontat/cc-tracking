import type { Card, Purchase } from "#lib/domain/types"

import { readFile } from "node:fs/promises"
import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test, vi } from "vitest"

import PurchaseForm from "#components/organisms/PurchaseForm.svelte"

/**
 * The purchase form on its own, as the card panel shows it in place of the card (RD-24): no
 * sheet around it, and a _Cancel_ back to the card. The fields are `PurchaseSheet`'s, tested there.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	vi.restoreAllMocks()
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const card: Card = {
	id: "5",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
}

const show = (props: { card?: Card; purchase?: Purchase | null; oncancel?: () => void } = {}) => {
	const saved: Purchase[] = []
	mounted = mount(PurchaseForm, {
		target: document.body,
		props: {
			card,
			groups: [],
			purchase: null,
			today: "2026-10-30",
			error: "",
			busy: false,
			onsave: (purchase: Purchase) => saved.push(purchase),
			...props,
		},
	})
	flushSync()
	return saved
}

const $ = <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector)

test("a form with no sheet around it, saving a new purchase on the card", () => {
	const saved = show()
	expect($("dialog")).toBeNull()
	const amount = $<HTMLInputElement>('input[name="amount"]')
	if (!amount) throw new Error("no amount")
	amount.value = "120"
	amount.dispatchEvent(new Event("input", { bubbles: true }))
	flushSync()
	$("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
	expect(saved).toHaveLength(1)
	expect(saved[0]).toMatchObject({ cardId: "5", amount: 120_00, date: "2026-10-30" })
})

test("Cancel shows only with oncancel, and calls it", () => {
	show()
	expect($('[data-action="cancel"]')).toBeNull()
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	let cancelled = 0
	show({
		oncancel: () => {
			cancelled++
		},
	})
	const cancel = $('button[data-action="cancel"]')
	expect(cancel?.getAttribute("data-variant")).toBe("quiet")
	expect(cancel?.getAttribute("type")).toBe("button")
	cancel?.click()
	expect(cancelled).toBe(1)
})

/** Flushes Svelte's updates and anything they await (the scroll waits a tick). */
const settle = async () => {
	for (let i = 0; i < 3; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const type = async (name: string, value: string) => {
	const input = $<HTMLInputElement>(`input[name="${name}"]`)
	if (!input) throw new Error(`no ${name}`)
	input.value = value
	input.dispatchEvent(new Event("input", { bubbles: true }))
	await settle()
}

const submit = async () => {
	$("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
	await settle()
}

const submitButton = () => $<HTMLButtonElement>('button[type="submit"]')
const flat = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, " ").trim() ?? ""
/** The message under the field `name`, through its `aria-describedby`. */
const problemOf = (name: string) => {
	const id = $(`input[name="${name}"]`)?.getAttribute("aria-describedby")
	return id ? document.getElementById(id) : null
}

const BAD_DATE = "That date does not exist. Use YYYY-MM-DD."
const BAD_AMOUNT = "Enter the amount in baht, like 1234.56."
const CLOSE_DATE = /^This is the day the statement closes\./

test("starts enabled with no message, even with nothing typed", () => {
	show()
	expect(submitButton()?.disabled).toBe(false)
	expect($("[data-problem]")).toBeNull()
	expect($('[role="alert"]')).toBeNull()
})

test("a refused save names every wrong field under it and holds the button until each is fixed", async () => {
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {})
	const saved = show()
	await type("date", "2026-02-31")
	await submit()
	expect(saved).toEqual([])
	expect(flat(problemOf("date"))).toBe(BAD_DATE)
	expect(flat(problemOf("amount"))).toBe(BAD_AMOUNT)
	expect($('input[name="date"]')?.getAttribute("aria-invalid")).toBe("true")
	expect($('input[name="amount"]')?.getAttribute("aria-invalid")).toBe("true")
	expect($(".amount-box")?.hasAttribute("data-bad")).toBe(true)
	// Each message sits in its field's label, not above the form.
	expect(problemOf("date")?.closest("label")?.contains($('input[name="date"]'))).toBe(true)
	expect(problemOf("amount")?.closest("label")?.contains($('input[name="amount"]'))).toBe(true)
	expect($('[role="alert"]')).toBeNull()
	expect(submitButton()?.disabled).toBe(true)
	await type("date", "2026-10-29")
	expect(problemOf("date")).toBeNull()
	expect(submitButton()?.disabled).toBe(true)
	await type("amount", "120")
	expect(problemOf("amount")).toBeNull()
	expect($(".amount-box")?.hasAttribute("data-bad")).toBe(false)
	expect(submitButton()?.disabled).toBe(false)
	await submit()
	expect(saved).toHaveLength(1)
})

test("a field checks itself as it is typed in; one nobody touched stays quiet", async () => {
	show()
	// The blank amount is wrong, but nobody has typed in it: no message, the button free.
	expect(problemOf("amount")).toBeNull()
	await type("date", "2026-02-31")
	expect(problemOf("amount")).toBeNull()
	await type("date", "2026-10-20")
	expect(submitButton()?.disabled).toBe(false)
	await type("amount", "abc")
	expect(flat(problemOf("amount"))).toBe(BAD_AMOUNT)
	expect(problemOf("date")).toBeNull()
	expect(submitButton()?.disabled).toBe(true)
	await type("amount", "12")
	expect(problemOf("amount")).toBeNull()
	expect(submitButton()?.disabled).toBe(false)
})

test("scrolls to and focuses the topmost wrong field", async () => {
	const scrolled: Element[] = []
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
		scrolled.push(this)
	})
	show()
	await type("date", "2026-02-31")
	await submit()
	expect(scrolled[0]).toBe($('input[name="date"]'))
	expect(document.activeElement).toBe($('input[name="date"]'))
})

test("a future date warns under the date at once, and Save anyway saves", async () => {
	const saved = show()
	await type("amount", "120")
	await type("date", "2026-11-02")
	const warning = problemOf("date")
	expect(warning?.getAttribute("data-level")).toBe("warning")
	expect(flat(warning)).toBe(
		"This date is in the future. The purchase will count against your limit now, on the statement it falls in.",
	)
	expect($('input[name="date"]')?.getAttribute("data-problem")).toBe("warning")
	expect($('input[name="date"]')?.hasAttribute("aria-invalid")).toBe(false)
	expect(flat(submitButton())).toBe("Save anyway")
	expect(submitButton()?.disabled).toBe(false)
	await submit()
	expect(saved).toHaveLength(1)
	expect(saved[0]).toMatchObject({ date: "2026-11-02", amount: 120_00 })
})

test("the close date warns under the date, and wins over a future date", async () => {
	show()
	await type("date", "2026-10-18")
	expect(flat(problemOf("date"))).toMatch(CLOSE_DATE)
	expect(flat(submitButton())).toBe("Save anyway")
	// 18 Nov is both ahead of today and a close day: one warning, the close date's.
	await type("date", "2026-11-18")
	expect(flat(problemOf("date"))).toMatch(CLOSE_DATE)
	expect(document.querySelectorAll(".field-problem")).toHaveLength(1)
	await type("date", "2026-10-29")
	expect(problemOf("date")).toBeNull()
	expect(flat(submitButton())).toBe("Save purchase")
})

test("a saved purchase dated ahead warns as soon as it opens (FR-20), and one press saves", async () => {
	const purchase: Purchase = { id: "p1", cardId: "5", date: "2026-11-02", amount: 50_00, note: "" }
	const saved = show({ purchase })
	expect(problemOf("date")?.getAttribute("data-level")).toBe("warning")
	expect(flat(submitButton())).toBe("Save anyway")
	await submit()
	expect(saved).toHaveLength(1)
})

test("the look is drawn with the cc tokens only", async () => {
	const source = await readFile("src/components/organisms/PurchaseForm.svelte", "utf8")
	const style = source.slice(source.indexOf("<style>"))
	expect(style).toMatch(/\[data-problem="error"\][^{]*\{[^}]*var\(--cc-danger\)/)
	expect(style).toMatch(/\[data-problem="warning"\][^{]*\{[^}]*var\(--cc-warning\)/)
	expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|\d(px|rem)\b/i)
})

const shopCard: Card = {
	...card,
	annualFee: {
		amount: 3_000_00,
		month: 3,
		waive: {
			rules: [
				{ goal: "times" as const, target: 1, shop: "Big C" },
				{ goal: "times" as const, target: 1, shop: "Lotus's" },
			],
			match: "any",
		},
	},
}

const submitNow = () => $("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))

const pick = (value: string) => {
	const select = $<HTMLSelectElement>('select[data-field="merchant"]')
	if (!select) throw new Error("no shop")
	select.value = value
	select.dispatchEvent(new Event("change", { bubbles: true }))
	flushSync()
}

const typeAmount = (value: string) => {
	const amount = $<HTMLInputElement>('input[name="amount"]')
	if (!amount) throw new Error("no amount")
	amount.value = value
	amount.dispatchEvent(new Event("input", { bubbles: true }))
	flushSync()
}

test("no shop field when the card has no waiver shops", () => {
	show()
	expect($('select[name="merchant"]')).toBeNull()
})

test("a card with waiver shops offers No shop then its shops, and saves the shop picked", () => {
	const saved = show({ card: shopCard })
	const select = $<HTMLSelectElement>('select[name="merchant"]')
	expect(select?.getAttribute("data-field")).toBe("merchant")
	const options = [...(select?.options ?? [])].map((o) => o.value)
	expect(options).toEqual(["", "Big C", "Lotus's"])
	typeAmount("120")
	pick("Big C")
	submitNow()
	expect(saved[0]?.merchant).toBe("Big C")
})

test("No shop saves no merchant key", () => {
	const saved = show({ card: shopCard })
	typeAmount("120")
	submitNow()
	expect(saved[0]).not.toHaveProperty("merchant")
})

test("editing keeps a shop no longer on the card, and clearing it removes the key", () => {
	const purchase: Purchase = {
		id: "p1",
		cardId: "5",
		date: "2026-10-20",
		amount: 50_00,
		note: "milk",
		merchant: "Tops",
		listId: "l1",
		addedAt: "2026-10-20T01:00:00.000Z",
	}
	const saved = show({ card: shopCard, purchase })
	const select = $<HTMLSelectElement>('select[name="merchant"]')
	expect([...(select?.options ?? [])].map((o) => o.value)).toEqual(["", "Big C", "Lotus's", "Tops"])
	expect(select?.value).toBe("Tops")
	submitNow()
	expect(saved[0]).toMatchObject({ merchant: "Tops", addedAt: purchase.addedAt })
	pick("")
	submitNow()
	expect(saved[1]).not.toHaveProperty("merchant")
	expect(saved[1]).toMatchObject({ id: "p1", note: "milk" })
})

test("a purchase with a shop shows the field even when the card has none", () => {
	const purchase: Purchase = { id: "p2", cardId: "5", date: "2026-10-20", amount: 50_00, note: "", merchant: "Tops" }
	show({ purchase })
	expect($<HTMLSelectElement>('select[name="merchant"]')?.value).toBe("Tops")
})
