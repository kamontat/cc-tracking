import { glob, readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/*
 * DD-254: wherever a limit group's colour fills a background, its pattern is drawn over it too.
 * The last-4 chips, the card hero, the limit hero and the limit tiles carry `data-p` beside
 * `data-g`, and each draws `--g-pattern` at a strength light enough for the text on it.
 */

test("every last-4 chip that wears a group colour carries the group's pattern too", async () => {
	const root = "src/components/"
	let seen = 0
	for await (const file of glob("**/*.svelte", { cwd: root })) {
		const body = await readFile(`${root}${file}`, "utf8")
		for (const tag of body.match(/<span\s+class="mini[^"]*"[^>]*>/g) ?? []) {
			if (!tag.includes("data-g=")) continue
			seen++
			expect(tag, file).toContain("data-p=")
		}
	}
	expect(seen).toBeGreaterThan(10)
})

test("a chip draws the pattern faintly over its colour, under its digits", async () => {
	const app = await readFile("src/styles/app.css", "utf8")
	const rule = app.match(/\.mini\[data-p\] \{[^}]*\}/)?.[0] ?? ""
	expect(rule).toContain("--g-strength: var(--cc-pattern-fill)")
	expect(rule).toContain("background-image: var(--g-pattern)")
	expect(rule).toContain("background-size: var(--g-pattern-size)")
})

test.each([
	["molecules/CardTile.svelte", ".tile[data-p]", "--cc-pattern-fill"],
	["organisms/CardHero.svelte", ".hero[data-p]", "--cc-pattern-fill"],
	["organisms/LimitPanel.svelte", ".limit-hero[data-p]", "--cc-pattern-ground"],
	["organisms/GroupPanels.svelte", ".ltile[data-p]", "--cc-pattern-ground"],
])("%s draws the pattern on %s", async (file, selector, strength) => {
	const body = await readFile(`src/components/${file}`, "utf8")
	const escaped = selector.replace(/[.[\]]/g, "\\$&")
	const rule = body.match(new RegExp(`${escaped} \\{[^}]*\\}`))?.[0] ?? ""
	expect(rule).toContain(`--g-strength: var(${strength})`)
	expect(rule).toContain("background-image: var(--g-pattern)")
	expect(rule).toContain("background-size: var(--g-pattern-size)")
})
