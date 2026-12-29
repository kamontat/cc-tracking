import type { Card } from "#lib/domain/types"
import type { RestoredDetail } from "#lib/ui/restore"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test, vi } from "vitest"

import RestorePanel from "#components/organisms/RestorePanel.svelte"
import { defaultLocations } from "#lib/domain/locations"
import { DEFAULT_SETTINGS } from "#lib/domain/settings"
import { setLocale } from "#lib/i18n/index"
import { memoryStorage } from "#lib/storage/contract"
import { InMemoryRepository, type Repository } from "#lib/storage/repository"
import { seedLocations } from "#lib/storage/seed-locations"
import { seedOwners } from "#lib/storage/seed-owners"
import { type BackupCounts, exportBackup } from "#lib/storage/transfer-backup"

/**
 * *Restore a copy*, clipboard first, in the detail panel: an empty browser takes the copy at
 * once, one with records asks as a filter sheet (kinds, period, Merge or Replace), showing what
 * the pick does (DD-253).
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	vi.restoreAllMocks()
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

/** Flushes the sheet's awaited reads and writes and Svelte's updates. */
const settle = async () => {
	for (let i = 0; i < 20; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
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

const seeded = async <R extends Repository>(repo: R): Promise<R> => {
	for (const record of defaultLocations(DEFAULT_SETTINGS)) await repo.saveLocation(record)
	return repo
}

/** A browser that already holds a card, two purchases and a limit group. */
const populated = async (): Promise<InMemoryRepository> => {
	const repo = await seeded(new InMemoryRepository())
	await repo.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1 })
	await repo.saveCard({ ...sampleCard, limitGroupId: "pool" })
	for (const id of ["p1", "p2"])
		await repo.savePurchase({ id, cardId: "k1", date: "2026-09-05", amount: 100, note: "" })
	return repo
}

/** A copy holding one card (SCB) and one purchase. */
const oneCardBackup = async (): Promise<string> => {
	const source = await seeded(new InMemoryRepository())
	await source.saveLimitGroup({ id: "scb", name: "SCB account", limit: 1 })
	await source.saveCard({ ...sampleCard, id: "s1", name: "SCB", limitGroupId: "scb" })
	await source.savePurchase({ id: "s1", cardId: "s1", date: "2026-09-05", amount: 10_000, note: "fuel" })
	return JSON.stringify(await exportBackup(source, new Date()))
}

/** Swaps in a stub `navigator.clipboard` (or none) for the length of `run`. */
const withClipboard = async (clipboard: Partial<Pick<Clipboard, "readText">> | undefined, run: () => Promise<void>) => {
	const original = Object.getOwnPropertyDescriptor(navigator, "clipboard")
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard })
	try {
		await run()
	} finally {
		if (original) Object.defineProperty(navigator, "clipboard", original)
		else delete (navigator as { clipboard?: unknown }).clipboard
	}
}

const show = async (repo: Repository, storage: Storage = memoryStorage()) => {
	document.body.innerHTML = ""
	const restored: RestoredDetail[] = []
	mounted = mount(RestorePanel, {
		target: document.body,
		props: {
			repo,
			// A private store, so no marker the panel writes leaks into another test.
			storage,
			today: "2026-12-29",
			onrestored: (detail: RestoredDetail) => restored.push(detail),
		},
	})
	await settle()
	const root = document.body
	return {
		root,
		storage,
		restored,
		action: (name: string) => root.querySelector<HTMLElement>(`[data-action="${name}"]`),
		click: async (name: string) => {
			const button = root.querySelector<HTMLElement>(`[data-action="${name}"]`)
			if (!button) throw new Error(`no ${name} button`)
			button.click()
			await settle()
		},
		text: () => root.textContent?.replace(/\s+/g, " ") ?? "",
		step: () => root.querySelector("[data-step]")?.getAttribute("data-step"),
		/** Taps a filter chip: `strategy`, `kind` or `period`, by its value. */
		chip: async (name: string, value: string) => {
			const chip = root.querySelector<HTMLElement>(`[data-${name}="${value}"]`)
			if (!chip) throw new Error(`no ${name} ${value} chip`)
			chip.click()
			await settle()
		},
	}
}

const typeText = (root: HTMLElement, value: string) => {
	const area = root.querySelector("textarea") as HTMLTextAreaElement
	area.value = value
	area.dispatchEvent(new Event("input", { bubbles: true }))
	// Restore follows what was typed, as it would before anyone could click it.
	flushSync()
}

const chooseFile = async (root: HTMLElement, file: File) => {
	const input = root.querySelector('[data-action="choose-file"]') as HTMLInputElement
	input.files = [file] as unknown as FileList
	input.dispatchEvent(new Event("change", { bubbles: true }))
	await settle()
}

