import { afterEach, beforeEach } from "vitest"

import { resetLocale } from "#lib/i18n/index"
import { MIGRATION_KEY } from "#lib/storage/migrate-locations"
import { SEED_KEY } from "#lib/storage/seed-locations"
import { setDeveloperMode } from "#lib/ui/developer-mode.svelte"
import { applyExperiments } from "#lib/ui/experiments.svelte"
import { desktop } from "./viewport"

/**
 * Runs before every test in the suite, in every file: the locale singleton and
 * localStorage are both module-level state that would otherwise leak between tests.
 * The app opens in Thai with nothing saved (DD-26); the suite reads in English, as if the
 * reader had picked it, without writing that pick to the store. A test of the default calls
 * `resetLocale()` to re-detect.
 */
beforeEach(() => {
	resetLocale("en")
	// Developer mode lives in module memory for the visit, so it would leak between tests too.
	setDeveloperMode(false)
	try {
		localStorage.clear()
	} catch {
		// A blocked or unavailable store is exercised deliberately by some tests.
	}
	// Experiments is read from the store into module memory; read it again from the empty store.
	applyExperiments()
	// A test that drew a phone's panels (`phone()`) leaves the next one the wide screen.
	desktop()
})

/**
 * And after every test, the startup markers go: a page that seeds or migrates against the
 * shared store (`openRepository`, a reset) must not leave the next test a browser
 * that reads as already seeded or migrated.
 */
afterEach(() => {
	try {
		for (const key of [SEED_KEY, MIGRATION_KEY]) localStorage.removeItem(key)
	} catch {
		// As above: some tests take the store away on purpose.
	}
})
