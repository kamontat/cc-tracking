import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * A shop picker (DD-238) drops the browser's own arrow and paints the token chevron, like the card
 * form's selects, so the arrow sits a token's gutter from the edge instead of where each browser
 * puts it.
 */
const styleOf = async (file: string): Promise<string> =>
	((await readFile(file, "utf8")).split("<style>")[1] ?? "").replace(/\s+/g, " ")

/** The declarations of the rule whose selector is exactly `selector`, as one string. */
const rule = (css: string, selector: string): string => {
	for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const head = (match[1] ?? "").replace(/\/\*.*?\*\//g, "").trim()
		if (head === selector) return match[2] ?? ""
	}
	throw new Error(`no rule for ${selector}`)
}

test.each([
	["src/components/organisms/ListAmounts.svelte", ".order-fields .shop-in"],
	["src/components/organisms/PurchaseForm.svelte", ".fields > label > select"],
])("%s paints the token chevron on %s", async (file, selector) => {
	const body = rule(await styleOf(file), selector)
	expect(body).toContain("appearance: none")
	expect(body).toContain("-webkit-appearance: none")
	expect(body).toContain("background-image: var(--cc-select-chevron)")
	expect(body).toContain("background-repeat: no-repeat")
	expect(body).toContain("background-size: var(--cc-select-chevron-size)")
	expect(body).toMatch(/background-position: right var\(--cc-space-\d\) center/)
	expect(body).toMatch(/padding-right: calc\(var\(--cc-space-\d\) \* 2 \+ var\(--cc-select-chevron-size\)\)/)
})
