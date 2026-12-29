import type { Card } from "#lib/domain/types"
import type { PurgedDetail } from "#lib/ui/purge"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import DeletePanel from "#components/organisms/DeletePanel.svelte"
import { defaultLocations } from "#lib/domain/locations"
import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { setLocale } from "#lib/i18n/index"
import { memoryStorage } from "#lib/storage/contract"
import { InMemoryRepository, type Repository } from "#lib/storage/repository"

/**
 * *Delete data* (RD-18, DD-252, DD-253) in the detail panel, as a filter sheet: kinds, older
 * than and strategy chips that recount, a table of what goes, a note on whose balance moves,
 * and a second ask in place.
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
 * Today is 2026-11-02, so 1 year keeps from 2025-11-02. Purchases a and b (2025-01) sit on a
 * statement the payment settles; c (2025-03) is older but its statement is unpaid, so it stays;
 * d (2026-07) is inside a year. A saved list of 2025-01-07 is older than a year.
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
	await repo.savePurchase({ id: "c", cardId: "kbank", date: "2025-03-05", amount: 50, note: "" })
	await repo.saveCardPayment({ id: "pay1", cardId: "kbank", date: "2025-02-10", amount: 200, status: "paid" })
	await repo.savePurchase({ id: "d", cardId: "kbank", date: "2026-07-05", amount: 10, note: "" })
	await repo.savePurchaseList({ id: "old", date: "2025-01-07", status: "saved", lines: [] })
	return repo
}

const show = async (repo: Repository, storage: Storage = memoryStorage()) => {
	document.body.innerHTML = ""
	const deleted: (PurgedDetail | { everything: true })[] = []
	mounted = mount(DeletePanel, {
		target: document.body,
		props: { repo, storage, today: "2026-11-02", ondeleted: (detail) => deleted.push(detail) },
	})
	await settle()
	const root = document.body
	const find = (selector: string) => root.querySelector<HTMLElement>(selector)
	return {
		root,
		deleted,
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

/** The chips of a section, each with whether it is picked. */
const chips = (root: HTMLElement, name: string) =>
	[...root.querySelectorAll<HTMLElement>(`[data-${name}]`)].map((chip) => [
		chip.getAttribute(`data-${name}`),
		chip.getAttribute("aria-pressed"),
	])

/** The table: each kind with its count and line. */
const rows = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-kind-row]")].map((row) => [
		row.getAttribute("data-kind-row"),
		row.querySelector(".count-badge")?.textContent?.trim(),
		row.querySelector(".a-sub, .kind-row__text small")?.textContent?.trim() || null,
	])

const apply = (find: (selector: string) => HTMLElement | null) => find('[data-action="apply"]') as HTMLButtonElement

test("opens on the old records, a year, Paid off only, and counts what would go", async () => {
	const { root, find } = await show(await populated())
	const legends = [...root.querySelectorAll(".filter-group > legend")].map((legend) => legend.textContent?.trim())
	expect(legends).toEqual(["Kinds", "Older than", "Strategy"])
	expect(chips(root, "kind")).toEqual([
		["cards", "false"],
		["purchases", "true"],
		["payments", "true"],
		["lists", "true"],
	])
	expect(chips(root, "older")).toEqual([
		["6m", "false"],
		["1y", "true"],
		["3y", "false"],
		["all", "false"],
		["custom", "false"],
	])
	expect(chips(root, "way")).toEqual([
		["paid", "true"],
		["all", "false"],
	])
	expect(rows(root)).toEqual([
		["purchases", "2", "Paid off, from before 02 Nov 2025"],
		["payments", "1", "That paid them off, from before 02 Nov 2025"],
		["lists", "1", "Saved, from before 02 Nov 2025"],
	])
	expect(find('[data-note="steady"]')).not.toBeNull()
	expect(apply(find).textContent?.trim()).toBe("Delete 4 records…")
	expect(apply(find).getAttribute("data-variant")).toBe("danger")
	expect(find('[data-action="reset"]')?.textContent?.trim()).toBe("Reset")
})