const oneCardCounts: BackupCounts = { cards: 1, purchases: 1, payments: 0, limitGroups: 1, lists: 0 }

test("opens on the clipboard, a file, a link and paste by hand", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const { step, action } = await show(new InMemoryRepository())
		expect(step()).toBe("start")
		expect(action("paste-clipboard")).not.toBeNull()
		expect(action("choose-file")).not.toBeNull()
		expect(action("from-link")).not.toBeNull()
		expect(action("paste-by-hand")).not.toBeNull()
	})
})

/** The sheet's buttons outside the question: what the reader picks and confirms the copy with. */
const wayIn = (root: HTMLElement) => [
	...root.querySelectorAll<HTMLElement>("[data-step] button, [data-step] label.file"),
]

/** Every icon in `root`'s ways in, by the action of the button it leads. */
const leadingIcons = (root: HTMLElement) =>
	wayIn(root).map((el) => [
		el.getAttribute("data-action") ?? el.querySelector("input")?.getAttribute("data-action"),
		el.firstElementChild?.matches("svg.icon") ?? false,
	])

test("every way in, Back and Restore are quiet and led by an icon, Paste by hand as text", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		const quiet = () =>
			wayIn(sheet.root).map((el) => el.matches('[data-variant="quiet"]') || el.classList.contains("file"))
		expect(leadingIcons(sheet.root)).toEqual([
			["paste-clipboard", true],
			["choose-file", true],
			["from-link", true],
			["paste-by-hand", true],
		])
		expect(quiet()).toEqual([true, true, true, true])
		// Paste by hand stays text, the least of the ways in: drawn as a link, not a button.
		expect(sheet.action("paste-by-hand")?.classList.contains("by-hand")).toBe(true)
		expect(sheet.root.querySelectorAll(".by-hand")).toHaveLength(1)

		await sheet.click("from-link")
		expect(leadingIcons(sheet.root)).toEqual([
			["back", true],
			["import-link", true],
		])
		expect(quiet()).toEqual([true, true])

		await sheet.click("back")
		await sheet.click("paste-by-hand")
		expect(leadingIcons(sheet.root)).toEqual([
			["back", true],
			["import-text", true],
		])
		expect(quiet()).toEqual([true, true])
	})
})

test("without a readable clipboard, From a link under the text area is a quiet button with its icon", async () => {
	await withClipboard(undefined, async () => {
		const sheet = await show(new InMemoryRepository())
		expect(leadingIcons(sheet.root)).toEqual([
			["import-text", true],
			["from-link", true],
		])
	})
})

/** The filter's chips in a section, each with whether it is picked and on offer. */
const chips = (root: HTMLElement, name: string) =>
	[...root.querySelectorAll<HTMLButtonElement>(`[data-${name}]`)].map((chip) => [
		chip.getAttribute(`data-${name}`),
		chip.getAttribute("aria-pressed"),
		chip.disabled,
	])

/** The footer's buttons: action, variant and words. */
const footer = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>(".filter-footer > button")].map((button) => [
		button.getAttribute("data-action"),
		button.getAttribute("data-variant"),
		button.textContent?.trim(),
	])

test("the question is a filter: kinds, period and strategy, Merge picked, then Reset and Merge", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const sheet = await show(await populated())
		await sheet.click("paste-clipboard")
		expect(sheet.step()).toBe("question")
		const legends = [...sheet.root.querySelectorAll(".filter-group > legend")].map((l) => l.textContent?.trim())
		expect(legends).toEqual(["Kinds", "Period", "Strategy"])
		expect(chips(sheet.root, "kind")).toEqual([
			["cards", "true", false],
			["purchases", "true", false],
			["payments", "true", false],
			["lists", "true", false],
		])
		expect(chips(sheet.root, "period").map((chip) => chip[1])).toEqual(["false", "false", "false"])
		expect(chips(sheet.root, "strategy")).toEqual([
			["merge", "true", false],
			["replace", "false", false],
		])
		expect(footer(sheet.root)).toEqual([
			["reset", "quiet", "Reset"],
			["apply", null, "Merge 6 changes"],
		])
	})
})

