import type { Card } from "#lib/domain/types"
import type { PurgedDetail } from "#lib/ui/purge"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import PurgeSheet from "#components/organisms/PurgeSheet.svelte"
import { defaultLocations } from "#lib/domain/locations"
import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { setLocale } from "#lib/i18n/index"
import { InMemoryRepository, type Repository } from "#lib/storage/repository"

/**
 * *Clean old data* (RD-18, DD-252) in a sheet: a *Keep balances* or *By type* switch, age chips
 * and ticks that recount, a note on what stays or on whose balance moves, and a second ask.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const settle = async () => {
	for (let i = 0; i < 5; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const card: Card = {
	id: "kbank",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	comment: "",
	archived: false,
}

/**
 * Today is 2026-11-02, so 1y keeps from 2025-11-02. Purchases a and b (2025-01) sit on a
 * statement the payment settles; c (2025-03) is older but its statement is unpaid, so it stays;
 * d (2026-07) is inside 1y and 6m. A saved list of 2025-01-07 is older than a year.
 */
const populated = async (): Promise<InMemoryRepository> => {
	const repo = new InMemoryRepository()
	for (const record of defaultLocations(DEFAULT_SETTINGS)) await repo.saveLocation(record)
	await repo.saveCard(card)
	for (const [id, date] of [
		["a", "2025-01-05"],
		["b", "2025-01-06"],
	] as const)
		await repo.savePurchase({ id, cardId: "kbank", date, amount: 100, note: "" })
	// Statement of 2025-03 is never paid, so it stays.
	await repo.savePurchase({ id: "c", cardId: "kbank", date: "2025-03-05", amount: 50, note: "" })
	await repo.saveCardPayment({ id: "pay1", cardId: "kbank", date: "2025-02-10", amount: 200, status: "paid" })
	await repo.savePurchase({ id: "d", cardId: "kbank", date: "2026-07-05", amount: 10, note: "" })
	await repo.savePurchaseList({ id: "old", date: "2025-01-07", status: "saved", lines: [] })
	return repo
}

const show = async (repo: Repository) => {
	document.body.innerHTML = ""
	const purged: PurgedDetail[] = []
	let closed = 0
	mounted = mount(PurgeSheet, {
		target: document.body,
		props: {
			repo,
			today: "2026-11-02",
			onpurged: (detail: PurgedDetail) => purged.push(detail),
			onclose: () => {
				closed += 1
			},
		},
	})
	await settle()
	const root = document.body
	const find = (selector: string) => root.querySelector<HTMLElement>(selector)
	return {
		root,
		purged,
		closed: () => closed,
		find,
		text: () => root.textContent?.replace(/\s+/g, " ") ?? "",
		click: async (selector: string) => {
			const button = find(selector)
			if (!button) throw new Error(`no ${selector}`)
			button.click()
			await settle()
		},
	}
}

const ticked = (find: (s: string) => HTMLElement | null, kind: string) =>
	(find(`input[data-kind="${kind}"]`) as HTMLInputElement | null)?.checked

const tick = async (find: (s: string) => HTMLElement | null, kind: string) => {
	const box = find(`input[data-kind="${kind}"]`) as HTMLInputElement | null
	if (!box) throw new Error(`no tick ${kind}`)
	box.click()
	await settle()
}

test("opens on Keep balances and 1 year, both kinds ticked, and counts what would go", async () => {
	const { find, text } = await show(await populated())
	expect(find("dialog")?.hasAttribute("open")).toBe(true)
	expect(find("dialog h2")?.textContent?.trim()).toBe("Clean old data")
	expect(find('[data-action="pick-balanced"]')?.getAttribute("aria-pressed")).toBe("true")
	expect(find('[data-action="pick-byType"]')?.getAttribute("aria-pressed")).toBe("false")
	expect(find('[data-age="1y"]')?.getAttribute("aria-pressed")).toBe("true")
	expect(find('[data-age="6m"]')?.getAttribute("data-variant")).toBe("quiet")
	expect(text()).toContain("From before 02 Nov 2025")
	expect(ticked(find, "pairs")).toBe(true)
	expect(ticked(find, "lists")).toBe(true)
	expect(find('[data-row="pairs"]')?.textContent?.replace(/\s+/g, " ")).toContain(
		"Paid purchases and their payments 2 purchases · 1 payment",
	)
	expect(find('[data-row="lists"]')?.textContent?.replace(/\s+/g, " ")).toContain("Purchase lists 1")
	expect(find('[data-note="steady"]')?.textContent).toBe("Owed, credit and room stay the same on every card.")
	expect(find('[data-action="ask"]')?.textContent).toContain("Delete 4 records…")
})

