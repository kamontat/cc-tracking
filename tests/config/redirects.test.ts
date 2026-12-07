import { existsSync } from "node:fs"
import { expect, test } from "vitest"

/**
 * No old address redirects (PRD DD-200): those addresses simply 404, so `public/_redirects` has
 * nothing to hold.
 */
test("public/ has no _redirects", () => {
	expect(existsSync("public/_redirects")).toBe(false)
})