test("picking Replace shows what Replace does and asks once more before writing", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")
		await sheet.chip("strategy", "replace")

		expect(tabs(sheet.root)).toEqual([
			["all", "10", "true"],
			["add", "6", "false"],
			["delete", "4", "false"],
			["same", "3", "false"],
		])
		// What Replace loses is in the panel's banner, over its buttons.
		expect(sheet.root.querySelector('.data-foot [data-note="loss"]')?.textContent?.trim()).toBe(
			"4 records here are deleted.",
		)
		expect(footer(sheet.root)).toEqual([
			["reset", "quiet", "Reset"],
			["apply", "danger", "Replace 10 records…"],
		])
		await sheet.click("apply")
		// The first press only asks.
		expect(sheet.root.querySelector('[data-note="ask"]')).not.toBeNull()
		expect(footer(sheet.root)).toEqual([
			["keep", "quiet", "Keep my data"],
			["apply", "danger", "Replace 10 records"],
		])
		expect(sheet.restored).toEqual([])
		expect(await repo.listPurchases("k1")).toHaveLength(2)

		await sheet.click("keep")
		expect(sheet.root.querySelector('[data-note="ask"]')).toBeNull()
		await sheet.chip("strategy", "merge")
		expect(sheet.action("apply")?.hasAttribute("data-variant")).toBe(false)
	})
})

test("unticking a kind leaves it alone: Merge over cards only adds no purchase", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")
		for (const kind of ["purchases", "payments", "lists"]) await sheet.chip("kind", kind)
		expect(kindRows(sheet.root).map((row) => row[0])).not.toContain("purchase")
		await sheet.click("apply")
		expect((await repo.listCards()).map((card) => card.id).sort()).toEqual(["k1", "s1"])
		expect(await repo.listPurchases("s1")).toEqual([])
		expect(sheet.restored).toEqual([{ cards: 1, purchases: 0, payments: 0, limitGroups: 1, lists: 0 }])
	})
})

test("Replace over purchases only deletes the purchases only here, and keeps the cards", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")
		for (const kind of ["cards", "payments", "lists"]) await sheet.chip("kind", kind)
		await sheet.chip("strategy", "replace")
		await sheet.click("apply")
		await sheet.click("apply")
		expect(await repo.listPurchases("k1")).toEqual([])
		expect((await repo.listCards()).map((card) => card.id).sort()).toEqual(["k1", "s1"])
	})
})

test("a cards-only copy offers only its kinds", async () => {
	const source = await seeded(new InMemoryRepository())
	await source.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1 })
	await source.saveCard({ ...sampleCard, location: "bangkok", updatedAt: "2030-01-01T00:00:00.000Z" })
	const text = JSON.stringify(await exportBackup(source, new Date(), { kinds: ["cards"] }))
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")
		expect(chips(sheet.root, "kind")).toEqual([
			["cards", "true", false],
			["purchases", "false", true],
			["payments", "false", true],
			["lists", "false", true],
		])
		// Nothing in it is dated, so there is no period to pick.
		expect(sheet.root.querySelector("[data-period]")).toBeNull()
		await sheet.click("apply")
		expect((await repo.listCards())[0]?.location).toBe("bangkok")
		expect(await repo.listPurchases("k1")).toHaveLength(2)
	})
})

test("Reset puts every kind, any date and Merge back", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const sheet = await show(await populated())
		await sheet.click("paste-clipboard")
		await sheet.chip("kind", "purchases")
		await sheet.chip("period", "1y")
		await sheet.chip("strategy", "replace")
		await sheet.click("reset")
		expect(chips(sheet.root, "kind").every((chip) => chip[1] === "true")).toBe(true)
		expect(chips(sheet.root, "period").every((chip) => chip[1] === "false")).toBe(true)
		expect(chips(sheet.root, "strategy")[0]?.[1]).toBe("true")
	})
})

/** A new browser as the app leaves it: the starting places seeded, and nothing else. */
const freshBrowser = async () => {
	const repo = new InMemoryRepository()
	const storage = memoryStorage()
	await seedLocations(repo, storage)
	return { repo, storage }
}

test("paste from clipboard restores into an empty browser in one click", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const { repo, storage } = await freshBrowser()
		const sheet = await show(repo, storage)
		await sheet.click("paste-clipboard")

		expect((await repo.listCards()).map((card) => card.id)).toEqual(["s1"])
		expect(sheet.restored).toEqual([oneCardCounts])
	})
})

test("into a new browser, the copy's renames and ticks replace the seeded starting places", async () => {
	const source = new InMemoryRepository()
	await source.saveLocation({ id: "krabi", name: "Ao Nang", takesPurchases: false })
	await source.saveLocation({ id: "phichit", name: "Phichit", takesPurchases: true })
	await source.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1 })
	await source.saveCard({ ...sampleCard, location: "krabi" })
	const text = JSON.stringify(await exportBackup(source, new Date()))
	await withClipboard({ readText: async () => text }, async () => {
		const { repo, storage } = await freshBrowser()
		const sheet = await show(repo, storage)
		await sheet.click("paste-clipboard")

		expect(sheet.step()).not.toBe("question")
		expect(sheet.restored).toHaveLength(1)
		const stored = (await repo.listLocations()).toSorted((a, b) => a.id.localeCompare(b.id))
		// Bangkok was only a seed the copy does without, and no card sits there.
		expect(stored).toEqual([
			{ id: "krabi", name: "Ao Nang", takesPurchases: false },
			{ id: "phichit", name: "Phichit", takesPurchases: true },
			{ id: "unknown", name: "Unknown", takesPurchases: false },
		])
	})
})

