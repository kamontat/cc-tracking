import { expect, test } from "vitest"

import { developerMode, setDeveloperMode } from "#lib/ui/developer-mode.svelte"

test("is off until turned on, and only this page's memory holds it", () => {
	expect(developerMode.on).toBe(false)
	setDeveloperMode(true)
	expect(developerMode.on).toBe(true)
	// Nothing reaches the browser's storage, so a reload starts with it off.
	expect(localStorage.length).toBe(0)
	setDeveloperMode(false)
	expect(developerMode.on).toBe(false)
})
