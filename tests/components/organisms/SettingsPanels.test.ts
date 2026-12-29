import type { Card } from "#lib/domain/types"

import { createRawSnippet, flushSync, mount, unmount } from "svelte"
import { afterEach, describe, expect, test } from "vitest"

import SettingsPanels from "#components/organisms/SettingsPanels.svelte"
import { defaultLocations } from "#lib/domain/locations"
import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { setLocale } from "#lib/i18n/index"
import { memoryStorage } from "#lib/storage/contract"
import { LocalStorageRepository } from "#lib/storage/local"
import { InMemoryRepository, type Repository } from "#lib/storage/repository"
import { SEED_KEY } from "#lib/storage/seed-locations"
import { exportBackup, parseAnyBackup } from "#lib/storage/transfer-backup"
import { developerMode, setDeveloperMode } from "#lib/ui/developer-mode.svelte"
import { experiments } from "#lib/ui/experiments.svelte"
import { fakeHistory } from "../../lib/ui/fake-history"

/**
 * The Settings page's island (RD-19): Data, Display and Locations and owners in the main column,
 * Experiments, Developer and About beside them, each a heading over one `.set` panel. The Data
 * section's rows open Export, Restore and Delete in the detail panel (DD-253).
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const settle = async () => {
	for (let i = 0; i < 20; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const slot = (html: string) => createRawSnippet(() => ({ render: () => html }))

/** The address the last `show` started on, with every move the page made. */
let history = fakeHistory("/settings")

const show = async (repo: Repository = new InMemoryRepository(), storage?: Storage, start = "/settings") => {
	document.body.innerHTML = ""
	history = fakeHistory(start)
	mounted = mount(SettingsPanels, {
		target: document.body,
		props: {
			open: async () => ({ ok: true as const, repo }),
			address: history.bar,
			display: slot('<div class="set-row" data-row="language"></div>'),
			about: slot('<dl data-slot="about"></dl>'),
			...(storage ? { storage } : {}),
		},
	})
	await settle()
	return document.body
}

const flat = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""

const banner = (root: HTMLElement) => flat(root.querySelector(".error-banner p"))

/** The open data panel's success line, in its banner. */
const importStatus = (root: HTMLElement) => flat(root.querySelector('.detail-panel .data-banner [data-note="done"]'))

const row = (root: HTMLElement, name: string): HTMLElement => {
	const found = root.querySelector<HTMLElement>(`.set-row[data-row="${name}"]`)
	if (!found) throw new Error(`no ${name} row`)
	return found
}

const press = async (el: HTMLElement) => {
	el.click()
	await settle()
}

/** Swaps in a stub `navigator.clipboard` for the length of `run`. */
const withClipboard = async (
	clipboard: Partial<Pick<Clipboard, "readText" | "writeText">>,
	run: () => Promise<void>,
) => {
	const original = Object.getOwnPropertyDescriptor(navigator, "clipboard")
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard })
	try {
		await run()
	} finally {
		if (original) Object.defineProperty(navigator, "clipboard", original)
		else delete (navigator as { clipboard?: unknown }).clipboard
	}
}

const sampleCard: Card = {
	id: "k1",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	comment: "",
	archived: false,
	limitGroupId: "pool",
}

/** A repository holding the three starting location records, as startup seeds them. */
const seeded = async <R extends Repository>(repo: R): Promise<R> => {
	for (const record of defaultLocations(DEFAULT_SETTINGS)) await repo.saveLocation(record)
	return repo
}

/** A card, its group, two purchases and a setting: something for a reset to count and delete. */
const populated = async <R extends Repository>(repo: R): Promise<R> => {
	await seeded(repo)
	await repo.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1 })
	await repo.saveCard({ ...sampleCard, limitGroupId: "pool" })
	await repo.savePurchase({ id: "p1", cardId: "k1", date: "2026-09-05", amount: 100, note: "" })
	await repo.savePurchase({ id: "p2", cardId: "k1", date: "2026-09-06", amount: 100, note: "" })
	await repo.saveSettings({ purchaseLocations: ["bangkok"] })
	return repo
}

/** Two cards, a group, three purchases, a payment and a list: each kind counted apart. */
const fullyPopulated = async <R extends Repository>(repo: R): Promise<R> => {
	await populated(repo)
	await repo.saveCard({ ...sampleCard, id: "s1", name: "SCB", last4: "1111" })
	await repo.savePurchase({ id: "p3", cardId: "s1", date: "2026-09-07", amount: 100, note: "" })
	await repo.saveCardPayment({ id: "pay1", cardId: "k1", date: "2026-09-20", amount: 100, status: "paid" })
	await repo.savePurchaseList({ id: "list1", date: "2026-09-08", status: "draft", lines: [] })
	return repo
}

