import type { Card, Purchase } from "#lib/domain/types"

import { readFile } from "node:fs/promises"
import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import PurchaseForm from "#components/organisms/PurchaseForm.svelte"

/**
 * The purchase form on its own, as the card panel shows it in place of the card (RD-24): no
 * sheet around it, and a _Cancel_ back to the card. The fields are `PurchaseSheet`'s, tested there.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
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

test("the look is drawn with the cc tokens only", async () => {
	const source = await readFile("src/components/organisms/PurchaseForm.svelte", "utf8")
	const style = source.slice(source.indexOf("<style>"))
	expect(style).toContain(".warning")
	expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|\d(px|rem)\b/i)
})

const shopCard: Card = {
	...card,
	annualFee: {
		amount: 3_000_00,
		month: 3,
		waive: {
			rules: [
				{ goal: "times" as const, target: 1, shopId: "s1" },
				{ goal: "times" as const, target: 1, shopId: "s2" },
			],
			match: "any",
		},
	},
	shops: [
		{ id: "s1", name: "Big C" },
		{ id: "s2", name: "Lotus's" },
		{ id: "s3", name: "Tops" },
	],
}

/** The same shops on a card whose fee was turned off: none offered, but a purchase's own still shows. */
const feeOff: Card = { ...card, shops: shopCard.shops ?? [] }

const submit = () => $("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))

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

test("no shop field when the card has no shops, or no fee to waive", () => {
	show()
	expect($('select[name="merchant"]')).toBeNull()
	show({ card: feeOff })
	expect($('select[name="merchant"]')).toBeNull()
})

test("a card with waiver shops offers No shop then its shops, and saves the shop picked", () => {
	const saved = show({ card: shopCard })
	const select = $<HTMLSelectElement>('select[name="merchant"]')
	expect(select?.getAttribute("data-field")).toBe("merchant")
	const options = [...(select?.options ?? [])].map((o) => [o.value, o.textContent?.trim()])
	expect(options).toEqual([
		["", "No shop"],
		["s1", "Big C"],
		["s2", "Lotus's"],
		["s3", "Tops"],
	])
	typeAmount("120")
	pick("s1")
	submit()
	expect(saved[0]?.shopId).toBe("s1")
})

test("No shop saves no shop key", () => {
	const saved = show({ card: shopCard })
	typeAmount("120")
	submit()
	expect(saved[0]).not.toHaveProperty("shopId")
})

test("editing keeps the shop picked, clearing it removes the key, and a logged fee keeps its mark", () => {
	const purchase: Purchase = {
		id: "p1",
		cardId: "5",
		date: "2026-10-20",
		amount: 50_00,
		note: "milk",
		shopId: "s3",
		listId: "l1",
		addedAt: "2026-10-20T01:00:00.000Z",
		annualFee: true,
	}
	const saved = show({ card: shopCard, purchase })
	const select = $<HTMLSelectElement>('select[name="merchant"]')
	expect(select?.value).toBe("s3")
	submit()
	expect(saved[0]).toMatchObject({ shopId: "s3", addedAt: purchase.addedAt, annualFee: true })
	pick("")
	submit()
	expect(saved[1]).not.toHaveProperty("shopId")
	expect(saved[1]).toMatchObject({ id: "p1", note: "milk" })
})

test("a purchase at a shop shows it on a card whose fee is off", () => {
	const purchase: Purchase = { id: "p2", cardId: "5", date: "2026-10-20", amount: 50_00, note: "", shopId: "s3" }
	show({ card: feeOff, purchase })
	const select = $<HTMLSelectElement>('select[name="merchant"]')
	expect(select?.value).toBe("s3")
	expect(select?.selectedOptions[0]?.textContent?.trim()).toBe("Tops")
})
