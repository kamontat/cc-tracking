import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import ExportPanel from "#components/organisms/ExportPanel.svelte"
import { defaultLocations } from "#lib/domain/locations"
import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { setLocale } from "#lib/i18n/index"
import { sampleCard, sampleCardPayment, sampleLimitGroup, samplePurchase } from "#lib/storage/contract"
import { InMemoryRepository } from "#lib/storage/repository"

/**
 * *Export a copy* (DD-253) in the detail panel: kinds and period chips, the copy as a table, and
 * Copy and Download at the foot.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const settle = async () => {
	for (let i = 0; i < 8; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const populated = async () => {
	const repo = new InMemoryRepository()
	for (const record of defaultLocations(DEFAULT_SETTINGS)) await repo.saveLocation(record)
	await repo.saveLimitGroup(sampleLimitGroup())
	await repo.saveCard(sampleCard())
	await repo.savePurchase(samplePurchase({ id: "old", date: "2025-01-03" }))
	await repo.savePurchase(samplePurchase({ id: "new", date: "2026-12-01" }))
	await repo.saveCardPayment(sampleCardPayment())
	return repo
}

const show = async (repo: InMemoryRepository) => {
	const saved: [string, string][] = []
	mounted = mount(ExportPanel, {
		target: document.body,
		props: {
			repo,
			today: "2026-12-29",
			save: (filename: string, text: string) => saved.push([filename, text]),
		},
	})
	await settle()
	const root = document.body
	return {
		root,
		saved,
		/** The banner's success line, when there is one. */
		done: () => root.querySelector('.data-foot [data-note="done"]')?.textContent?.trim() ?? null,
		click: async (selector: string) => {
			const target = root.querySelector<HTMLElement>(selector)
			if (!target) throw new Error(`no ${selector}`)
			target.click()
			await settle()
		},
	}
}

const chips = (root: HTMLElement, name: string) =>
	[...root.querySelectorAll<HTMLButtonElement>(`button[data-${name}]`)].map((chip) => [
		chip.getAttribute(`data-${name}`),
		chip.getAttribute("aria-pressed"),
		chip.disabled,
	])

const rows = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-kind-row]")].map((row) => [
		row.getAttribute("data-kind-row"),
		row.querySelector(".count-badge")?.textContent?.trim(),
	])

test("opens on every kind at any date, and the whole copy as a table", async () => {
	const { root } = await show(await populated())
	const legends = [...root.querySelectorAll(".filter-group > legend")].map((legend) => legend.textContent?.trim())
	expect(legends).toEqual(["Kinds", "Period"])
	expect(chips(root, "kind")).toEqual([
		["cards", "true", false],
		["purchases", "true", false],
		["payments", "true", false],
		["lists", "true", false],
	])
	// No line under the kinds: what the panel says is in its banner.
	expect(root.querySelector(".filter-panel [data-note]")).toBeNull()
	expect(root.querySelector('.data-foot [data-note="file"]')).not.toBeNull()
	expect(rows(root)).toEqual([
		["cards", "1"],
		["purchases", "2"],
		["payments", "1"],
		["lists", "0"],
	])
	const buttons = [...root.querySelectorAll<HTMLElement>(".filter-footer > button")].map((b) =>
		b.getAttribute("data-action"),
	)
	expect(buttons).toEqual(["reset", "copy", "apply"])
})

test("cards only: untick the records, and the copy and its file say so", async () => {
	const { root, click, saved, done } = await show(await populated())
	expect(done()).toBeNull()
	for (const kind of ["purchases", "payments", "lists"]) await click(`button[data-kind="${kind}"]`)
	expect(chips(root, "kind")[0]).toEqual(["cards", "true", false])
	expect(rows(root)).toEqual([["cards", "1"]])
	// Cards are not dated, so the period goes.
	expect(root.querySelector("button[data-period]")).toBeNull()
	expect(root.querySelector('[data-note="file"]')?.textContent).toContain("cc-tracking-cards-")
	expect(root.querySelector('[data-note="file"]')?.textContent).toContain(
		"Restoring it changes only cards, limit groups, locations and owners.",
	)
	await click('[data-action="apply"]')
	const [[filename, text] = ["", ""]] = saved
	expect(filename).toMatch(/^cc-tracking-cards-\d{4}-\d{2}-\d{2}\.json$/)
	const copy = JSON.parse(text)
	expect(copy.scope).toEqual({ kinds: ["cards"] })
	expect(copy.purchases).toEqual([])
	// The panel stays open and says so in its banner, until the filter changes.
	expect(done()).toBe(`Downloaded ${filename}.`)
	await click('button[data-kind="purchases"]')
	expect(done()).toBeNull()
})