test("with no cards but a renamed location here, the sheet asks merge or replace", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const { repo, storage } = await freshBrowser()
		await repo.saveLocation({ id: "krabi", name: "Ao Nang", takesPurchases: true })
		const sheet = await show(repo, storage)
		await sheet.click("paste-clipboard")

		expect(sheet.step()).toBe("question")
		await sheet.click("apply")
		// Merge keeps what is here.
		expect((await repo.listLocations()).find((r) => r.id === "krabi")?.name).toBe("Ao Nang")
	})
})

/** The preview's action tabs, each with its count and whether it is picked. */
const tabs = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLButtonElement>("[role=tab][data-tab]")].map((tab) => [
		tab.getAttribute("data-tab"),
		tab.querySelector(".r-n")?.textContent?.trim(),
		tab.getAttribute("aria-selected"),
	])

/** Each kind's row in the preview: its kind, count, title, and whether it is open. */
const kindRows = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-kind-row]")].map((row) => [
		row.getAttribute("data-kind-row"),
		row.querySelector(".count-badge")?.textContent?.trim(),
		row.querySelector(".a-title")?.textContent?.trim(),
		row.querySelector("button.a-hit")?.getAttribute("aria-expanded"),
	])

test("with data here, the clipboard asks first: action tabs over every kind, each kind closed, no hint", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")

		expect(sheet.step()).toBe("question")
		expect(tabs(sheet.root)).toEqual([
			["all", "10", "true"],
			["add", "6", "false"],
			["keep", "4", "false"],
			["same", "3", "false"],
		])
		expect(kindRows(sheet.root)).toEqual([
			["card", "2", "Cards", "false"],
			["purchase", "3", "Purchases", "false"],
			["limitGroup", "2", "Limit groups", "false"],
			// The copy carries the three starting owners; none is stored here.
			["owner", "3", "Owners", "false"],
		])
		// Compact: no line explaining the way under the switch, and no counts line under a kind.
		expect(sheet.root.querySelector("[data-kind-row] .a-sub")?.textContent?.trim()).toBe("")
		expect(sheet.action("apply")?.hasAttribute("data-variant")).toBe(false)
		expect(sheet.restored).toEqual([])
		expect(await repo.listPurchases("s1")).toEqual([])
	})
})

test("a kind's row opens on its records, each marked with its action and why", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const sheet = await show(await populated())
		await sheet.click("paste-clipboard")
		const row = sheet.root.querySelector<HTMLElement>('[data-kind-row="card"]')
		const head = row?.querySelector<HTMLButtonElement>("button.a-hit")
		head?.click()
		await settle()
		expect(head?.getAttribute("aria-expanded")).toBe("true")
		const items = [...(row?.querySelectorAll<HTMLElement>("[data-act]") ?? [])].map((item) => [
			item.getAttribute("data-act"),
			item.querySelector(".r-label")?.textContent?.trim(),
			item.querySelector(".r-reason")?.textContent?.trim() ?? null,
			item.querySelector(".r-badge")?.textContent?.trim(),
		])
		expect(items).toEqual([
			["add", `SCB ·${sampleCard.last4}`, null, "Add"],
			["keep", `${sampleCard.name} ·${sampleCard.last4}`, "Only here", "Keep"],
		])
	})
})

test("a tab shows only its action's records, still by kind", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const sheet = await show(await populated())
		await sheet.click("paste-clipboard")
		sheet.root.querySelector<HTMLButtonElement>('[data-tab="same"]')?.click()
		await settle()
		expect(kindRows(sheet.root).map((row) => [row[0], row[1]])).toEqual([["location", "3"]])
	})
})

test("merge keeps what is here and adds the copy", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")
		await sheet.click("apply")

		expect((await repo.listCards()).map((card) => card.id).sort()).toEqual(["k1", "s1"])
		expect(await repo.listLimitGroups()).toHaveLength(2)
		expect(sheet.restored).toEqual([oneCardCounts])
	})
})

test("replace leaves only what the copy carries", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")
		await sheet.chip("strategy", "replace")
		await sheet.click("apply")
		await sheet.click("apply")

		expect((await repo.listCards()).map((card) => card.id)).toEqual(["s1"])
		expect((await repo.listLimitGroups()).map((group) => group.id)).toEqual(["scb"])
		expect(sheet.restored).toEqual([oneCardCounts])
	})
})

