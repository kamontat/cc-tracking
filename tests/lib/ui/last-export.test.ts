import { beforeEach, expect, test } from "vitest"

import { markExported, readLastExport } from "#lib/ui/last-export"

/** The day this browser last saved a full copy (DD-258), kept in `cc:last-export`. */
beforeEach(() => {
	globalThis.localStorage.clear()
})

test("nothing stored reads as never exported", () => {
	expect(readLastExport()).toBeNull()
})

test("a full copy stamps its day, and the stamp reads back", () => {
	markExported("2026-12-01")
	expect(globalThis.localStorage.getItem("cc:last-export")).toBe("2026-12-01")
	expect(readLastExport()).toBe("2026-12-01")
})

test("a stored value that is not a date reads as never exported", () => {
	globalThis.localStorage.setItem("cc:last-export", "yesterday")
	expect(readLastExport()).toBeNull()
})

test("a blocked store reads as never exported and a stamp does not throw", () => {
	const blocked = {
		getItem: () => {
			throw new Error("blocked")
		},
		setItem: () => {
			throw new Error("blocked")
		},
	} as unknown as Storage
	expect(readLastExport(blocked)).toBeNull()
	expect(() => markExported("2026-12-01", blocked)).not.toThrow()
})