const sectionsIn = (root: HTMLElement, column: string) =>
	[...root.querySelectorAll(`.settings-grid__${column} > section.set-section`)].map((section) =>
		section.getAttribute("data-section"),
	)

test("lays the sections out in two columns: data, experiments and developer, then display, locations and owners and about", async () => {
	const root = await show()

	expect(sectionsIn(root, "main")).toEqual(["data", "experiments", "developer"])
	// Locations and owners are one list: a row each, in the same panel.
	expect(
		[...root.querySelectorAll('[data-section="locations"] .set > .set-row')].map((r) => r.getAttribute("data-row")),
	).toEqual(["locations", "owners"])
	expect(sectionsIn(root, "side")).toEqual(["display", "locations", "about"])
	for (const section of root.querySelectorAll("section.set-section")) {
		expect(section.querySelector(":scope > h2")).not.toBeNull()
		expect(section.querySelector(":scope > .set")).not.toBeNull()
	}
	expect(root.querySelector('[data-section="display"] .set [data-row="language"]')).not.toBeNull()
	expect(root.querySelector('[data-section="about"] .set [data-slot="about"]')).not.toBeNull()
})

test("names each section in the chosen language", async () => {
	const root = await show()

	const headings = () => [...root.querySelectorAll("section.set-section > h2")].map((h) => h.textContent?.trim())
	expect(headings()).toEqual(["Data", "Experiments", "Developer", "Display", "Locations and owners", "About"])
	setLocale("th")
	flushSync()
	expect(headings()).not.toContain("Data")
	setLocale("en")
})

test("the locations row links to the locations panel and sums them up", async () => {
	const root = await show(await seeded(new InMemoryRepository()))

	const locations = row(root, "locations")
	expect(locations.tagName).toBe("A")
	expect(locations.getAttribute("href")).toBe("/settings?panel=locations")
	expect(locations.textContent).toContain("Manage locations")
	expect(flat(locations)).toContain("3 places · Krabi takes purchases")
})

test("the locations row names every place that takes purchases, A to Z, or says none do", async () => {
	const repo = await seeded(new InMemoryRepository())
	await repo.saveLocation({ id: "bangkok", name: "Bangkok", takesPurchases: true })
	expect(flat(row(await show(repo), "locations"))).toContain("3 places · Bangkok, Krabi take purchases")

	await repo.saveLocation({ id: "bangkok", name: "Bangkok", takesPurchases: false })
	await repo.saveLocation({ id: "krabi", name: "Krabi", takesPurchases: false })
	await repo.deleteLocation("phichit")
	unmount(mounted as ReturnType<typeof mount>)
	mounted = undefined
	expect(flat(row(await show(repo), "locations"))).toContain("2 places · none take purchases")
})

test("the locations summary follows a language switch", async () => {
	const root = await show(await seeded(new InMemoryRepository()))
	setLocale("th")
	flushSync()
	expect(flat(row(root, "locations"))).not.toContain("places")
})

test("a store that won't open shows why, with Reload, and nothing it would have read", async () => {
	document.body.innerHTML = ""
	mounted = mount(SettingsPanels, {
		target: document.body,
		props: { open: async () => ({ ok: false as const, message: () => "Storage is off." }) },
	})
	await settle()

	expect(banner(document.body)).toBe("Storage is off.")
	expect(flat(row(document.body, "locations"))).toContain("0 places")
})

test("the Data section: the summary, then Export, Restore and Delete, each opening its panel", async () => {
	const root = await show()

	expect(
		[...root.querySelectorAll('[data-section="data"] .set > .set-row')].map((found) => found.getAttribute("data-row")),
	).toEqual(["data", "export", "restore", "delete"])
	/** A row's muted line and its drawn button. */
	const parts = (name: string) =>
		[".set-row__sub", ".set-row__action"].map((part) => flat(row(root, name).querySelector(part)))
	expect(parts("export")).toEqual(["Everything, or only some kinds", "Export…"])
	expect(parts("restore")).toEqual(["From pasted text, a file or a link", "Restore…"])
	expect(parts("delete")).toEqual(["Old records, some kinds, or everything", "Delete…"])
	expect(row(root, "export").querySelector(".set-row__action")?.hasAttribute("data-variant")).toBe(false)
	expect(row(root, "restore").querySelector(".set-row__action")?.getAttribute("data-variant")).toBe("quiet")
	expect(row(root, "delete").querySelector(".set-row__action")?.getAttribute("data-variant")).toBe("danger")
	expect(row(root, "export").getAttribute("href")).toBe("/settings?panel=export")
	expect(flat(root.querySelector('[data-section="data"] > .set-note'))).toBe(
		"Your data lives only in this browser. Export a copy to keep it safe.",
	)
})