test("a kind's row opens on its records, as Restore's preview does", async () => {
	const { root } = await show(await populated())
	const head = root.querySelector<HTMLButtonElement>('[data-kind-row="purchases"] button.a-hit')
	expect(head?.getAttribute("aria-expanded")).toBe("false")
	head?.click()
	await settle()
	expect(head?.getAttribute("aria-expanded")).toBe("true")
	const items = [...root.querySelectorAll<HTMLElement>('[data-kind-row="purchases"] [data-act]')].map((item) => [
		item.getAttribute("data-act"),
		item.querySelector(".r-label")?.textContent?.trim(),
		item.querySelector(".r-badge")?.textContent?.trim(),
	])
	expect(items).toEqual([
		["delete", "05 Jan 2025 · ฿1.00 · KBank Visa", "Delete"],
		["delete", "06 Jan 2025 · ฿1.00 · KBank Visa", "Delete"],
	])
})

test("Paid off only takes purchases and their payments together, whichever is ticked", async () => {
	const { root, click } = await show(await populated())
	await click('[data-kind="payments"]')
	await click('[data-kind="lists"]')
	expect(rows(root).map((row) => [row[0], row[1]])).toEqual([
		["purchases", "2"],
		["payments", "1"],
	])
})

test("choosing 6 months recounts, a picked age stays picked, and All reaches every date", async () => {
	const { root, click } = await show(await populated())
	await click('[data-older="6m"]')
	expect(rows(root)[0]).toEqual(["purchases", "2", "Paid off, from before 02 May 2026"])
	await click('[data-older="6m"]')
	expect(chips(root, "older")[0]).toEqual(["6m", "true"])
	await click('[data-older="all"]')
	expect(rows(root)[0]?.[2]).toBe("Paid off, at any date")
})

test("custom with no day says so on the date, and the delete waits", async () => {
	const { root, click, find } = await show(await populated())
	await click('[data-older="custom"]')
	const input = root.querySelector<HTMLInputElement>('input[name="before"]')
	expect(input?.getAttribute("data-problem")).toBe("error")
	expect(input?.getAttribute("aria-invalid")).toBe("true")
	expect(root.querySelector(".field-problem")?.textContent?.trim()).toBe("Pick a day.")
	expect(apply(find).disabled).toBe(true)
})

test("its messages sit in one banner over the buttons", async () => {
	const { root } = await show(await populated())
	expect(root.querySelector('.data-foot > .data-banner [data-note="steady"]')).not.toBeNull()
	expect(root.querySelector(".filter-panel [data-note]")).toBeNull()
})

test("custom asks for the day records are older than", async () => {
	const { root, click } = await show(await populated())
	await click('[data-older="custom"]')
	const input = root.querySelector<HTMLInputElement>('input[name="before"]')
	expect(input).not.toBeNull()
	if (!input) return
	input.value = "2025-01-06"
	input.dispatchEvent(new Event("input", { bubbles: true }))
	await settle()
	expect(rows(root)[2]).toEqual(["lists", "0", "Saved, from before 06 Jan 2025"])
	expect(input.hasAttribute("data-problem")).toBe(false)
})

test("Everything matching, payments alone: names each card whose balance moves, from what to what", async () => {
	const { root, click, find } = await show(await populated())
	await click('[data-way="all"]')
	await click('[data-kind="purchases"]')
	await click('[data-kind="lists"]')
	expect(rows(root)).toEqual([["payments", "1", "Paid, from before 02 Nov 2025 · planned ones stay"]])
	const lines = [...root.querySelectorAll<HTMLElement>('[data-note="shifts"] li')].map((li) =>
		li.textContent?.replace(/\s+/g, " ").trim(),
	)
	expect(lines).toEqual(["KBank Visa [kbank] Owed ฿0.60 → ฿2.60"])
	expect(find('[data-note="steady"]')).toBeNull()
})

test("Everything matching, every purchase and payment of any date: the card starts over, so nothing moves", async () => {
	const { click, find } = await show(await populated())
	await click('[data-way="all"]')
	await click('[data-older="all"]')
	expect(find('[data-note="shifts"]')).toBeNull()
	expect(find('[data-note="steady"]')).not.toBeNull()
})