test("a clipboard the browser will not read falls back to the text area with a hint", async () => {
	await withClipboard({ readText: () => Promise.reject(new Error("denied")) }, async () => {
		const sheet = await show(new InMemoryRepository())
		await sheet.click("paste-clipboard")

		expect(sheet.step()).toBe("paste")
		expect(sheet.root.querySelector("textarea")).not.toBeNull()
		expect(sheet.root.querySelector(".hint")?.textContent).toContain("clipboard")
		expect(sheet.restored).toEqual([])
	})
})

test("without a readable clipboard it opens on the text area, offering no clipboard button", async () => {
	await withClipboard(undefined, async () => {
		const sheet = await show(new InMemoryRepository())

		expect(sheet.step()).toBe("paste")
		expect(sheet.action("paste-clipboard")).toBeNull()

		typeText(sheet.root, await oneCardBackup())
		await sheet.click("import-text")

		expect(sheet.restored).toEqual([oneCardCounts])
	})
})

test("paste by hand shows the text area, and text that is not a copy shows why and writes nothing", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-by-hand")
		expect(sheet.step()).toBe("paste")

		typeText(sheet.root, "{ not json")
		await sheet.click("import-text")

		expect(sheet.step()).toBe("paste")
		expect(sheet.root.querySelector('[role="alert"]')?.textContent).toContain("Could not restore that copy.")
		expect((sheet.root.querySelector("textarea") as HTMLTextAreaElement).value).toBe("{ not json")
		expect(sheet.restored).toEqual([])
		expect(await repo.listPurchases("k1")).toHaveLength(2)
	})
})

test("a clipboard holding something else shows why and stays on the start", async () => {
	await withClipboard({ readText: async () => "hello" }, async () => {
		const repo = new InMemoryRepository()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")

		expect(sheet.step()).toBe("start")
		expect(sheet.root.querySelector('[role="alert"]')?.textContent).toContain("Could not restore that copy.")
		expect(await repo.listCards()).toEqual([])
	})
})

test("choosing a file restores it at once and names it", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		await chooseFile(sheet.root, new File([text], "cc-tracking-2026-09-21.json", { type: "application/json" }))

		expect(sheet.restored).toEqual([{ file: "cc-tracking-2026-09-21.json", ...oneCardCounts }])
	})
})

test("a file with data here asks about the file by name", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(await populated())
		await chooseFile(sheet.root, new File([text], "b.json", { type: "application/json" }))

		expect(sheet.step()).toBe("question")
		expect(sheet.text()).toContain("Restore b.json?")
	})
})

test("a language switch on the question keeps the question", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const sheet = await show(await populated())
		await sheet.click("paste-clipboard")
		expect(sheet.text()).toContain("Purchases")

		setLocale("th")
		await settle()
		expect(sheet.step()).toBe("question")
		expect(sheet.text()).not.toContain("Purchases")
		expect(sheet.root.querySelector('[data-tab="all"]')?.textContent).toContain("ทั้งหมด")
		expect(sheet.action("apply")).not.toBeNull()
	})
})

test("after a restore into a browser never seeded, the starting places are stored", async () => {
	const old = JSON.stringify({
		version: 3,
		exportedAt: "2026-09-21T00:00:00.000Z",
		limitGroups: [],
		cards: [],
		purchases: [],
		payments: [],
		statementDates: [],
		lists: [],
		locations: [],
	})
	await withClipboard({ readText: async () => old }, async () => {
		const repo = new InMemoryRepository()
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")

		expect(sheet.restored).toHaveLength(1)
		// The three starting places and the built-in Unknown.
		expect(await repo.listLocations()).toHaveLength(4)
	})
})

test("into a new browser, the copy's owners replace the seeded ones, and its groups keep theirs", async () => {
	const source = new InMemoryRepository()
	await source.saveOwner({ id: "KC", name: "Kamontat" })
	await source.saveOwner({ id: "pim", name: "Pim" })
	await source.saveLimitGroup({ id: "pool", name: "KBank account", limit: 1, owner: "pim" })
	await source.saveCard(sampleCard)
	const text = JSON.stringify(await exportBackup(source, new Date()))
	await withClipboard({ readText: async () => text }, async () => {
		const { repo, storage } = await freshBrowser()
		await seedOwners(repo, storage)
		const sheet = await show(repo, storage)
		await sheet.click("paste-clipboard")

		expect(sheet.step()).not.toBe("question")
		expect(await repo.listOwners()).toEqual([
			{ id: "KC", name: "Kamontat" },
			{ id: "pim", name: "Pim" },
		])
		expect((await repo.listLimitGroups())[0]?.owner).toBe("pim")
	})
})

