import type { SheetTab } from "#lib/ui/sheet-tab"

import { createRawSnippet, flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import FilterSheet from "#components/organisms/FilterSheet.svelte"
import { setLocale } from "#lib/i18n/index"

/**
 * The frame every filter panel shares: the detail panel (`DetailPanel`, the card and list panels'
 * look) headed by its heading with the icon-only ×, and in its body tabs for *Filter*, *Sort* and
 * *Group* over their panels, then *Clear all* and the apply button.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const part = (name: string) =>
	createRawSnippet(() => ({ render: () => `<fieldset data-part="${name}"><legend>${name}</legend></fieldset>` }))

type Options = { shown?: number; label?: string; tab?: SheetTab; sort?: boolean; group?: boolean }

const show = (options: Options = {}) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	const calls: string[] = []
	mounted = mount(FilterSheet, {
		target: document.body,
		props: {
			heading: "Filter and sort",
			shown: options.shown ?? 5,
			label: options.label ?? "Show 5 results",
			...(options.tab ? { tab: options.tab } : {}),
			onclear: () => calls.push("clear"),
			onapply: () => calls.push("apply"),
			onclose: () => calls.push("close"),
			filterPart: part("filter"),
			...(options.sort === false ? {} : { sortPart: part("sort") }),
			...(options.group === false ? {} : { groupPart: part("group") }),
		},
	})
	flushSync()
	const root = document.body
	return {
		root,
		calls,
		click: (selector: string) => {
			root.querySelector<HTMLElement>(selector)?.click()
			flushSync()
		},
		key: (selector: string, key: string) => {
			root.querySelector<HTMLElement>(selector)?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
			flushSync()
		},
	}
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""
const tabs = (root: ParentNode) => [...root.querySelectorAll<HTMLButtonElement>("[role=tab]")]
const visible = (root: ParentNode) =>
	[...root.querySelectorAll<HTMLElement>("[role=tabpanel]")].filter((p) => !p.hidden).map((p) => p.dataset["tab"])

test("draws the heading, a tab per part and the footer", () => {
	const { root } = show()
	expect(text(root.querySelector(".detail-panel__head h2"))).toBe("Filter and sort")
	const list = root.querySelector("[role=tablist]")
	expect(list?.classList.contains("filter-tabs")).toBe(true)
	expect(list?.getAttribute("aria-label")).toBe("Filter and sort")
	expect(tabs(root).map((t) => [t.dataset["tab"], text(t)])).toEqual([
		["filter", "Filter"],
		["sort", "Sort"],
		["group", "Group"],
	])
	const clear = root.querySelector(".filter-footer [data-action=clear]")
	expect(clear?.getAttribute("data-variant")).toBe("quiet")
	expect(text(clear)).toBe("Clear all")
	expect(text(root.querySelector(".filter-footer [data-action=apply]"))).toBe("Show 5 results")
})

test("opens narrow, as a filter holds less than a record (DD-244)", () => {
	show()
	expect(document.documentElement.style.getPropertyValue("--cc-detail-panel")).toBe("var(--cc-detail-panel-sm)")
})

test("opens on Filter by default, or on the tab asked for", () => {
	const { root } = show()
	expect(visible(root)).toEqual(["filter"])
	expect(tabs(root).map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"])
	expect(tabs(root).map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"])
	const sorted = show({ tab: "sort" })
	expect(visible(sorted.root)).toEqual(["sort"])
	expect(sorted.root.querySelector("[role=tabpanel][data-tab=sort] [data-part=sort]")).not.toBeNull()
})

test("each tab controls its panel, which it labels", () => {
	const { root } = show()
	for (const tab of tabs(root)) {
		const panel = root.querySelector(`#${tab.getAttribute("aria-controls")}`)
		expect(panel?.getAttribute("role")).toBe("tabpanel")
		expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id)
	}
})

test("a tab shows its panel and keeps the others in the page, hidden", () => {
	const { root, click } = show()
	click("[role=tab][data-tab=group]")
	expect(visible(root)).toEqual(["group"])
	expect(root.querySelector("[data-part=filter]")).not.toBeNull()
	expect(root.querySelector("[role=tab][data-tab=group]")?.getAttribute("aria-selected")).toBe("true")
})

test("arrow keys, Home and End move between tabs and take focus, wrapping", () => {
	const { root, key } = show()
	key("[role=tab][data-tab=filter]", "ArrowRight")
	expect(visible(root)).toEqual(["sort"])
	expect(document.activeElement?.getAttribute("data-tab")).toBe("sort")
	key("[role=tab][data-tab=sort]", "End")
	expect(visible(root)).toEqual(["group"])
	key("[role=tab][data-tab=group]", "ArrowRight")
	expect(visible(root)).toEqual(["filter"])
	key("[role=tab][data-tab=filter]", "ArrowLeft")
	expect(visible(root)).toEqual(["group"])
	key("[role=tab][data-tab=group]", "Home")
	expect(visible(root)).toEqual(["filter"])
})

test("a part left out has no tab; asking for it opens on Filter", () => {
	const { root } = show({ sort: false, tab: "sort" })
	expect(tabs(root).map((t) => t.dataset["tab"])).toEqual(["filter", "group"])
	expect(visible(root)).toEqual(["filter"])
})

test("with only a sort part (a tab with no filters) there are no tabs, and the sort shows", () => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	mounted = mount(FilterSheet, {
		target: document.body,
		props: {
			heading: "Sort",
			shown: 2,
			label: "Show 2 cards",
			tab: "sort",
			onclear: () => {},
			onapply: () => {},
			onclose: () => {},
			sortPart: part("sort"),
		},
	})
	flushSync()
	expect(tabs(document.body)).toHaveLength(0)
	expect(visible(document.body)).toEqual(["sort"])
	expect(document.querySelector('[data-part="filter"]')).toBeNull()
})

test("Clear all asks the page and keeps the panel open", () => {
	const { root, click, calls } = show()
	click("[data-action=clear]")
	expect(calls).toEqual(["clear"])
	expect(root.querySelector("aside.detail-panel .filter-footer")).not.toBeNull()
})

test("nothing to show disables the apply button", () => {
	const { root } = show({ shown: 0, label: "Nothing matches" })
	expect((root.querySelector("[data-action=apply]") as HTMLButtonElement).disabled).toBe(true)
})

test("apply asks the page to apply, and nothing else", async () => {
	const { click, calls } = show()
	click("[data-action=apply]")
	await new Promise((resolve) => setTimeout(resolve, 450))
	expect(calls).toEqual(["apply"])
})

test("the tabs follow a switch of language", () => {
	const { root } = show()
	setLocale("th")
	flushSync()
	expect(text(tabs(root)[0])).not.toBe("Filter")
})

test("is the detail panel: an aside named by its heading, with the icon-only quiet ×", () => {
	const { root } = show()
	expect(root.querySelector("dialog")).toBeNull()
	const aside = root.querySelector("aside.detail-panel")
	expect(aside).not.toBeNull()
	expect(aside?.hasAttribute("data-placement")).toBe(false)
	const heading = aside?.querySelector(".detail-panel__head .detail-panel__title h2")
	expect(text(heading)).toBe("Filter and sort")
	expect(aside?.getAttribute("aria-labelledby")).toBe(heading?.id ?? null)
	const close = aside?.querySelector<HTMLButtonElement>(".detail-panel__head button[data-action=close-panel]")
	expect(close?.classList.contains("detail-panel__icon")).toBe(true)
	expect(close?.getAttribute("data-variant")).toBe("quiet")
	expect(close?.getAttribute("aria-label")).toBe("Close")
	expect(text(close)).toBe("")
	expect(close?.querySelector("svg")).not.toBeNull()
	// One way to close: the panel's ×, not a worded Close as well.
	expect(aside?.querySelectorAll("[data-action=close]")).toHaveLength(0)
})

test("its body holds the tabs, the tab panels and the footer, in that order", () => {
	const { root } = show()
	const body = root.querySelector("aside.detail-panel .detail-panel__body")
	expect(body).not.toBeNull()
	const order = [...(body?.querySelectorAll(".filter-tabs, .filter-panel, .filter-footer") ?? [])].map(
		(el) => el.className.split(" ").find((name) => name.startsWith("filter-")) ?? "",
	)
	expect(order).toEqual(["filter-tabs", "filter-panel", "filter-panel", "filter-panel", "filter-footer"])
	expect(root.querySelector(".detail-panel__head [role=tablist]")).toBeNull()
})

test("opens on the tab asked for, inside the panel", () => {
	const { root } = show({ tab: "group" })
	expect(root.querySelector("aside.detail-panel [role=tabpanel][data-tab=group]")?.hasAttribute("hidden")).toBe(false)
	expect(visible(root)).toEqual(["group"])
})

test("closes from × and from Escape", () => {
	const { click, calls } = show()
	click("[data-action=close-panel]")
	expect(calls).toEqual(["close"])
	const again = show()
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
	flushSync()
	expect(again.calls).toEqual(["close"])
})

test("takes focus as it opens and hands it back to the control that opened it", () => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	const opener = document.createElement("button")
	opener.dataset["action"] = "filter"
	document.body.append(opener)
	opener.focus()
	const target = document.createElement("div")
	document.body.append(target)
	mounted = mount(FilterSheet, {
		target,
		props: {
			heading: "Filter and sort",
			shown: 5,
			label: "Show 5 results",
			onclear: () => {},
			onapply: () => {},
			onclose: () => {},
			filterPart: part("filter"),
		},
	})
	flushSync()
	expect(document.querySelector("aside.detail-panel")?.contains(document.activeElement)).toBe(true)
	unmount(mounted)
	mounted = undefined
	expect(document.activeElement).toBe(opener)
})
