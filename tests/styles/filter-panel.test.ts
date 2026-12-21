import { glob, readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * The filter, sort and group panel is the detail panel (`DetailPanel`, RD-23): the card, list and
 * day panels' look, from the one molecule. These guard against a second copy of that look: a
 * filter-only panel, a restyled detail panel, or the side sheet it replaced.
 */
const DETAIL_PANEL = "src/components/molecules/DetailPanel.svelte"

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

test("FilterSheet draws its panel with DetailPanel, not a sheet or an aside of its own", async () => {
	const source = await readFile("src/components/organisms/FilterSheet.svelte", "utf8")
	expect(source).toMatch(/import DetailPanel from "#components\/molecules\/DetailPanel\.svelte"/)
	expect(source).toMatch(/<DetailPanel\b/)
	expect(source).not.toMatch(/molecules\/Sheet\.svelte/)
	const markup = source.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "")
	expect(markup).not.toMatch(/<(?:aside|dialog)\b/)
	// Its look is DetailPanel's: FilterSheet styles nothing of the panel.
	expect(styleOf("FilterSheet.svelte", source)).not.toMatch(/detail-panel/)
})

test("only DetailPanel styles the detail panel itself; elsewhere rules reach only what sits inside it", async () => {
	const offenders: string[] = []
	for (const { path, css } of await sources()) {
		if (path === DETAIL_PANEL) continue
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