test.each([
	["export", "Export a copy"],
	["restore", "Restore a copy"],
	["delete", "Delete data"],
])("the %s row opens its panel beside Settings, in the address", async (name, title) => {
	const root = await show(await populated(new InMemoryRepository()))
	await press(row(root, name))
	expect(history.now()).toBe(`/settings?panel=${name}`)
	expect(flat(root.querySelector(".detail-panel h2"))).toBe(title)
	expect(row(root, name).getAttribute("aria-current")).toBe("true")
})

/** Presses `action` inside the open panel. */
const inPanel = async (root: HTMLElement, selector: string) => {
	const target = root.querySelector<HTMLElement>(`.detail-panel ${selector}`)
	if (!target) throw new Error(`no ${selector} in the panel`)
	await press(target)
}

test("a download from the Export panel keeps it open and names the file in its banner", async () => {
	const root = await show(await populated(new InMemoryRepository()))
	const createObjectURL = URL.createObjectURL
	URL.createObjectURL = () => "blob:copy"
	try {
		await press(row(root, "export"))
		await inPanel(root, '[data-action="apply"]')
	} finally {
		URL.createObjectURL = createObjectURL
	}
	expect(root.querySelector(".detail-panel")).not.toBeNull()
	expect(importStatus(root)).toMatch(/^Downloaded cc-tracking-\d{4}-\d{2}-\d{2}\.json\.$/)
	expect(root.querySelector(".detail-panel .data-banner")?.getAttribute("role")).toBe("status")
	// Nothing on the page itself says it.
	expect(root.querySelector(".settings-grid [role=status]")).toBeNull()
})

test("a copy from the Export panel says it is on the clipboard", async () => {
	let written = ""
	const writeText = async (text: string) => {
		written = text
	}
	await withClipboard({ writeText }, async () => {
		const root = await show(await populated(new InMemoryRepository()))
		await press(row(root, "export"))
		await inPanel(root, '[data-action="copy"]')
		expect(parseAnyBackup(written).purchases).toHaveLength(2)
		expect(importStatus(root)).toBe("Copied the copy as text, to paste into another browser.")
	})
})

/** Deletes everything from the Delete panel: Cards and places, then its button twice. */
const deleteEverything = async (root: HTMLElement) => {
	if (!root.querySelector(".detail-panel [data-panel=delete]")) await press(row(root, "delete"))
	await inPanel(root, 'button[data-kind="cards"]')
	await inPanel(root, '[data-action="apply"]')
	await inPanel(root, '[data-action="apply"]')
}

test("deleting everything deletes every record and setting, seeds the starting places and owners, and says so", async () => {
	const repo = await populated(new InMemoryRepository())
	const root = await show(repo)

	await deleteEverything(root)

	expect(await repo.listCards()).toEqual([])
	expect(await repo.listPurchases("k1")).toEqual([])
	expect(await repo.listLimitGroups()).toEqual([])
	expect(await repo.getSettings()).toEqual({ purchaseLocations: ["krabi"] })
	expect(importStatus(root)).toBe("All data deleted.")
	expect(root.querySelector(".detail-panel")).not.toBeNull()
	expect(await repo.listLocations()).toEqual([
		{ id: "bangkok", name: "Bangkok", takesPurchases: false },
		{ id: "krabi", name: "Krabi", takesPurchases: true },
		{ id: "phichit", name: "Phichit", takesPurchases: false },
		{ id: "unknown", name: "Unknown", takesPurchases: false },
	])
	expect(flat(row(root, "locations"))).toContain("3 places")
	expect((await repo.listOwners()).map((owner) => owner.id)).toEqual(["KC", "NT", "RI"])
	expect(flat(row(root, "owners"))).toContain("KC, NT, RI")
})

test("Developer mode is a switch, off by default, that turns on and off for this visit only", async () => {
	const repo = new InMemoryRepository()
	const root = await show(repo)
	const toggle = row(root, "developer-mode")

	expect(toggle.getAttribute("role")).toBe("switch")
	expect(toggle.getAttribute("aria-checked")).toBe("false")
	expect(flat(toggle)).toContain("Developer mode")
	expect(flat(toggle)).toContain("Off")
	expect(flat(toggle)).toContain("Lets you add a single purchase on a card")

	await press(toggle)
	expect(row(root, "developer-mode").getAttribute("aria-checked")).toBe("true")
	expect(flat(row(root, "developer-mode"))).toContain("On")
	expect(developerMode.on).toBe(true)
	// Never stored, so a reload starts with it off.
	expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS)

	await press(row(root, "developer-mode"))
	expect(row(root, "developer-mode").getAttribute("aria-checked")).toBe("false")
	expect(developerMode.on).toBe(false)
})

