import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * Beside an open side panel the list can be down to its least (DD-244), far narrower than a phone,
 * on a wide screen. So the search row and the rows follow their own width (container queries),
 * not the screen's. Layout is CSS, which happy-dom doesn't lay out, so these hold the rules.
 */
const app = await readFile("src/styles/app.css", "utf8")
const row = (await readFile("src/components/molecules/ActionRow.svelte", "utf8")).split("<style>")[1] ?? ""

const block = (css: string, at: string): string => {
	const start = css.indexOf(at)
	if (start < 0) return ""
	let depth = 0
	for (let i = css.indexOf("{", start); i < css.length; i++) {
		if (css[i] === "{") depth++
		if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1)
	}
	return ""
}

test("the search row puts the search on its own line, the buttons sharing the next, when it is narrow", () => {
	expect(app).toMatch(/\.tx-controls\s*\{[^}]*container:\s*tx-controls\s*\/\s*inline-size/)
	const narrow = block(app, "@container tx-controls (max-width: 20rem)")
	expect(narrow).toMatch(/\.tx-ctl\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*row;[^}]*flex-wrap:\s*wrap/)
	expect(narrow).toMatch(/\.tx-ctl > \.tx-search\s*\{[^}]*flex:\s*1 0 100%/)
	expect(narrow).toMatch(
		/\.tx-ctl > :not\(\.tx-search\)\s*\{[^}]*flex:\s*1 1 0;[^}]*padding-block:\s*var\(--cc-space-3\)/,
	)
})

test("a narrow row puts its amount under its title, the lead and the chevron beside both", () => {
	expect(row).toMatch(/\.a-wrap\s*\{[^}]*container:\s*action-row\s*\/\s*inline-size/)
	const narrow = block(row, "@container action-row (max-width: 18rem)")
	expect(narrow).toMatch(/\.a-hit[^{]*\{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto/)
	expect(narrow).toMatch(/\.a-hit \.amount\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*2;[^}]*text-align:\s*start/)
	expect(narrow).toMatch(/\.a-hit \.a-chev\s*\{[^}]*grid-column:\s*3;[^}]*grid-row:\s*1 \/ span 2/)
})