test("with no cards but a renamed owner here, the sheet asks merge or replace", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const { repo, storage } = await freshBrowser()
		await repo.saveOwner({ id: "KC", name: "Kamontat" })
		const sheet = await show(repo, storage)
		await sheet.click("paste-clipboard")
		expect(sheet.step()).toBe("question")
	})
})

test("after a restore, the starting owners are stored and every group names one", async () => {
	const old = JSON.stringify({
		version: 3,
		exportedAt: "2026-09-21T00:00:00.000Z",
		limitGroups: [{ id: "pool", name: "KBank account", limit: 1 }],
		cards: [sampleCard],
		purchases: [],
		payments: [],
		statementDates: [],
		lists: [],
		locations: [{ id: "krabi", name: "Krabi", takesPurchases: true }],
	})
	await withClipboard({ readText: async () => old }, async () => {
		const repo = new InMemoryRepository()
		const sheet = await show(repo, memoryStorage())
		await sheet.click("paste-clipboard")

		expect(sheet.restored).toHaveLength(1)
		expect((await repo.listOwners()).map((owner) => owner.id)).toEqual(["KC", "NT", "RI"])
		expect((await repo.listLimitGroups())[0]?.owner).toBe("KC")
	})
})

test("after a restore, the panel says what went in and goes back to its start for another", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const { repo, storage } = await freshBrowser()
		let writes = 0
		const saveCard = repo.saveCard.bind(repo)
		repo.saveCard = async (card: Card) => {
			writes += 1
			await saveCard(card)
		}
		const sheet = await show(repo, storage)
		await sheet.click("paste-clipboard")

		expect(writes).toBe(1)
		expect(sheet.restored).toHaveLength(1)
		expect(sheet.step()).toBe("start")
		expect(sheet.root.querySelector('.data-foot [data-note="done"]')?.textContent?.trim()).toBe(
			"Restored pasted text: 1 card, 1 purchase, 0 payments, 1 limit group, 0 lists.",
		)
		expect(sheet.action("paste-clipboard")?.hasAttribute("disabled")).toBe(false)
	})
})

/** Swaps in a stub `fetch` for the length of `run`, recording each address asked for. */
const withFetch = async (answer: (url: string) => Promise<Response>, run: (asked: string[]) => Promise<void>) => {
	const asked: string[] = []
	vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
		asked.push(String(input))
		return answer(String(input))
	})
	try {
		await run(asked)
	} finally {
		vi.unstubAllGlobals()
	}
}

const typeLink = (root: HTMLElement, value: string) => {
	const input = root.querySelector('input[type="url"]') as HTMLInputElement
	input.value = value
	input.dispatchEvent(new Event("input", { bubbles: true }))
	flushSync()
}

test("from a link opens a step with the address field and Restore, quiet beside the clipboard", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		expect(sheet.action("from-link")?.getAttribute("data-variant")).toBe("quiet")
		await sheet.click("from-link")

		expect(sheet.step()).toBe("link")
		expect(sheet.root.querySelector('input[type="url"]')).not.toBeNull()
		expect(sheet.action("import-link")?.textContent?.trim()).toBe("Restore")
	})
})

test("the link step's hint links to GitHub Gist and PasteFox, each in a new tab", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		await sheet.click("from-link")
		const links = [...sheet.root.querySelectorAll<HTMLAnchorElement>(".hint a")]
		expect(links.map((link) => [link.textContent, link.getAttribute("href"), link.target, link.rel])).toEqual([
			["GitHub Gist", "https://gist.github.com/", "_blank", "noopener noreferrer"],
			["PasteFox", "https://pastefox.com/create", "_blank", "noopener noreferrer"],
		])
		expect(sheet.root.querySelector(".hint")?.textContent).toContain("then paste its link.")
	})
})

test("a link restores into an empty browser at once, named by its file", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => "" }, async () => {
		await withFetch(
			async () => new Response(text),
			async (asked) => {
				const { repo, storage } = await freshBrowser()
				const sheet = await show(repo, storage)
				await sheet.click("from-link")
				typeLink(sheet.root, "https://example.com/backups/cc-tracking-2026-11-14.json")
				await sheet.click("import-link")

				expect(asked).toEqual(["https://example.com/backups/cc-tracking-2026-11-14.json"])
				expect((await repo.listCards()).map((card) => card.id)).toEqual(["s1"])
				expect(sheet.restored).toEqual([{ file: "cc-tracking-2026-11-14.json", ...oneCardCounts }])
			},
		)
	})
})

test("a PasteFox page restores from its raw address, named by its code", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => "" }, async () => {
		await withFetch(
			async () => new Response(text),
			async (asked) => {
				const { repo, storage } = await freshBrowser()
				const sheet = await show(repo, storage)
				await sheet.click("from-link")
				typeLink(sheet.root, "pastefox.com/206br1")
				await sheet.click("import-link")

				expect(asked).toEqual(["https://pastefox.com/api/pastes/206br1/raw"])
				expect(sheet.restored).toEqual([{ file: "206br1", ...oneCardCounts }])
			},
		)
	})
})