test("Experiments has a switch per experiment, Trends, Usage history and Limit usage history, on by default", async () => {
	const root = await show(new InMemoryRepository())
	const rows = [...root.querySelectorAll<HTMLElement>('[data-section="experiments"] .set > .set-row')]
	expect(rows.map((r) => r.dataset["row"])).toEqual(["experiment-trends", "experiment-usage", "experiment-limit-usage"])
	for (const r of rows) {
		expect(r.getAttribute("role")).toBe("switch")
		expect(r.getAttribute("aria-checked")).toBe("true")
		expect(flat(r)).toContain("On")
	}
	expect(flat(rows[0])).toContain("Trends")
	expect(flat(rows[1])).toContain("Usage history")
	expect(flat(rows[2])).toContain("Limit usage history")
})

test("an experiment switches off, is remembered in this browser and kept by a reset", async () => {
	const repo = await populated(new InMemoryRepository())
	const settings = await repo.getSettings()
	const root = await show(repo)

	await press(row(root, "experiment-trends"))
	expect(row(root, "experiment-trends").getAttribute("aria-checked")).toBe("false")
	expect(flat(row(root, "experiment-trends"))).toContain("Off")
	expect(experiments.on("trends")).toBe(false)
	expect(localStorage.getItem("cc:experiments-off")).toBe("trends")
	expect(document.documentElement.getAttribute("data-experiments")).toBe("usage limit-usage")
	// A device preference, like the theme: never in the stored settings or a backup.
	expect(await repo.getSettings()).toEqual(settings)

	// Like the theme, deleting everything leaves them as they are.
	await deleteEverything(root)
	expect(row(root, "experiment-trends").getAttribute("aria-checked")).toBe("false")
	expect(localStorage.getItem("cc:experiments-off")).toBe("trends")

	await press(row(root, "experiment-trends"))
	expect(row(root, "experiment-trends").getAttribute("aria-checked")).toBe("true")
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends usage limit-usage")
})

test("an experiment shows off when the page opens with it stored off", async () => {
	localStorage.setItem("cc:experiments-off", "usage")
	const root = await show(new InMemoryRepository())
	expect(row(root, "experiment-trends").getAttribute("aria-checked")).toBe("true")
	expect(row(root, "experiment-usage").getAttribute("aria-checked")).toBe("false")
})

test("Developer mode shows on when the page opens while it is already on this visit", async () => {
	setDeveloperMode(true)
	const root = await show(new InMemoryRepository())
	expect(row(root, "developer-mode").getAttribute("aria-checked")).toBe("true")
})

test("Developer mode keeps the other settings, and a reset turns it off", async () => {
	const repo = await populated(new InMemoryRepository())
	await repo.saveSettings({ purchaseLocations: ["bangkok"] })
	const root = await show(repo)

	await press(row(root, "developer-mode"))
	expect(await repo.getSettings()).toEqual({ purchaseLocations: ["bangkok"] })

	await deleteEverything(root)
	expect(row(root, "developer-mode").getAttribute("aria-checked")).toBe("false")
	expect(developerMode.on).toBe(false)
})

test("the Owners row links to the owners panel and names every owner A to Z", async () => {
	const repo = await populated(new InMemoryRepository())
	await repo.saveOwner({ id: "pim", name: "Pim" })
	await repo.saveOwner({ id: "KC", name: "Kamontat" })
	const root = await show(repo)
	const owners = row(root, "owners") as HTMLAnchorElement
	expect(owners.getAttribute("href")).toBe("/settings?panel=owners")
	expect(flat(owners)).toContain("Manage owners")
	expect(flat(owners)).toContain("Kamontat, Pim")
})

test("deleting everything keeps the reader's language", async () => {
	setLocale("th")
	const repo = await populated(new LocalStorageRepository(localStorage))
	const root = await show(repo)

	await deleteEverything(root)

	expect(await repo.listCards()).toEqual([])
	expect(localStorage.getItem("cc:lang")).toBe("th")
	expect((await repo.listLocations()).map((record) => record.id)).toEqual(["bangkok", "krabi", "phichit", "unknown"])
	setLocale("en")
})

