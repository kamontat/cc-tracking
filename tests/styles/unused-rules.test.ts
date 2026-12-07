import { glob, readFile } from "node:fs/promises"
import { expect, test } from "vitest"

const app = (await readFile("src/styles/app.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "")
let markup = ""
for await (const path of glob("src/**/*.{astro,svelte,ts}")) markup += await readFile(path, "utf8")

const selectors = [...app.matchAll(/([^{}]+)\{/g)].map((m) => (m[1] as string).trim()).filter((s) => !s.startsWith("@"))

test("every class app.css styles is rendered somewhere", () => {
	const classes = new Set(selectors.flatMap((s) => [...s.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1] as string)))
	const unused = [...classes].filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(markup))
	expect(unused).toEqual([])
})

test("every slot app.css styles is filled somewhere", () => {
	const slots = new Set(selectors.flatMap((s) => [...s.matchAll(/\[slot="([^"]+)"\]/g)].map((m) => m[1] as string)))
	const unused = [...slots].filter((name) => !markup.includes(`slot="${name}"`))
	expect(unused).toEqual([])
})

test("no rule styles a saved-list note inside the list layout", () => {
	expect(app).not.toContain('.list-layout .note[data-tone="ok"]')
})