test("Keep balances says how many older purchases stay on unpaid statements", async () => {
	const { text } = await show(await populated())
	expect(text()).toContain("1 older purchase stays: its statement isn't fully paid.")
})

test("unticking the lists keeps them out of the count", async () => {
	const { find } = await show(await populated())
	await tick(find, "lists")
	expect(find('[data-action="ask"]')?.textContent).toContain("Delete 3 records…")
})

test("choosing 6 months recounts", async () => {
	const { click, text } = await show(await populated())
	await click('[data-age="6m"]')
	expect(text()).toContain("From before 02 May 2026")
	expect(text()).toContain("2 purchases · 1 payment")
})

test("with nothing to delete the danger button is disabled and says so", async () => {
	const { click, find, text } = await show(await populated())
	await click('[data-age="3y"]')
	expect(text()).toContain("Nothing is older than 3 years.")
	const button = find('[data-action="ask"]') as HTMLButtonElement
	expect(button.disabled).toBe(true)
	expect(button.textContent).toContain("Nothing to delete")
	expect(button.getAttribute("data-variant")).toBe("danger")
})

test("By type starts with nothing ticked and asks for a tick", async () => {
	const { click, find } = await show(await populated())
	await click('[data-action="pick-byType"]')
	for (const kind of ["purchases", "payments", "lists"]) expect(ticked(find, kind)).toBe(false)
	expect(find('[data-row="purchases"]')?.textContent?.replace(/\s+/g, " ")).toContain("Purchases 3")
	expect(find('[data-row="payments"]')?.textContent?.replace(/\s+/g, " ")).toContain("Payments 1")
	const button = find('[data-action="ask"]') as HTMLButtonElement
	expect(button.disabled).toBe(true)
	expect(button.textContent).toContain("Tick what to delete")
})

test("By type, payments alone: names each card whose balance moves, and by how much", async () => {
	const { click, find } = await show(await populated())
	await click('[data-action="pick-byType"]')
	await tick(find, "payments")
	const warn = find('[data-note="shifts"]')
	expect(warn?.textContent?.replace(/\s+/g, " ")).toContain("Balances will change.")
	const lines = [...(warn?.querySelectorAll("[data-card]") ?? [])].map((el) =>
		el.textContent?.replace(/\s+/g, " ").trim(),
	)
	expect(lines).toEqual(["KBank Visa [kbank] Owed +฿2.00"])
	expect(find('[data-action="ask"]')?.textContent).toContain("Delete 1 record…")
})

test("By type, lists alone: balances stay, and it says so", async () => {
	const { click, find } = await show(await populated())
	await click('[data-action="pick-byType"]')
	await tick(find, "lists")
	expect(find('[data-note="shifts"]')).toBeNull()
	expect(find('[data-note="steady"]')?.textContent).toBe("Owed, credit and room stay the same on every card.")
})

test("By type, purchases and payments: deletes every one of them before the cutoff", async () => {
	const repo = await populated()
	const { click, find, purged } = await show(repo)
	await click('[data-action="pick-byType"]')
	await tick(find, "purchases")
	await tick(find, "payments")
	await click('[data-action="ask"]')
	await click('[data-action="yes"]')
	await new Promise((resolve) => setTimeout(resolve, 400))
	flushSync()
	expect(purged).toEqual([{ age: "1y", purchases: 3, payments: 1, lists: 0 }])
	expect((await repo.listPurchases("kbank")).map((p) => p.id)).toEqual(["d"])
	expect(await repo.listCardPayments("kbank")).toEqual([])
})