test("a failed delete says so in the panel and keeps the data", async () => {
	class RejectingClear extends InMemoryRepository {
		override clearAll(): Promise<void> {
			return Promise.reject(new Error("disk is locked"))
		}
	}
	const repo = await populated(new RejectingClear())
	const root = await show(repo)

	await deleteEverything(root)

	expect(flat(root.querySelector('.detail-panel [role="alert"]'))).toContain("disk is locked")
	expect(importStatus(root)).toBe("")
	expect(await repo.listCards()).toHaveLength(1)
})

test("deleting everything uses the storage the page is given", async () => {
	const storage = memoryStorage()
	storage.setItem(SEED_KEY, "done")
	const root = await show(await populated(new InMemoryRepository()), storage)

	await deleteEverything(root)

	// The marker was cleared and set again in the page's storage, never in the shared one.
	expect(storage.getItem(SEED_KEY)).toBe("done")
	expect(globalThis.localStorage.getItem(SEED_KEY)).toBeNull()
})

/** The restore panel showing now, by the step only it draws; null when none is open. */
const restorePanel = (root: HTMLElement) =>
	root.querySelector(".detail-panel [data-step]")?.closest(".detail-panel") ?? null

/** Presses `action` in the open restore panel, opening it from the Restore row first. */
const inRestore = async (root: HTMLElement, action: string) => {
	if (!restorePanel(root)) await press(row(root, "restore"))
	const button = restorePanel(root)?.querySelector<HTMLElement>(`[data-action="${action}"]`)
	if (!button) throw new Error(`no ${action} in the restore panel`)
	await press(button)
}

/** Opens the restore panel and picks `text` as its file. */
const chooseFile = async (root: HTMLElement, text: string, name = "backup.json") => {
	if (!restorePanel(root)) await press(row(root, "restore"))
	const input = restorePanel(root)?.querySelector<HTMLInputElement>('[data-action="choose-file"]')
	if (!input) throw new Error("no file input")
	Object.defineProperty(input, "files", {
		configurable: true,
		value: [new File([text], name, { type: "application/json" })],
	})
	input.dispatchEvent(new Event("change", { bubbles: true }))
	await settle()
}

const oneCardBackup = async () => {
	const source = await seeded(new InMemoryRepository())
	await source.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1 })
	await source.saveCard(sampleCard)
	await source.savePurchase({ id: "p1", cardId: "k1", date: "2026-09-05", amount: 10_000, note: "fuel" })
	return JSON.stringify(await exportBackup(source, new Date()))
}

test("closing the restore panel forgets its steps", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const root = await show()
		await inRestore(root, "paste-by-hand")
		expect(restorePanel(root)?.querySelector("textarea")).not.toBeNull()
		await press(root.querySelector<HTMLElement>('.detail-panel [data-action="close-panel"]') as HTMLElement)
		expect(restorePanel(root)).toBeNull()

		await press(row(root, "restore"))
		expect(restorePanel(root)?.querySelector("[data-step]")?.getAttribute("data-step")).toBe("start")
	})
})

test("a restored file is named and counted in the restore panel, in the reader's language", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const root = await show()
		expect(row(root, "locations").textContent).toContain("0 places")

		await chooseFile(root, await oneCardBackup(), "cc-tracking-2026-09-21.json")

		expect(restorePanel(root)).not.toBeNull()
		expect(importStatus(root)).toBe(
			"Restored cc-tracking-2026-09-21.json: 1 card, 1 purchase, 0 payments, 1 limit group, 0 lists.",
		)
		// The page reads the locations again: the copy brought its records.
		expect(row(root, "locations").textContent).toContain("3 places")

		const english = importStatus(root)
		setLocale("th")
		flushSync()
		expect(importStatus(root)).toContain("cc-tracking-2026-09-21.json")
		expect(importStatus(root)).not.toBe(english)
	})
})

test("restoring from the clipboard over data here takes Restore, Paste from clipboard, Merge", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated(new InMemoryRepository())
		const root = await show(repo)

		await inRestore(root, "paste-clipboard")
		await inRestore(root, "apply")

		expect(restorePanel(root)).not.toBeNull()
		expect(banner(root)).toBe("")
		expect(importStatus(root)).toBe("Restored pasted text: 1 card, 1 purchase, 0 payments, 1 limit group, 0 lists.")
		// Merged: the purchase this browser held and the copy's own both stay.
		expect(await repo.listPurchases("k1")).toHaveLength(2)
		expect(await repo.listLimitGroups()).toHaveLength(1)
	})
})