test("a PasteFox page that holds no backup says so, naming PasteFox, and writes nothing", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		await withFetch(
			async () => new Response("<!doctype html><p>hello</p>"),
			async () => {
				const repo = await populated()
				const sheet = await show(repo)
				await sheet.click("from-link")
				typeLink(sheet.root, "https://pastefox.com/206br1")
				await sheet.click("import-link")

				expect(sheet.step()).toBe("link")
				expect(sheet.root.querySelector('[role="alert"]')?.textContent).toBe(
					"Could not restore that copy. That PasteFox link does not hold a backup. Save the text from Copy as text there, then paste its link.",
				)
				expect(await repo.listPurchases("k1")).toHaveLength(2)
			},
		)
	})
})

test("a link with data here asks merge or replace about the link's file", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => "" }, async () => {
		await withFetch(
			async () => new Response(text),
			async () => {
				const repo = await populated()
				const sheet = await show(repo)
				await sheet.click("from-link")
				typeLink(sheet.root, "https://example.com/b.json")
				await sheet.click("import-link")

				expect(sheet.step()).toBe("question")
				expect(sheet.text()).toContain("Restore b.json?")
				await sheet.click("apply")
				expect((await repo.listCards()).map((card) => card.id).sort()).toEqual(["k1", "s1"])
			},
		)
	})
})

test("a link that fails shows why, keeps the address and writes nothing", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		await withFetch(
			async () => new Response("gone", { status: 404 }),
			async () => {
				const repo = await populated()
				const sheet = await show(repo)
				await sheet.click("from-link")
				typeLink(sheet.root, "https://example.com/b.json")
				await sheet.click("import-link")

				expect(sheet.step()).toBe("link")
				expect(sheet.root.querySelector('[role="alert"]')?.textContent).toBe(
					"Could not restore that copy. That link answered with error 404.",
				)
				expect((sheet.root.querySelector('input[type="url"]') as HTMLInputElement).value).toBe(
					"https://example.com/b.json",
				)
				expect(sheet.restored).toEqual([])
				expect(await repo.listPurchases("k1")).toHaveLength(2)
			},
		)
	})
})

test("a link is offered without a readable clipboard too", async () => {
	await withClipboard(undefined, async () => {
		const sheet = await show(new InMemoryRepository())
		expect(sheet.step()).toBe("paste")
		await sheet.click("from-link")
		expect(sheet.step()).toBe("link")
	})
})

test("Back from the link and paste steps returns to the start, leaving the last failure behind", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		await sheet.click("from-link")
		expect(sheet.action("back")?.getAttribute("data-variant")).toBe("quiet")
		await sheet.click("back")
		expect(sheet.step()).toBe("start")

		await sheet.click("paste-by-hand")
		typeText(sheet.root, "{ not json")
		await sheet.click("import-text")
		expect(sheet.root.querySelector('[role="alert"]')).not.toBeNull()
		await sheet.click("back")
		expect(sheet.step()).toBe("start")
		expect(sheet.root.querySelector('[role="alert"]')).toBeNull()
	})
})

test("without a readable clipboard the text area has no Back, and Back from a link returns to it", async () => {
	await withClipboard(undefined, async () => {
		const sheet = await show(new InMemoryRepository())
		expect(sheet.action("back")).toBeNull()
		await sheet.click("from-link")
		await sheet.click("back")
		expect(sheet.step()).toBe("paste")
	})
})

test("the link step names an address that is not one as it is typed, and holds Restore until it is", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		await sheet.click("from-link")
		const restore = () => sheet.action("import-link") as HTMLButtonElement
		const input = () => sheet.root.querySelector('input[type="url"]') as HTMLInputElement
		const message = () => sheet.root.querySelector('[data-step="link"] .field-problem')
		// Untouched: quiet, and Restore can be pressed.
		expect(restore().disabled).toBe(false)
		expect(message()).toBeNull()
		for (const link of ["copy", "ftp://example.com/b.json"]) {
			typeLink(sheet.root, link)
			await settle()
			expect(message()?.textContent?.trim()).toBe("That is not a web address (https://…).")
			expect(message()?.closest("label")).toBeInstanceOf(HTMLElement)
			expect(input().getAttribute("data-problem")).toBe("error")
			expect(input().getAttribute("aria-describedby")).toBe(message()?.id)
			expect(restore().disabled).toBe(true)
		}
		typeLink(sheet.root, "https://example.com/b.json")
		await settle()
		expect(message()).toBeNull()
		expect(input().hasAttribute("data-problem")).toBe(false)
		expect(restore().disabled).toBe(false)
		// Emptied while typing: nothing typed, nothing to name yet.
		typeLink(sheet.root, "   ")
		await settle()
		expect(message()).toBeNull()
		expect(restore().disabled).toBe(false)
		// The action's own results stay in the alert at the top, not under the field.
		expect(sheet.root.querySelector('[role="alert"]')).toBeNull()
	})
})

