// @vitest-environment node
import { readFile } from "node:fs/promises"
import { describe, expect, test } from "vitest"

import PageTabs from "#components/molecules/PageTabs.astro"
import { en } from "#lib/i18n/en"
import { EXPERIMENTS } from "#lib/ui/experiments.svelte"
import { createContainer, parseHtml } from "../../container"

const TABS = [
	{ href: "/cards", label: "cards.tab.cards" },
	{ href: "/cards/limits", label: "cards.tab.limits" },
] as const

const render = async (current: string) =>
	parseHtml(
		await (await createContainer()).renderToString(PageTabs, {
			props: { title: "cards.title", label: "cards.tabs", tabs: TABS, current },
		}),
	)

describe("PageTabs", () => {
	test("heads the page with its translated title", async () => {
		const h1 = (await render("/cards")).querySelector("h1")
		expect(h1?.getAttribute("data-i18n")).toBe("cards.title")
		expect(h1?.textContent).toBe(en["cards.title"])
	})

	test("links every tab in order, each its own address with its translated label", async () => {
		const links = [...(await render("/cards")).querySelectorAll("nav a")]
		expect(links.map((a) => a.getAttribute("href"))).toEqual(["/cards", "/cards/limits"])
		expect(links.map((a) => a.querySelector("span")?.getAttribute("data-i18n"))).toEqual([
			"cards.tab.cards",
			"cards.tab.limits",
		])
		expect(links.map((a) => a.textContent?.trim())).toEqual([en["cards.tab.cards"], en["cards.tab.limits"]])
	})

	test("marks only the tab on show", async () => {
		const marked = (doc: Awaited<ReturnType<typeof render>>) =>
			[...doc.querySelectorAll("nav a")].map((a) => a.getAttribute("aria-current"))
		expect(marked(await render("/cards"))).toEqual(["page", null])
		expect(marked(await render("/cards/limits"))).toEqual([null, "page"])
	})

	test("is a nav named in the reader's language", async () => {
		const nav = (await render("/cards")).querySelector("nav")
		expect(nav?.getAttribute("aria-label")).toBe(en["cards.tabs"])
		expect(nav?.getAttribute("data-i18n-aria-label")).toBe("cards.tabs")
		expect(nav?.classList.contains("page-tabs__nav")).toBe(true)
	})

	test("puts the title and the tabs in one bar, in that order; the divider is drawn by the tabs", async () => {
		const bar = (await render("/cards")).querySelector(".page-tabs")
		expect([...(bar?.children ?? [])].map((child) => child.tagName)).toEqual(["H1", "NAV"])
	})

	// When the title and the tabs don't fit on one line (a narrow list beside an open side panel, a
	// long Thai title), the tabs drop under the title instead of scrolling out of sight (DD-197).
	test("wraps the tabs under the title when they don't fit, the divider going with them", async () => {
		const css = (await readFile("src/components/molecules/PageTabs.astro", "utf8")).split("<style>")[1] ?? ""
		const rule = (selector: string) => css.match(new RegExp(`\\n\\t${selector} \\{([^}]*)\\}`))?.[1] ?? ""
		expect(rule("\\.page-tabs")).toMatch(/flex-wrap: wrap/)
		// The divider sits just before the tabs; on a line of their own it falls left of the bar and is clipped.
		expect(rule("\\.page-tabs")).toMatch(/overflow-x: clip/)
		expect(rule("nav")).toMatch(/margin-inline-start: calc\(-1 \* var\(--cc-space-3\)\)/)
		expect(rule("nav")).toMatch(/padding-inline-start: var\(--cc-space-3\)/)
		expect(rule("nav")).toMatch(/background:\s*linear-gradient\(var\(--cc-border\), var\(--cc-border\)\) no-repeat/)
		expect(css).not.toContain("page-tabs__divider")
	})

	test("draws one rule under the whole bar, and only the tabs scroll sideways", async () => {
		const css = (await readFile("src/components/molecules/PageTabs.astro", "utf8")).split("<style>")[1] ?? ""
		const rule = (selector: string) => css.match(new RegExp(`\\n\\t${selector} \\{([^}]*)\\}`))?.[1] ?? ""
		expect(rule("\\.page-tabs")).toMatch(/border-block-end: var\(--cc-border-width\) solid var\(--cc-border\)/)
		expect(rule("\\.page-tabs")).toMatch(/flex-direction: row/)
		expect(rule("nav")).not.toMatch(/border-block-end/)
		expect(rule("nav")).toMatch(/overflow-x: auto/)
		expect(rule("nav")).toMatch(/scrollbar-width: none/)
		expect(rule("\\.page-tabs__title")).toMatch(/font-size: var\(--cc-text-xl\)/)
		expect(rule("\\.page-tabs__title")).toMatch(/flex: none/)
	})

	test("marks an experiment's tab by name, which the global CSS hides while that one is off (DD-231)", async () => {
		const doc = parseHtml(
			await (await createContainer()).renderToString(PageTabs, {
				props: {
					title: "nav.transactions",
					label: "tx.tabs",
					tabs: [
						{ href: "/transactions", label: "tx.tab.ledger" },
						{ href: "/transactions/trends", label: "tx.tab.trends", experiment: "trends" },
					],
					current: "/transactions",
				},
			}),
		)
		const links = [...doc.querySelectorAll("nav a")]
		expect(links.map((a) => a.getAttribute("data-experiment"))).toEqual([null, "trends"])
	})

	test.each(EXPERIMENTS)("app.css hides %s, and its off note, each on its own switch", async (name) => {
		const app = await readFile("src/styles/app.css", "utf8")
		const hide = app.match(/([^{}]*)\{\s*display: none;\s*\}/g) ?? []
		const hides = (selector: string) => hide.some((rule) => rule.includes(selector))
		expect(hides(`:root:not([data-experiments~="${name}"]) [data-experiment="${name}"]`)).toBe(true)
		expect(hides(`:root[data-experiments~="${name}"] [data-experiment-off="${name}"]`)).toBe(true)
	})

	test("holds nothing in the nav but the links", async () => {
		const nav = (await render("/cards")).querySelector("nav")
		expect([...(nav?.children ?? [])].every((child) => child.tagName === "A")).toBe(true)
	})
})
