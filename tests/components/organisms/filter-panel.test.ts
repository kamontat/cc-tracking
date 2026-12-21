import type { SheetTab } from "#lib/ui/sheet-tab"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, describe, expect, test } from "vitest"

import CardsFilter from "#components/organisms/CardsFilter.svelte"
import LimitsFilter from "#components/organisms/LimitsFilter.svelte"
import ListsFilter from "#components/organisms/ListsFilter.svelte"
import OwedFilter from "#components/organisms/OwedFilter.svelte"
import TrendsFilter from "#components/organisms/TrendsFilter.svelte"
import TxFilter from "#components/organisms/TxFilter.svelte"
import { DEFAULT_CARDS_VIEW } from "#lib/domain/cards-view"
import { DEFAULT_LIMITS_VIEW } from "#lib/domain/limits-view"
import { DEFAULT_OWED_PLAN } from "#lib/domain/owed-plan"
import { DEFAULT_OWNERS } from "#lib/domain/owner"
import { DEFAULT_LISTS_FILTER, DEFAULT_TX_FILTER } from "#lib/domain/transactions"
import { DEFAULT_TRENDS_VIEW } from "#lib/domain/trends"
import { setLocale } from "#lib/i18n/index"

/**
 * Every filter sheet is the detail panel (`DetailPanel`: a column beside the list from 900px, a
 * sheet over it on a phone), and still opens on the tab of the control that opened it (DD-194).
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const places = [{ id: "krabi", name: "Krabi", takesPurchases: true }]
const common = { onapply: () => {}, onclose: () => {} }

// biome-ignore lint/suspicious/noExplicitAny: each organism's props differ; the table keeps them side by side.
type Case = { name: string; component: any; props: Record<string, unknown>; tabs: SheetTab[] }

const cases: Case[] = [
	{
		name: "CardsFilter",
		component: CardsFilter,
		props: { view: DEFAULT_CARDS_VIEW, locations: places, count: () => 3 },
		tabs: ["filter", "sort", "group"],
	},
	{
		name: "TxFilter",
		component: TxFilter,
		props: { cards: [], filter: DEFAULT_TX_FILTER, sort: "date", dir: "desc", by: "day", count: () => 3 },
		tabs: ["filter", "sort", "group"],
	},
	{
		name: "LimitsFilter",
		component: LimitsFilter,
		props: { view: DEFAULT_LIMITS_VIEW, count: () => 3 },
		tabs: ["filter", "sort"],
	},
	{
		name: "ListsFilter",
		component: ListsFilter,
		props: { cards: [], filter: DEFAULT_LISTS_FILTER, by: "status", count: () => 3 },
		tabs: ["filter", "group"],
	},
	{
		name: "OwedFilter",
		component: OwedFilter,
		props: { view: DEFAULT_OWED_PLAN, locations: places, owners: DEFAULT_OWNERS, count: () => 3 },
		tabs: ["filter"],
	},
	{
		name: "TrendsFilter",
		component: TrendsFilter,
		props: { view: DEFAULT_TRENDS_VIEW, locations: places, owners: DEFAULT_OWNERS, count: () => 3 },
		tabs: ["filter"],
	},
]

const open = (component: Case["component"], props: Record<string, unknown>) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	mounted = mount(component, { target: document.body, props: { ...common, ...props } })
	flushSync()
	const aside = document.querySelector<HTMLElement>("aside.detail-panel")
	if (!aside) throw new Error("no detail panel")
	return aside
}

const shown = () =>
	[...document.querySelectorAll<HTMLElement>("[role=tabpanel]")].filter((p) => !p.hidden).map((p) => p.dataset["tab"])

describe.each(cases)("$name", ({ component, props, tabs }) => {
	test("opens as the detail panel, headed and labelled by its heading, its footer in the body", () => {
		const aside = open(component, props)
		expect(document.querySelector("dialog")).toBeNull()
		const heading = aside.querySelector(".detail-panel__head h2")
		expect(heading?.textContent?.trim()).toBeTruthy()
		expect(aside.getAttribute("aria-labelledby")).toBe(heading?.id ?? null)
		expect(aside.querySelector(".detail-panel__head [data-action=close-panel]")).not.toBeNull()
		expect(aside.querySelector(".detail-panel__body .filter-footer [data-action=apply]")).not.toBeNull()
	})

	test("× and Escape ask the page to close it", () => {
		let closed = 0
		const onclose = () => {
			closed += 1
		}
		const aside = open(component, { ...props, onclose })
		aside.querySelector<HTMLButtonElement>("[data-action=close-panel]")?.click()
		expect(closed).toBe(1)
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
		expect(closed).toBe(2)
	})

	test.each(tabs)("opens on the %s tab when asked", (tab) => {
		open(component, { ...props, tab })
		expect(shown()).toEqual([tab])
		if (tabs.length > 1) {
			expect(document.querySelector(`[role=tab][data-tab=${tab}]`)?.getAttribute("aria-selected")).toBe("true")
		}
	})

	test("opens on Filter when no tab is asked for", () => {
		open(component, props)
		expect(shown()).toEqual(["filter"])
	})
})
