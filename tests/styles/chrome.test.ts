import { glob, readFile } from "node:fs/promises"
import { expect, test } from "vitest"

import { GROUP_COLORS } from "#lib/domain/group-color"

/** Build details live in Settings > About, so no page carries a footer of its own. */
test("no route page carries a footer", async () => {
	const offenders: string[] = []

	for await (const path of glob("src/{pages,layouts}/**/*.astro")) {
		const source = await readFile(path, "utf8")
		if (source.includes("<cc-site-footer")) offenders.push(path)
	}

	expect(offenders).toEqual([])
})

/** The shell's slots are checked on every rendered page in tests/pages/pages.test.ts. */
test("no route page carries the old header nav", async () => {
	const offenders: string[] = []

	for await (const path of glob("src/{pages,layouts}/**/*.astro")) {
		const source = await readFile(path, "utf8")
		if (source.includes("site-header__nav")) offenders.push(path)
	}

	expect(offenders).toEqual([])
})

/** Language and theme are picked on the settings page, not in every page's header. */
test("no route page carries a language picker in its header", async () => {
	const offenders: string[] = []

	for await (const path of glob("src/{pages,layouts}/**/*.astro")) {
		const source = await readFile(path, "utf8")
		if (source.includes("<cc-lang-switch>")) offenders.push(path)
	}

	expect(offenders).toEqual([])
})

/**
 * The dark palette is written twice in tokens.css -- once for a device in dark mode with no
 * explicit pick, once for an explicit dark pick -- because CSS cannot share one declaration
 * block between a media query and a plain selector. This keeps the two copies identical.
 */
const tokens = await readFile("src/styles/tokens.css", "utf8")

const blockAfter = (marker: string): string => {
	const at = tokens.indexOf(marker)
	if (at < 0) throw new Error(`no ${marker} in tokens.css`)
	const start = tokens.indexOf("{", at)
	let depth = 0
	for (let index = start; index < tokens.length; index++) {
		if (tokens[index] === "{") depth++
		if (tokens[index] === "}" && --depth === 0) {
			return tokens.slice(start + 1, index)
		}
	}
	throw new Error(`unclosed block after ${marker}`)
}

const declarations = (block: string) =>
	block
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.split(";")
		.map((line) => line.trim())
		.filter(Boolean)

const names = (block: string) => declarations(block).map((line) => line.slice(0, line.indexOf(":")).trim())

test("both dark palettes in the tokens declare the same values", () => {
	const system = declarations(blockAfter(':root:not([data-theme="light"])'))
	const picked = declarations(blockAfter(':root[data-theme="dark"]'))

	expect(system.length).toBeGreaterThan(0)
	expect(picked).toEqual(system)
})

test("every build but production has a tint", () => {
	for (const env of ["local", "preview"]) {
		const found = names(blockAfter(`:root[data-env="${env}"]`))
		expect(found).toContain("--cc-env")
	}
})

test("group pastels exist in both themes", () => {
	const wanted = GROUP_COLORS.flatMap((n) => [`--cc-group-${n}`, `--cc-group-${n}-text`, `--cc-group-${n}-soft`])
	for (const block of [blockAfter(":root {"), blockAfter(':root[data-theme="dark"]')]) {
		expect(names(block)).toEqual(expect.arrayContaining(wanted))
	}
})

test("dark palettes only override tokens the light palette defines", () => {
	const light = names(blockAfter(":root {"))
	for (const name of names(blockAfter(':root[data-theme="dark"]'))) {
		if (name === "color-scheme") continue
		expect(light).toContain(name)
	}
})

test("leading leaves room for Thai", () => {
	const light = declarations(blockAfter(":root {"))
	const value = (name: string) =>
		light
			.find((line) => line.startsWith(`${name}:`))
			?.split(":")[1]
			?.trim() ?? ""
	expect(Number.parseFloat(value("--cc-leading"))).toBeGreaterThanOrEqual(1.65)
	expect(value("--cc-font-sans")).toContain('"Noto Sans Thai"')
})

// Nothing floats over a page (RD-25, DD-200): a phone's page clears the tab bar, a desktop's nothing more.
test("the page ends with room for the tab bar on a phone, and no room for a floating button", async () => {
	const css = await readFile("src/styles/app.css", "utf8")
	const rule = (from: number) => {
		const block = css.slice(css.indexOf("\n.page {", from))
		return block.slice(0, block.indexOf("}"))
	}
	const phone = rule(0)
	for (const token of ["--cc-tabbar-height", "safe-area-inset-bottom"]) expect(phone).toContain(token)
	expect(phone).not.toContain("--cc-bar-height")
	const wide = css.slice(css.indexOf("From 900px the bar is gone"))
	const wideRule = wide.slice(0, wide.indexOf("}\n}"))
	// From 900px it is `--cc-page-foot`, which the detail panel's column clears as well.
	expect(wideRule).toContain("padding-bottom: var(--cc-page-foot)")
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	const foot = tokens.match(/--cc-page-foot:([^;]+);/)?.[1] ?? ""
	expect(foot).toContain("safe-area-inset-bottom")
	expect(foot).not.toContain("--cc-bar-height")
	expect(css).not.toMatch(/\.fab\b|--fab-|--cc-fab-/)
})

test("no tint for a build the boot never stamps", () => {
	expect(() => blockAfter(':root[data-env="development"]')).toThrow()
})
