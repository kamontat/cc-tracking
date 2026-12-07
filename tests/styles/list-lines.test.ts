import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * A purchase list's rows (`ListAmounts`): the hover ground across the panel's padding (DD-109),
 * the focus ring and a warning's amber bar (UI-07) are one `box-shadow`, built from a custom
 * property each, so no state's shadow wipes another's.
 */
const css = (await readFile("src/components/organisms/ListAmounts.svelte", "utf8")).split("<style>")[1] ?? ""

/** The declarations of the rule whose selector is exactly `selector`. */
const rule = (selector: string): Map<string, string> => {
	for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const head = (match[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").trim()
		if (head !== selector) continue
		const out = new Map<string, string>()
		for (const line of (match[2] ?? "").split(";")) {
			const at = line.indexOf(":")
			if (at > 0)
				out.set(
					line.slice(0, at).trim(),
					line
						.slice(at + 1)
						.replace(/\s+/g, " ")
						.trim(),
				)
		}
		return out
	}
	throw new Error(`no rule for ${selector}`)
}

test("the row draws one shadow from the bar, the ring and the ground", () => {
	expect(rule(".lines > button.line").get("box-shadow")).toBe("var(--line-bar), var(--line-ring), var(--line-ground)")
})

test.each([
	[".lines > button.line:hover", "--line-ground"],
	[".lines > button.line:focus-visible", "--line-ring"],
	[".lines > button.line[data-warn]", "--line-bar"],
])("%s sets only its own part (%s), never the whole shadow", (selector, part) => {
	const declarations = rule(selector)
	expect(declarations.has(part)).toBe(true)
	expect(declarations.has("box-shadow")).toBe(false)
})
