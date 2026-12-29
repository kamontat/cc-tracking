import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * A data panel's foot (DD-253) is sticky at the panel's foot, so a banner taller than the panel
 * would push its buttons out of reach. The Delete panel's list of balance changes, which grows a
 * line per card, is held to a height and scrolls in place.
 */
const source = await readFile("src/components/organisms/DeletePanel.svelte", "utf8")
const style = [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? "").join("\n")
const tokens = await readFile("src/styles/tokens.css", "utf8")

const rule = (selector: string) => {
	const match = style.match(new RegExp(`(?:^|\\n)\\s*${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`))
	return match?.[1] ?? ""
}

test("the list of balance changes scrolls within a capped height", () => {
	const shifts = rule(".shifts")
	expect(shifts).toMatch(/max-block-size:\s*var\(--cc-data-shifts-max\)/)
	expect(shifts).toMatch(/overflow-y:\s*auto/)
	expect(tokens).toMatch(/--cc-data-shifts-max:/)
})