test.each([1, 2])("a version %i file is refused as unsupported, and nothing is written", async (version) => {
	const repo = new InMemoryRepository()
	const root = await show(repo)
	await chooseFile(
		root,
		JSON.stringify({
			version,
			exportedAt: "2026-09-21T00:00:00.000Z",
			limitGroups: [{ id: "pool", name: "KBank account", limit: 1 }],
			cards: [sampleCard],
			purchases: [{ id: "p1", cardId: "k1", date: "2026-09-05", amount: 10_000, note: "fuel" }],
			payments: [
				{ cardId: "k1", period: "2026-09", paidAt: "2026-10-01", closeDate: "2026-09-18", dueDate: "2026-10-03" },
			],
			settings: { purchaseLocations: ["bangkok"] },
		}),
		"old.json",
	)

	expect(flat(restorePanel(root)?.querySelector('[role="alert"]'))).toContain(
		`This backup is version ${version}, but this app reads versions 3–9.`,
	)
	expect(await repo.listCards()).toEqual([])
	expect(await repo.listCardPayments("k1")).toEqual([])
})

test("a restore replaces an earlier message", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const root = await show(await populated(new InMemoryRepository()))
		await deleteEverything(root)
		expect(importStatus(root)).toBe("All data deleted.")

		await chooseFile(root, await oneCardBackup())
		expect(importStatus(root)).toContain("Restored backup.json")
	})
})

/**
 * Purchases a and b (2025-01) sit on a statement a payment settles, so a year's purge takes
 * them; c's statement is unpaid, so it stays.
 */
const purgeable = async () => {
	const repo = await seeded(new InMemoryRepository())
	await repo.saveCard(sampleCard)
	for (const [id, date] of [
		["a", "2025-01-05"],
		["b", "2025-01-06"],
		["c", "2025-03-05"],
	] as const)
		await repo.savePurchase({ id, cardId: "k1", date, amount: id === "c" ? 50 : 100, note: "" })
	await repo.saveCardPayment({ id: "pay1", cardId: "k1", date: "2025-02-10", amount: 200, status: "paid" })
	return repo
}

const dataPanel = (root: HTMLElement) => root.querySelector<HTMLElement>(".detail-panel")

/** Opens the data panel from its row in the Data section. */
const openData = async (root: HTMLElement) => {
	if (!dataPanel(root)) await press(row(root, "data"))
}

/** A data row's label, the detail under it, and its figure, joined by `|`. */
const dataRow = (root: HTMLElement, name: string) => {
	const found = dataPanel(root)?.querySelector(`[data-row="${name}"]`)
	return [".set-row__label", ".set-row__sub", ".set-row__value"]
		.map((part) => flat(found?.querySelector(part)))
		.join(" | ")
}

test("Data summary leads the Data section, with the gist, and opens the data panel beside Settings (?panel=data)", async () => {
	const root = await show(await fullyPopulated(new InMemoryRepository()))

	const link = row(root, "data")
	expect(link.getAttribute("href")).toBe("/settings?panel=data")
	expect(flat(link.querySelector(".set-row__sub"))).toMatch(/^2 cards · 3 purchases · \d.* \(\S+%\)$/)
	expect(link.hasAttribute("aria-current")).toBe(false)
	expect(dataPanel(root)).toBeNull()

	await press(link)

	expect(history.calls).toEqual(["push /settings?panel=data"])
	expect(link.getAttribute("aria-current")).toBe("true")
	expect(flat(dataPanel(root)?.querySelector("h2"))).toBe("Data summary")
	expect(flat(dataPanel(root)?.querySelector(".detail-panel__detail"))).toBe("In this browser only")
	expect(root.querySelector(".panel-layout")?.hasAttribute("data-panel")).toBe(true)

	// Another row swaps its panel in place.
	await press(row(root, "locations"))
	expect(history.calls).toEqual(["push /settings?panel=data", "replace /settings?panel=locations"])
	expect(link.hasAttribute("aria-current")).toBe(false)
})

test("× steps back over the data panel, Back closes it, and a pasted address opens it", async () => {
	const root = await show()

	await openData(root)
	await press(dataPanel(root)?.querySelector<HTMLElement>('[data-action="close-panel"]') as HTMLElement)
	expect(history.now()).toBe("/settings")
	expect(dataPanel(root)).toBeNull()

	await press(row(root, "data"))
	history.userBack()
	await settle()
	expect(dataPanel(root)).toBeNull()

	const pasted = await show(new InMemoryRepository(), undefined, "/settings?panel=data")
	expect(flat(dataPanel(pasted)?.querySelector("h2"))).toBe("Data summary")
})