test("Delete N records swaps to a second ask, and Keep them swaps back", async () => {
	const { click, find, text } = await show(await populated())
	await click('[data-action="ask"]')
	expect(text()).toContain("This can't be undone.")
	expect(find('[data-action="yes"]')?.textContent).toContain("Yes, delete 4")
	expect(find('[data-action="ask"]')).toBeNull()
	await click('[data-action="keep"]')
	expect(find('[data-action="ask"]')).not.toBeNull()
	expect(find('[data-action="yes"]')).toBeNull()
})

test("Yes applies the plan and hands back what went, staying busy until the sheet is gone", async () => {
	const repo = await populated()
	const { click, find, purged } = await show(repo)
	await click('[data-action="ask"]')
	await click('[data-action="yes"]')
	await new Promise((resolve) => setTimeout(resolve, 400))
	flushSync()
	expect(purged).toEqual([{ age: "1y", purchases: 2, payments: 1, lists: 1 }])
	expect((await repo.listPurchases("kbank")).map((p) => p.id).sort()).toEqual(["c", "d"])
	expect(await repo.listPurchaseLists()).toEqual([])
	// No second apply during the exit animation.
	expect((find('[data-action="yes"]') as HTMLButtonElement | null)?.disabled).toBe(true)
})

test("switching language on the second ask keeps it", async () => {
	const { click, find } = await show(await populated())
	await click('[data-action="ask"]')
	setLocale("th")
	await settle()
	expect(find('[data-action="yes"]')).not.toBeNull()
	expect(find('[data-action="yes"]')?.textContent).toContain("ใช่")
})

test("changing the age, a tick or the way while asking goes back to the first button", async () => {
	const { click, find } = await show(await populated())
	await click('[data-action="ask"]')
	await click('[data-age="6m"]')
	expect(find('[data-action="ask"]')).not.toBeNull()
	await click('[data-action="ask"]')
	await tick(find, "lists")
	expect(find('[data-action="ask"]')).not.toBeNull()
	await click('[data-action="ask"]')
	await click('[data-action="pick-byType"]')
	expect(find('[data-action="yes"]')).toBeNull()
})

test("while the first count is under way the button waits, rather than saying nothing is there", async () => {
	const repo = await populated()
	let release = () => {}
	const listCards = repo.listCards.bind(repo)
	const gate = new Promise<void>((resolve) => {
		release = resolve
	})
	repo.listCards = async () => {
		await gate
		return listCards()
	}
	const { find, text } = await show(repo)
	const button = find('[data-action="ask"]') as HTMLButtonElement
	expect(button.disabled).toBe(true)
	expect(button.textContent).toContain("Counting…")
	expect(text()).not.toContain("Nothing")

	release()
	await settle()
	expect(find('[data-action="ask"]')?.textContent).toContain("Delete 4 records…")
})

test("a failed apply shows why, stops waiting and counts again before a retry", async () => {
	const repo = await populated()
	const { click, find, purged } = await show(repo)
	let counts = 0
	const listStatementDates = repo.listStatementDates.bind(repo)
	repo.listStatementDates = (cardId: string) => {
		counts += 1
		return listStatementDates(cardId)
	}
	repo.deletePurchase = () => Promise.reject(new Error("storage full"))
	await click('[data-action="ask"]')
	await click('[data-action="yes"]')
	await settle()

	expect(find('[role="alert"]')?.textContent).toContain("storage full")
	expect(purged).toEqual([])
	// Counted again: the second ask is gone and the first button offers what is there now.
	expect(counts).toBeGreaterThan(0)
	const ask = find('[data-action="ask"]') as HTMLButtonElement
	expect(ask.disabled).toBe(false)
	expect(ask.textContent).toContain("Delete 4 records…")
})

test("Close asks the page to close it", async () => {
	const { click, closed } = await show(await populated())
	await click('[data-action="close"]')
	expect(closed()).toBe(1)
})
