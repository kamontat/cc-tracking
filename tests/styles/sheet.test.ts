import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

import { WIDE_QUERY } from "#lib/ui/wide"

/**
 * The modal panel's look (the payment, add-a-card and list sheets, Restore, Purge; DD-247): below
 * 900px a bottom sheet (`SheetPanel`, modal), from 900px a centred dialog (`PopupPanel`). The
 * molecule `ModalPanel` picks the frame by the breakpoint, so each frame's styles hold one look
 * with no query of its own. The filter sheets are side panels (tests/styles/filter-panel.test.ts).
 * UI-01: every value comes from tokens.css.
 */
const SHEET = "src/components/atoms/SheetPanel.svelte"
const POPUP = "src/components/atoms/PopupPanel.svelte"

const css = async (path: string) => {
	const source = await readFile(path, "utf8")
	// The style block alone, its comments dropped so their words are not read as rules or values.
	return source
		.slice(source.indexOf("<style>") + "<style>".length, source.indexOf("</style>"))
		.replace(/\/\*[\s\S]*?\*\//g, "")
}

/** The body of every `@media (<query>) { ... }` block, found by matching its braces. */
const mediaBlocks = (sheet: string, query: RegExp): string[] => {
	const blocks: string[] = []
	const at = /@media\s*([^{]+)\{/g
	for (let match = at.exec(sheet); match; match = at.exec(sheet)) {
		if (!query.test(match[1] ?? "")) continue
		let depth = 1
		let i = at.lastIndex
		for (; i < sheet.length && depth > 0; i++) {
			if (sheet[i] === "{") depth++
			else if (sheet[i] === "}") depth--
		}
		blocks.push(sheet.slice(at.lastIndex, i - 1))
	}
	return blocks
}

/** The declarations of every top-level rule in `block` whose selector list matches `selector`. */
const rules = (block: string, selector: RegExp): string => {
	const found: string[] = []
	const rule = /([^{}]+)\{([^{}]*)\}/g
	for (let match = rule.exec(block); match; match = rule.exec(block)) {
		if (selector.test(match[1] ?? "")) found.push(match[2] ?? "")
	}
	return found.join("\n")
}

test("the breakpoint is the app's own: 900px, as tokens.css and app.css use", async () => {
	expect(WIDE_QUERY).toBe("(min-width: 900px)")
	expect(await readFile("src/styles/tokens.css", "utf8")).toMatch(/@media \(min-width: 900px\)/)
	const molecule = await readFile("src/components/molecules/ModalPanel.svelte", "utf8")
	expect(molecule).toMatch(/import PopupPanel from "#components\/atoms\/PopupPanel\.svelte"/)
	expect(molecule).toMatch(/import SheetPanel from "#components\/atoms\/SheetPanel\.svelte"/)
	expect(molecule).toMatch(/isWide\(\)/)
	// Each frame is one look: neither switches on the screen's width itself.
	for (const path of [SHEET, POPUP]) expect(mediaBlocks(await css(path), /width/)).toEqual([])
})

test("on a phone every modal panel is a bottom sheet rising from the bottom edge", async () => {
	const phone = await css(SHEET)
	const base = rules(phone, /^\s*dialog\s*$/)
	expect(base).toMatch(/margin:\s*auto 0 0/)
	expect(base).toMatch(/inline-size:\s*100%/)
	expect(phone).toMatch(/@keyframes sheet-rise\s*\{[^}]*from\s*\{[^}]*translateY\(100%\)/)
	expect(rules(phone, /^\s*dialog\[open\]\s*$/)).toMatch(/sheet-rise/)
})

test("the modal panel's motion stands down under reduced motion, in either frame", async () => {
	for (const path of [SHEET, POPUP]) {
		const reduced = mediaBlocks(await css(path), /prefers-reduced-motion/).join("\n")
		expect(reduced).toMatch(/dialog\[open\][^{]*\{[^}]*animation:\s*none/)
	}
})

test("the grab handle is a phone thing: the sheet draws one, the dialog none", async () => {
	expect(await readFile(SHEET, "utf8")).toMatch(/<span class="grab" aria-hidden="true"><\/span>/)
	expect(await readFile(POPUP, "utf8")).not.toMatch(/class="grab"/)
})

test("from 900px a modal panel is a centred dialog", async () => {
	expect(rules(await css(POPUP), /^\s*dialog\s*$/)).toMatch(/margin:\s*auto;/)
})

test("the frames' styles take every value from tokens.css: no literal colour or length", async () => {
	for (const path of [SHEET, POPUP]) {
		const sheet = (await css(path))
			// A safe-area inset's fallback is a literal by necessity.
			.replace(/env\([^)]*\)/g, "env()")
			// Keyframe percentages, translate/scale percentages and viewport units are not tokens.
			.replace(/\d+(?:\.\d+)?(?:%|dvh|dvw|vh|vw)/g, "")
		expect(sheet).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
		expect(sheet).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|color-mix)\(/)
		expect(sheet.match(/\d+(?:\.\d+)?(?:px|rem|em)\b/g)).toBeNull()
		expect(sheet).not.toMatch(/\b\d+ms\b|\bcubic-bezier\(/)
	}
})

test("the modal panel has no side placement: the filter panel is a side panel, not a second look", async () => {
	for (const path of [SHEET, POPUP]) {
		const source = await readFile(path, "utf8")
		expect(source).not.toMatch(/data-placement/)
		expect(source).not.toMatch(/translateX\(100%\)/)
	}
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	expect(tokens).not.toMatch(/--cc-sheet-side\b/)
})