test("Restore pressed on an empty link names the field, focuses it and holds", async () => {
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {})
	await withFetch(
		async () => new Response("{}"),
		async (asked) => {
			await withClipboard({ readText: async () => "" }, async () => {
				const sheet = await show(new InMemoryRepository())
				await sheet.click("from-link")
				await sheet.click("import-link")
				expect(asked).toEqual([])
				const input = sheet.root.querySelector('input[type="url"]') as HTMLInputElement
				expect(sheet.root.querySelector('[data-step="link"] .field-problem')?.textContent?.trim()).toBe(
					"That is not a web address (https://…).",
				)
				expect(input.getAttribute("aria-invalid")).toBe("true")
				expect(document.activeElement).toBe(input)
				expect((sheet.action("import-link") as HTMLButtonElement).disabled).toBe(true)
				typeLink(sheet.root, "example.com/b.json")
				await settle()
				expect((sheet.action("import-link") as HTMLButtonElement).disabled).toBe(false)
			})
		},
	)
})

test("Restore pressed on a blank text area names it and holds until text is in", async () => {
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {})
	await withClipboard({ readText: async () => "" }, async () => {
		const repo = await populated()
		const sheet = await show(repo)
		await sheet.click("paste-by-hand")
		const restore = () => sheet.action("import-text") as HTMLButtonElement
		const area = () => sheet.root.querySelector("textarea") as HTMLTextAreaElement
		const message = () => sheet.root.querySelector('[data-step="paste"] .field-problem')
		expect(restore().disabled).toBe(false)
		expect(message()).toBeNull()
		await sheet.click("import-text")
		expect(message()?.textContent?.trim()).toBe("Paste a backup first.")
		expect(message()?.closest("label")).toBeInstanceOf(HTMLElement)
		expect(area().getAttribute("data-problem")).toBe("error")
		expect(area().getAttribute("aria-describedby")).toBe(message()?.id)
		expect(document.activeElement).toBe(area())
		expect(restore().disabled).toBe(true)
		expect(sheet.root.querySelector('[role="alert"]')).toBeNull()
		expect(sheet.step()).toBe("paste")
		typeText(sheet.root, "{}")
		await settle()
		expect(message()).toBeNull()
		expect(restore().disabled).toBe(false)
		// Emptied again after typing, it is named at once; Back leaves the message behind with the step.
		typeText(sheet.root, "  \n ")
		await settle()
		expect(message()).not.toBeNull()
		expect(restore().disabled).toBe(true)
		await sheet.click("back")
		await sheet.click("paste-by-hand")
		expect(message()).toBeNull()
		expect(restore().disabled).toBe(false)
	})
})

test("the link and text steps slide in, and Back slides the step before in from the other side", async () => {
	await withClipboard({ readText: async () => "" }, async () => {
		const sheet = await show(new InMemoryRepository())
		const slide = () => sheet.root.querySelector("[data-step]")?.getAttribute("data-slide")
		// The sheet opening rises on its own; its first step does not slide as well.
		expect(slide()).toBeNull()

		await sheet.click("from-link")
		expect(slide()).toBe("in")
		await sheet.click("back")
		expect(sheet.step()).toBe("start")
		expect(slide()).toBe("out")

		await sheet.click("paste-by-hand")
		expect(slide()).toBe("in")
		await sheet.click("back")
		expect(slide()).toBe("out")
	})
})

test("without a readable clipboard, the link step slides in over the text and Back slides the text in again", async () => {
	await withClipboard(undefined, async () => {
		const sheet = await show(new InMemoryRepository())
		const slide = () => sheet.root.querySelector("[data-step]")?.getAttribute("data-slide")
		expect(slide()).toBeNull()
		await sheet.click("from-link")
		expect(slide()).toBe("in")
		await sheet.click("back")
		expect(slide()).toBe("out")
	})
})

test("a failure with no message of its own says so once, not twice", async () => {
	const text = await oneCardBackup()
	await withClipboard({ readText: async () => text }, async () => {
		const repo = new InMemoryRepository()
		repo.listLimitGroups = () => Promise.reject("not an error")
		const sheet = await show(repo)
		await sheet.click("paste-clipboard")

		const alert = sheet.root.querySelector('[role="alert"]')?.textContent ?? ""
		expect(alert.split("Could not restore that copy.").length - 1).toBe(1)
	})
})