test("a record needs its card: ticking one ticks cards, and unticking cards unticks every record", async () => {
	const { root, click } = await show(await populated())
	await click('button[data-kind="cards"]')
	expect(chips(root, "kind").map((chip) => chip[1])).toEqual(["false", "false", "false", "false"])
	await click('button[data-kind="payments"]')
	expect(chips(root, "kind").map((chip) => chip[1])).toEqual(["true", "false", "true", "false"])
})

test("a custom period with its end before its start says so on the date, and waits", async () => {
	const { root, click } = await show(await populated())
	await click('button[data-period="custom"]')
	expect(root.querySelector('input[name="from"]')?.getAttribute("data-problem")).toBe("error")
	const set = (name: string, value: string) => {
		const input = root.querySelector<HTMLInputElement>(`input[name="${name}"]`)
		if (!input) throw new Error(`no ${name}`)
		input.value = value
		input.dispatchEvent(new Event("input", { bubbles: true }))
	}
	set("from", "2026-12-01")
	set("to", "2026-01-01")
	await settle()
	expect(root.querySelector('input[name="to"]')?.getAttribute("data-problem")).toBe("error")
	expect(root.querySelector(".field-problem")?.textContent?.trim()).toBe("The end comes before the start.")
	expect(root.querySelector<HTMLButtonElement>('[data-action="apply"]')?.disabled).toBe(true)
})

test("a period keeps only the records dated in it", async () => {
	const { root, click } = await show(await populated())
	await click('button[data-period="3m"]')
	expect(rows(root).find((row) => row[0] === "purchases")).toEqual(["purchases", "1"])
})

test("unticking every kind leaves nothing to export", async () => {
	const { root, click } = await show(await populated())
	for (const kind of ["purchases", "payments", "lists", "cards"]) await click(`button[data-kind="${kind}"]`)
	expect(root.querySelector('[data-note="pick"]')).not.toBeNull()
	expect(root.querySelector<HTMLButtonElement>('[data-action="apply"]')?.disabled).toBe(true)
	await click('[data-action="reset"]')
	expect(chips(root, "kind").every((chip) => chip[1] === "true")).toBe(true)
})

test("Copy writes the copy as compact JSON, where the browser can", async () => {
	const written: string[] = []
	const original = Object.getOwnPropertyDescriptor(navigator, "clipboard")
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { writeText: async (text: string) => void written.push(text) },
	})
	try {
		const { click, done } = await show(await populated())
		await click('[data-action="copy"]')
		expect(written).toHaveLength(1)
		expect(written[0]).not.toContain("\n")
		expect(JSON.parse(written[0] ?? "{}").version).toBe(9)
		expect(done()).toBe("Copied the copy as text, to paste into another browser.")
	} finally {
		if (original) Object.defineProperty(navigator, "clipboard", original)
		else delete (navigator as { clipboard?: unknown }).clipboard
	}
})

test("downloading or copying the whole copy stamps today as the last export; a part does not (DD-258)", async () => {
	globalThis.localStorage.clear()
	const { click } = await show(await populated())
	await click('button[data-kind="lists"]')
	await click('[data-action="apply"]')
	expect(globalThis.localStorage.getItem("cc:last-export")).toBeNull()
	await click('[data-action="reset"]')
	await click('[data-action="apply"]')
	expect(globalThis.localStorage.getItem("cc:last-export")).toBe("2026-12-29")
	globalThis.localStorage.clear()
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	const original = Object.getOwnPropertyDescriptor(navigator, "clipboard")
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } })
	try {
		await show(await populated()).then((shown) => shown.click('[data-action="copy"]'))
		expect(globalThis.localStorage.getItem("cc:last-export")).toBe("2026-12-29")
	} finally {
		if (original) Object.defineProperty(navigator, "clipboard", original)
		else delete (navigator as { clipboard?: unknown }).clipboard
	}
})
