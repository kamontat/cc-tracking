import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * Every page shows one person's own data from their browser, so none belongs in a search
 * index -- the production site and every `pr-*` preview alike. Two layers, so either alone
 * still works: a `noindex` meta on each page, and an `X-Robots-Tag` header on every response
 * (which also covers the bundles, the favicon and anything a future page forgets).
 *
 * There is deliberately no `robots.txt` with `Disallow: /`: a crawler barred from a page never
 * reads its `noindex`, and can still index the bare address from a link elsewhere.
 *
 * The meta is in `BaseLayout`; tests/pages/pages.test.ts checks every rendered page carries it.
 */

test("every response carries the noindex header", async () => {
	const headers = await readFile("public/_headers", "utf8")
	expect(headers).toContain("/*\n  X-Robots-Tag: noindex, nofollow")
})

test("no robots.txt blocks crawlers from reading the noindex", async () => {
	expect(existsSync("public/robots.txt")).toBe(false)
})
