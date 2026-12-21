import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * The purchase list forms' layout in the list's panel (RD-26, DD-245): the builder's and the
 * reply's steps, their side block and their bars.
 */
/** The body of the first rule in `css` whose selector is exactly `selector`. */
const ruleBody = (css: string, selector: string) => {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
	return css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1]
}

test("the empty status stays in the page for screen readers", async () => {
	const css = await readFile("src/styles/app.css", "utf8")
	const empty = ruleBody(css, ".list-layout .status:empty")
	expect(empty).toBeDefined()
	expect(empty).not.toContain("display: none")
	expect(empty).toContain("clip-path")
})

test("the list page is narrow until a desktop gives it the page width", async () => {
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	expect(tokens).toMatch(/--cc-page-narrow:\s*[\d.]+rem;/)
	expect(tokens).toMatch(/--cc-page-width:\s*[\d.]+rem;/)
	const css = await readFile("src/styles/app.css", "utf8")
	expect(ruleBody(css, ".page")).toContain("max-width: var(--cc-page-width)")
	expect(ruleBody(css, ".page--narrow")).toContain("max-width: var(--cc-page-narrow)")
	expect(css).toMatch(/@media \(min-width: 900px\)\s*\{\s*\.page--narrow\s*\{\s*max-width: var\(--cc-page-width\);/)
})

test("in the panel's column the side block flows into the one column; at full width it parks beside the lines", async () => {
	const css = await readFile("src/styles/app.css", "utf8")
	expect(ruleBody(css, ".list-layout__side")).toContain("display: contents")
	expect(css).toMatch(
		/@media \(min-width: 900px\)\s*\{\s*\.detail-panel\[data-expanded\] \.list-layout\s*\{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\) var\(--cc-side-panel\);/,
	)
})

// On a phone the two steps take the tighter `--cc-space-4` gap; app.css's wider phone gap is the
// review's and the saved list's.
test("the amounts and reply steps keep their tighter phone gap", async () => {
	for (const island of ["ListAmounts", "ListReply"]) {
		const source = await readFile(`src/components/organisms/${island}.svelte`, "utf8")
		expect(source, island).toMatch(
			/@media \(max-width: 899px\)\s*\{\s*\.list-layout\s*\{\s*gap: var\(--cc-space-4\);\s*\}/,
		)
	}
})

// A Thai warning has long runs with no space; the one track it sits in must still shrink to its
// box, or the box grows past a phone's edge: the add-a-card sheet's card (DD-195), which holds the
// amounts step's warnings, and the reply's card sheet, which holds its orders.
test("the track a warning sits in shrinks to its box", async () => {
	for (const [island, selector] of [
		["ListAmounts", "card-step"],
		["ListReply", "card-step"],
	]) {
		const source = await readFile(`src/components/organisms/${island}.svelte`, "utf8")
		expect(source, island).toMatch(
			new RegExp(`\\t\\.${selector}\\s*\\{[^}]*grid-template-columns: minmax\\(0, 1fr\\);`),
		)
	}
})

test("the list bottom bars reserve no room for the Payment button", async () => {
	for (const island of ["ListAmounts", "ListReply"]) {
		const source = await readFile(`src/components/organisms/${island}.svelte`, "utf8")
		// The bar shares the Payment button's height token, but never sits above the button.
		expect(source, island).not.toMatch(/bottom:[^;]*--cc-bar-height/)
	}
})

test("the selection bars keep one height token", async () => {
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	expect(tokens).toMatch(/--cc-bar-height:/)
	const css = await readFile("src/styles/app.css", "utf8")
	expect(ruleBody(css, ".action-bar")).toContain("min-block-size: var(--cc-bar-height)")
})

test("the builder's and the reply's bars share one look, in app.css", async () => {
	const css = await readFile("src/styles/app.css", "utf8")
	// The summary on its own line, then the total at the start and the button at the end, the bar
	// stuck to the foot of the panel's body.
	const bar = ruleBody(css, ".list-layout .action-bar") ?? ""
	expect(bar).toMatch(/display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) auto/)
	expect(bar).toContain("bottom: calc(var(--cc-space-3) + env(safe-area-inset-bottom, 0px))")
	expect(ruleBody(css, ".list-layout .action-bar .summary")).toContain("grid-column: 1 / -1")
	expect(ruleBody(css, ".action-bar .summary")).toContain("color: var(--cc-text-muted)")
	expect(ruleBody(css, ".action-bar .summary.warned")).toContain("color: var(--cc-warning)")
	expect(ruleBody(css, ".action-bar .total")).toContain("font-size: var(--cc-text-lg)")
	expect(ruleBody(css, ".page .action-bar button")).toContain("white-space: nowrap")
	expect(ruleBody(css, ".page .action-bar button:disabled")).toContain("opacity: 0.55")
	// In the side panel the button fills the column and centres its icon and words.
	expect(css).toMatch(/\.list-layout__side \.action-bar button\s*\{[^}]*justify-content: center/)
	for (const island of ["ListAmounts", "ListReply"]) {
		const source = await readFile(`src/components/organisms/${island}.svelte`, "utf8")
		const style = source.slice(source.indexOf("<style>"))
		expect(style, island).not.toMatch(/\.action-bar|\.summary|\.total\b/)
	}
})

test("the builder's bar holds its two saves: one row, Mark as sent first at full width", async () => {
	const css = await readFile("src/styles/app.css", "utf8")
	expect(ruleBody(css, '.list-layout .action-bar[data-bar="saves"]')).toContain("flex-wrap: nowrap")
	expect(ruleBody(css, '.page .list-layout .action-bar[data-bar="saves"] [data-action="mark-sent"]')).toContain(
		"flex: 1 1 auto",
	)
	expect(css).toMatch(
		/@media \(min-width: 900px\) \{\s*\.detail-panel\[data-expanded\] \.list-layout__side \.action-bar\[data-bar="saves"\] \{[^}]*flex-direction: column-reverse/,
	)
})
