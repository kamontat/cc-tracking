import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * The sheet's look: a bottom sheet on a phone, and from 900px (the app's one breakpoint) a
 * centred dialog -- or, for a filter sheet (`data-placement="side"`), a panel docked to the
 * screen's inline end, its full height, sliding in from that side. UI-01: every value comes
 * from tokens.css.
 */
const SOURCE = "src/components/molecules/Sheet.svelte"

const css = async () => {
	const source = await readFile(SOURCE, "utf8")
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

/** Everything outside an @media block: what a phone gets. */
const outsideMedia = (sheet: string): string => {
	let out = sheet
	for (const query of [/min-width/, /max-width/, /prefers-reduced-motion/]) {
		for (const block of mediaBlocks(out, query)) out = out.replace(block, "")
	}
	return out
}

const WIDE = /\(min-width:\s*900px\)/
/** The side sheet's own rule: the dialog itself, not its backdrop, body or open state. */
const SIDE = /^\s*dialog\[data-placement=["']?side["']?\]\s*$/
/** Any rule naming a side sheet at all. */
const ANY_SIDE = /data-placement=["']?side/

test("the breakpoint is the app's own: 900px, as tokens.css and app.css use", async () => {
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	expect(tokens).toMatch(/@media \(min-width: 900px\)/)
	expect(mediaBlocks(await css(), WIDE).length).toBeGreaterThan(0)
})

test("on a phone every sheet, the filter sheet too, is a bottom sheet rising from the bottom edge", async () => {
	const phone = outsideMedia(await css())
	// No phone-width rule moves a side sheet off the bottom edge.
	expect(rules(phone, ANY_SIDE)).toBe("")
	const base = rules(phone, /^\s*dialog\s*$/)
	expect(base).toMatch(/margin:\s*auto 0 0/)
	expect(base).toMatch(/inline-size:\s*100%/)
	expect(phone).toMatch(/@keyframes sheet-rise\s*\{[^}]*from\s*\{[^}]*translateY\(100%\)/)
	expect(rules(phone, /^\s*dialog\[open\]\s*$/)).toMatch(/sheet-rise/)
})

test("from 900px a side sheet docks to the inline end, the screen's full height", async () => {
	const wide = mediaBlocks(await css(), WIDE).join("\n")
	const side = rules(wide, SIDE)
	expect(side, "a dialog[data-placement=side] rule in the 900px block").not.toBe("")
	// Pushed to the inline end: margin-inline-start: auto, or a margin shorthand whose inline start is auto.
	expect(side).toMatch(/margin-inline-start:\s*auto|margin:\s*0\s+0\s+0\s+auto|margin-inline:\s*auto\s+0/)
	// The screen's full height, not the centred dialog's.
	expect(side).toMatch(/(?:block-size|max-block-size|height|max-height):\s*100dvh/)
	// Its width is a token, never a literal.
	expect(side).toMatch(/inline-size:[^;]*var\(--cc-[\w-]+\)/)
})

test("from 900px a side sheet slides in from the inline end and back out", async () => {
	const sheet = await css()
	const wide = mediaBlocks(sheet, WIDE).join("\n")
	const opening = rules(wide, /dialog\[data-placement=["']?side["']?\]\[open\](?![^,{]*data-closing)/)
	const name = opening.match(/animation(?:-name)?:\s*([\w-]+)/)?.[1]
	expect(name, "the open side sheet's animation").toBeTruthy()
	expect(sheet).toMatch(new RegExp(`@keyframes ${name}\\s*\\{[^}]*translateX\\(100%\\)`))
	const closing = rules(wide, /dialog\[data-placement=["']?side["']?\]\[open\]:global\(\[data-closing\]\)/)
	const out = closing.match(/animation(?:-name)?:\s*([\w-]+)/)?.[1]
	expect(out, "the closing side sheet's animation").toBeTruthy()
	expect(sheet).toMatch(new RegExp(`@keyframes ${out}\\s*\\{[^}]*translateX\\(100%\\)`))
})

test("a side sheet's motion stands down under reduced motion", async () => {
	const reduced = mediaBlocks(await css(), /prefers-reduced-motion/).join("\n")
	// The reduced-motion rule names the open dialog generally (or the side one), and stops it.
	expect(reduced).toMatch(/dialog\[open\][^{]*\{[^}]*animation:\s*none/)
})

test("the grab handle is a phone thing: hidden from 900px", async () => {
	const wide = mediaBlocks(await css(), WIDE).join("\n")
	expect(rules(wide, /\.grab/)).toMatch(/display:\s*none/)
})

test("the centred dialog from 900px is still the default for every sheet not side-docked", async () => {
	const wide = mediaBlocks(await css(), WIDE).join("\n")
	expect(rules(wide, /^\s*dialog\s*$/)).toMatch(/margin:\s*auto/)
})

test("the sheet's styles take every value from tokens.css: no literal colour or length", async () => {
	const sheet = (await css())
		// A safe-area inset's fallback is a literal by necessity.
		.replace(/env\([^)]*\)/g, "env()")
		// Keyframe percentages, translate/scale percentages and viewport units are not tokens.
		.replace(/\d+(?:\.\d+)?(?:%|dvh|dvw|vh|vw)/g, "")
	expect(sheet).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
	expect(sheet).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|color-mix)\(/)
	// Lengths outside the 900px query itself.
	const lengths = sheet.replace(/\(min-width:\s*900px\)/g, "").match(/\d+(?:\.\d+)?(?:px|rem|em)\b/g)
	expect(lengths).toBeNull()
	expect(sheet).not.toMatch(/\b\d+ms\b|\bcubic-bezier\(/)
})

test("a side sheet's width token is defined once, in tokens.css, in rem", async () => {
	const wide = mediaBlocks(await css(), WIDE).join("\n")
	const token = rules(wide, SIDE).match(/inline-size:[^;]*var\((--cc-[\w-]+)\)/)?.[1]
	expect(token).toBeTruthy()
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	expect(tokens).toMatch(new RegExp(`${token}:\\s*[^;]*\\d(?:\\.\\d+)?rem`))
})
