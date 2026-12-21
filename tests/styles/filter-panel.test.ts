import { glob, readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * The filter, sort and group panel is a side panel (`SidePanel`, RD-23, DD-247): the card, list and
 * day panels' look, from the one molecule and its two frames (`SideBarPanel`, `SheetPanel`). These
 * guard against a second copy of that look: a filter-only panel, a restyled side panel, or the side
 * sheet it replaced.
 */
const PANEL_FILES = new Set([
	"src/components/molecules/SidePanel.svelte",
	"src/components/atoms/SideBarPanel.svelte",
	"src/components/atoms/SheetPanel.svelte",
])

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "")

/** The CSS a file holds: a stylesheet whole, a component's `<style>` blocks. */
const styleOf = (path: string, source: string): string => {
	if (path.endsWith(".css")) return stripComments(source)
	return stripComments([...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? "").join("\n"))
}

/** Every selector in a stylesheet, one per comma-separated item, with the rule's declarations. */
const selectors = (css: string): { selector: string; body: string }[] => {
	const out: { selector: string; body: string }[] = []
	for (const match of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
		for (const item of (match[1] ?? "").split(",")) out.push({ selector: item.trim(), body: match[2] ?? "" })
	}
	return out
}

const sources = async () => {
	const files: { path: string; css: string }[] = []
	for await (const path of glob("src/**/*.{css,svelte,astro}")) {
		files.push({ path, css: styleOf(path, await readFile(path, "utf8")) })
	}
	return files
}

/**
 * A selector whose subject is the panel or one of its own parts (`.detail-panel`,
 * `.detail-panel__head`, `.detail-panel[data-x]`, `.detail-panel:has(...)`), as opposed to
 * something inside it (`.detail-panel__body .card-form .actions`).
 */
const PANEL_ITSELF = /^\.detail-panel(?:__[\w-]+)?(?:\[[^\]]*\]|:{1,2}[\w-]+(?:\([^)]*\))?)*$/

test("FilterSheet draws its panel with SidePanel, not a modal panel or an aside of its own", async () => {
	const source = await readFile("src/components/organisms/FilterSheet.svelte", "utf8")
	expect(source).toMatch(/import SidePanel from "#components\/molecules\/SidePanel\.svelte"/)
	expect(source).toMatch(/<SidePanel\b/)
	expect(source).not.toMatch(/molecules\/ModalPanel\.svelte/)
	const markup = source.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "")
	expect(markup).not.toMatch(/<(?:aside|dialog)\b/)
	// Its look is SidePanel's: FilterSheet styles nothing of the panel.
	expect(styleOf("FilterSheet.svelte", source)).not.toMatch(/detail-panel/)
})

test("only the side panel's molecule and frames style the panel itself; elsewhere rules reach only what sits inside it", async () => {
	const offenders: string[] = []
	for (const { path, css } of await sources()) {
		if (PANEL_FILES.has(path)) continue
		for (const { selector } of selectors(css)) {
			if (PANEL_ITSELF.test(selector)) offenders.push(`${path}: ${selector}`)
			// The panel restyled by what it holds (`.detail-panel:has(.filter-footer)`, say) is a second look too.
			if (/^\.detail-panel[\w-]*[^\s>+~]*:has\(/.test(selector)) offenders.push(`${path}: ${selector}`)
		}
	}
	expect(offenders).toEqual([])
})

test("no filter rule draws a panel of its own: no fixed position or panel width", async () => {
	const offenders: string[] = []
	for (const { path, css } of await sources()) {
		for (const { selector, body } of selectors(css)) {
			if (!/\.filter-|\[data-placement/.test(selector)) continue
			if (/position:\s*fixed|var\(--cc-(?:detail-panel|sheet-[\w-]*)\)/.test(body)) {
				offenders.push(`${path}: ${selector}`)
			}
		}
	}
	expect(offenders).toEqual([])
})

test("the side sheet it replaced is gone: no data-placement, no side-sheet token", async () => {
	const hits: string[] = []
	for await (const path of glob("src/**/*.{css,svelte,astro,ts}")) {
		if ((await readFile(path, "utf8")).includes("data-placement")) hits.push(path)
	}
	expect(hits).toEqual([])
	expect(await readFile("src/styles/tokens.css", "utf8")).not.toMatch(/--cc-sheet-side\b/)
})