test("the data panel sums up what this browser holds, a row per kind", async () => {
	const root = await show(await fullyPopulated(new InMemoryRepository()))
	await openData(root)

	expect(
		[...(dataPanel(root)?.querySelectorAll(".set > .set-row") ?? [])].map((found) => found.getAttribute("data-row")),
	).toEqual(["cards", "limit-groups", "purchases", "payments", "lists", "locations", "owners", "storage"])
	expect(dataRow(root, "cards")).toBe("Cards | 2 active · 0 archived | 2")
	expect(dataRow(root, "purchases")).toBe("Purchases | ฿3.00 · 05 Sep 2026 to 07 Sep 2026 | 3")
	expect(dataRow(root, "lists")).toBe("Purchase lists | 1 draft · 0 waiting · 0 saved | 1")
	expect(dataRow(root, "locations")).toBe("Locations |  | 3")
	// The panel reads; only its head has buttons.
	expect(dataPanel(root)?.querySelector(".detail-panel__body button, .detail-panel__body a")).toBeNull()
})

test("the storage row counts this browser's own keys", async () => {
	const storage = memoryStorage()
	storage.setItem("cc:card:k1", "x".repeat(1020))
	const root = await show(new InMemoryRepository(), storage)
	await openData(root)

	expect(dataRow(root, "storage")).toBe("Storage used | <0.1% used · about 10.0 MB free of 10.0 MB | 2.0 KB")
	expect(flat(dataPanel(root)?.querySelector(".detail-panel__detail"))).toBe("In this browser only")
	const meter = dataPanel(root)?.querySelector('[data-row="storage"] [role="img"]')
	expect(meter?.getAttribute("aria-label")).toBe("<0.1% of this browser's storage used")
	// Only the storage row has a meter.
	expect(dataPanel(root)?.querySelectorAll('[role="img"]')).toHaveLength(1)
})

test("the Data summary row shows how full storage is, as a bar", async () => {
	const storage = memoryStorage()
	// 1 MiB characters, key and value: 2 MiB as the browser keeps them, a fifth of the estimate.
	storage.setItem("cc:card:k1", "x".repeat(1024 * 1024 - "cc:card:k1".length))
	const root = await show(new InMemoryRepository(), storage)

	const meter = row(root, "data").querySelector('[role="img"]')
	expect(meter?.getAttribute("data-share")).toBe("20")
	expect(meter?.getAttribute("aria-label")).toBe("20% of this browser's storage used")
})

test("the data panel follows a language switch", async () => {
	const root = await show(await fullyPopulated(new InMemoryRepository()))
	await openData(root)

	setLocale("th")
	flushSync()
	expect(dataRow(root, "cards")).not.toContain("Cards")
	expect(flat(row(root, "data"))).not.toContain("cards")
})

test("the data panel counts again after a reset", async () => {
	const root = await show(await fullyPopulated(new InMemoryRepository()))

	await deleteEverything(root)
	// The delete panel stays open; the data panel takes its place.
	await press(row(root, "data"))

	expect(dataRow(root, "cards")).toBe("Cards | None yet | 0")
	expect(dataRow(root, "owners")).toBe("Owners |  | 3")
	expect(flat(row(root, "data").querySelector(".set-row__sub"))).toMatch(/^0 cards · 0 purchases/)
})

test("a delete reports what went in its panel, in the reader's language", async () => {
	const repo = await purgeable()
	const root = await show(repo)
	await press(row(root, "delete"))
	await inPanel(root, '[data-action="apply"]')
	await inPanel(root, '[data-action="apply"]')

	expect(root.querySelector(".detail-panel")).not.toBeNull()
	expect(importStatus(root)).toMatch(/^Deleted 2 purchases and 1 payment from before /)
	expect((await repo.listPurchases("k1")).map((purchase) => purchase.id)).toEqual(["c"])
	setLocale("th")
	flushSync()
	expect(importStatus(root)).toContain("2")
	expect(importStatus(root)).not.toContain("Deleted")
	setLocale("en")
	// The data panel counts again, too.
	await press(row(root, "data"))
	expect(dataRow(root, "purchases")).toMatch(/\| 1$/)
})