test("ticking Cards and places means everything: every kind, no date, no strategy", async () => {
	const { root, click, find } = await show(await populated())
	await click('[data-kind="cards"]')
	expect(chips(root, "kind").every((chip) => chip[1] === "true")).toBe(true)
	expect(root.querySelector("[data-older]")).toBeNull()
	expect(root.querySelector("[data-way]")).toBeNull()
	expect(rows(root).map((row) => [row[0], row[1]])).toEqual([
		["cards", "1"],
		["purchases", "4"],
		["payments", "1"],
		["lists", "1"],
	])
	expect(apply(find).textContent?.trim()).toBe("Delete everything…")
	// Unticking it goes back to the start.
	await click('[data-kind="cards"]')
	expect(chips(root, "kind")[0]).toEqual(["cards", "false"])
})

test("everything asks once more, then resets the browser and says so", async () => {
	const repo = await populated()
	const { click, find, deleted } = await show(repo)
	await click('[data-kind="cards"]')
	await click('[data-action="apply"]')
	expect(find('[data-note="ask"]')?.textContent).toContain("Delete every record in this browser?")
	expect(deleted).toEqual([])
	await click('[data-action="apply"]')
	expect(deleted).toEqual([{ everything: true }])
	expect(find('.data-foot [data-note="done"]')?.textContent?.trim()).toBe("All data deleted.")
	expect(await repo.listCards()).toEqual([])
	expect((await repo.listLocations()).length).toBeGreaterThan(0)
})

test("Delete N records asks in place, Keep takes it back, and a second press deletes and hands back what went", async () => {
	const repo = await populated()
	const { click, find, deleted } = await show(repo)
	await click('[data-action="apply"]')
	expect(find('[data-note="ask"]')?.textContent).toBe("Delete 4 records from before 02 Nov 2025? This can't be undone.")
	expect(apply(find).textContent?.trim()).toBe("Delete 4 records")
	await click('[data-action="keep"]')
	expect(find('[data-note="ask"]')).toBeNull()

	await click('[data-action="apply"]')
	await click('[data-action="apply"]')
	expect(deleted).toEqual([{ before: "2025-11-02", purchases: 2, payments: 1, lists: 1 }])
	// The panel stays open, says what went, and counts again.
	expect(find('.data-foot [data-note="done"]')?.textContent?.trim()).toBe(
		"Deleted 2 purchases, 1 payment and 1 purchase list from before 02 Nov 2025.",
	)
	expect(apply(find).textContent?.trim()).toBe("Nothing to delete")
	expect((await repo.listPurchases("kbank")).map((p) => p.id).sort()).toEqual(["c", "d"])
})

test("changing a chip while asking goes back to the first button", async () => {
	const { click, find } = await show(await populated())
	await click('[data-action="apply"]')
	await click('[data-older="3y"]')
	expect(find('[data-note="ask"]')).toBeNull()
})

test("Reset goes back to the start", async () => {
	const { root, click } = await show(await populated())
	await click('[data-kind="lists"]')
	await click('[data-older="6m"]')
	await click('[data-way="all"]')
	await click('[data-action="reset"]')
	expect(chips(root, "kind").map((chip) => chip[1])).toEqual(["false", "true", "true", "true"])
	expect(chips(root, "older")[1]).toEqual(["1y", "true"])
	expect(chips(root, "way")[0]).toEqual(["paid", "true"])
})

test("with nothing ticked the button says so and waits", async () => {
	const { click, find } = await show(await populated())
	for (const kind of ["purchases", "payments", "lists"]) await click(`[data-kind="${kind}"]`)
	expect(apply(find).disabled).toBe(true)
	expect(apply(find).textContent?.trim()).toBe("Tick what to delete")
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
	const { find } = await show(repo)
	expect(apply(find).disabled).toBe(true)
	expect(apply(find).textContent).toContain("Counting…")
	release()
	await settle()
	expect(apply(find).textContent).toContain("Delete 4 records…")
})

test("a failed delete shows why, stops waiting and counts again before a retry", async () => {
	const repo = await populated()
	const { click, find, deleted } = await show(repo)
	repo.deletePurchase = () => Promise.reject(new Error("storage full"))
	await click('[data-action="apply"]')
	await click('[data-action="apply"]')
	await settle()
	expect(find('[role="alert"]')?.textContent).toContain("storage full")
	expect(deleted).toEqual([])
	expect(apply(find).disabled).toBe(false)
	expect(apply(find).textContent).toContain("Delete 4 records…")
})

test("reads in Thai", async () => {
	setLocale("th")
	const { root } = await show(await populated())
	expect(root.querySelector(".filter-group > legend")?.textContent?.trim()).toBe("ประเภท")
})
