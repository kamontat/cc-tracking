import { expect, test } from "vitest"

import { isWide, onWideChange, WIDE_QUERY } from "#lib/ui/wide"
import { desktop, phone } from "../../viewport"

/** The breakpoint the panel molecules pick their frame by (DD-247), read live. */
test("wide past 900px, not under it, read afresh each time", () => {
	expect(WIDE_QUERY).toBe("(min-width: 900px)")
	expect(isWide()).toBe(true)
	phone()
	expect(isWide()).toBe(false)
	desktop()
	expect(isWide()).toBe(true)
})

test("a change is reported as the screen resizes, until removed", () => {
	let seen = 0
	const stop = onWideChange(() => seen++)
	phone()
	const after = seen
	expect(after).toBeGreaterThan(0)
	stop()
	desktop()
	expect(seen).toBe(after)
})