describe("the locations and owners panels (RD-17, RD-30)", () => {
	const panelTitle = (root: HTMLElement) => flat(root.querySelector(".detail-panel h2"))

	test("a row opens its panel beside Settings, pushing ?panel=, and marks the row", async () => {
		const repo = await seeded(new InMemoryRepository())
		await repo.saveOwner({ id: "KC", name: "KC" })
		const root = await show(repo)
		expect(root.querySelector(".detail-panel")).toBeNull()
		expect(root.querySelector(".panel-layout")?.hasAttribute("data-panel")).toBe(false)
		// The container Settings' columns measure, so an open panel can stack them.
		expect(root.querySelector(".panel-layout")?.classList.contains("settings-layout")).toBe(true)

		await press(row(root, "locations"))
		expect(history.calls).toEqual(["push /settings?panel=locations"])
		expect(panelTitle(root)).toBe("Locations")
		expect(root.querySelectorAll(".detail-panel .record-row[data-location]")).toHaveLength(3)
		expect(root.querySelector(".panel-layout")?.hasAttribute("data-panel")).toBe(true)
		expect(row(root, "locations").getAttribute("aria-current")).toBe("true")
		expect(row(root, "owners").hasAttribute("aria-current")).toBe(false)

		// The other row swaps the panel in place.
		await press(row(root, "owners"))
		expect(history.calls).toEqual(["push /settings?panel=locations", "replace /settings?panel=owners"])
		expect(panelTitle(root)).toBe("Owners")
		expect(root.querySelector(".detail-panel .record-row[data-owner]")).not.toBeNull()
	})

	test("× steps back over the panel, and Back closes it", async () => {
		const root = await show(await seeded(new InMemoryRepository()))
		await press(row(root, "owners"))
		await press(root.querySelector<HTMLElement>('[data-action="close-panel"]') as HTMLElement)
		expect(history.now()).toBe("/settings")
		expect(root.querySelector(".detail-panel")).toBeNull()

		await press(row(root, "locations"))
		history.userBack()
		await settle()
		expect(root.querySelector(".detail-panel")).toBeNull()
	})

	test("a pasted address opens its panel; an unknown panel opens nothing and drops the key", async () => {
		const root = await show(await seeded(new InMemoryRepository()), undefined, "/settings?panel=owners")
		expect(panelTitle(root)).toBe("Owners")

		const other = await show(await seeded(new InMemoryRepository()), undefined, "/settings?panel=cards")
		expect(other.querySelector(".detail-panel")).toBeNull()
		expect(history.now()).toBe("/settings")
	})

	test("a change in the panel updates its row's summary at once", async () => {
		const repo = await seeded(new InMemoryRepository())
		const root = await show(repo, undefined, "/settings?panel=locations")
		const bangkok = root.querySelector<HTMLInputElement>(
			'.record-row[data-location="bangkok"] [data-action="takes-purchases"]',
		)
		bangkok?.click()
		await settle()
		expect(flat(row(root, "locations"))).toContain("Bangkok, Krabi take purchases")
	})

	test("after deleting everything the owners panel reads the starting owners", async () => {
		const repo = await populated(new InMemoryRepository())
		await repo.saveOwner({ id: "pim", name: "Pim" })
		const root = await show(repo, undefined, "/settings?panel=owners")
		expect(root.querySelector('.detail-panel .record-row[data-owner="pim"]')).not.toBeNull()

		await deleteEverything(root)
		await press(row(root, "owners"))
		expect(root.querySelector('.detail-panel .record-row[data-owner="pim"]')).toBeNull()
		expect(root.querySelectorAll(".detail-panel .record-row[data-owner]")).toHaveLength(3)
	})
})

test("About ends in a Force refresh row that fetches the newest version and reloads", async () => {
	let refreshes = 0
	document.body.innerHTML = ""
	history = fakeHistory("/settings")
	mounted = mount(SettingsPanels, {
		target: document.body,
		props: {
			open: async () => ({ ok: true as const, repo: new InMemoryRepository() }),
			address: history.bar,
			about: slot('<dl data-slot="about"></dl>'),
			refresh: () => {
				refreshes += 1
			},
		},
	})
	await settle()
	const root = document.body
	const panelRows = [...root.querySelectorAll('[data-section="about"] .set > *')]
	expect(panelRows.at(-1)?.getAttribute("data-row")).toBe("refresh")
	expect(flat(row(root, "refresh"))).toContain("Force refresh")
	expect(flat(row(root, "refresh"))).toContain("Get the newest version and reload. Your data stays.")
	expect(row(root, "refresh").tagName).toBe("BUTTON")
	await press(row(root, "refresh"))
	expect(refreshes).toBe(1)
	// The reload takes a moment: the row says it is working and takes no second press.
	expect(row(root, "refresh").getAttribute("aria-busy")).toBe("true")
	expect((row(root, "refresh") as HTMLButtonElement).disabled).toBe(true)
	expect(flat(row(root, "refresh").querySelector(".set-row__action"))).toBe("Refreshing…")
	await press(row(root, "refresh"))
	expect(refreshes).toBe(1)
	setLocale("th")
	await settle()
	expect(flat(row(root, "refresh"))).not.toContain("Force refresh")
})
