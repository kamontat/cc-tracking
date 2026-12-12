/*
 * Experiments (DD-231): features still being tried out, off by default. Unlike Developer mode
 * (DD-229) the switch is remembered in this browser, as the theme is, since an experiment unlocks
 * no data: it is never in the stored settings or a backup. `BaseLayout`'s boot script stamps
 * `<html data-experiments>` before paint, and app.css hides every `[data-experiment]` (a tab, an
 * experiment's page) while it is off and every `[data-experiment-off]` (the note that says how to
 * turn it on) while it is on, so static markup needs no JavaScript to follow it.
 */

const STORAGE_KEY = "cc:experiments"

/** Whether Experiments is stored on in this browser; a blocked store reads as off. */
export function readExperiments(): boolean {
	try {
		return globalThis.localStorage?.getItem(STORAGE_KEY) === "on"
	} catch {
		return false
	}
}

let on = $state(readExperiments())

/** Whether experiments show, as last read or set. */
export const experiments = {
	get on(): boolean {
		return on
	},
}

const stamp = () => {
	if (typeof document === "undefined") return
	if (on) document.documentElement.setAttribute("data-experiments", "")
	else document.documentElement.removeAttribute("data-experiments")
}

/** Reads the stored switch again and stamps the root, as the boot script does on a fresh page. */
export function applyExperiments(): void {
	on = readExperiments()
	stamp()
}

/** Turns Experiments on or off in this browser, until it is switched again. */
export function setExperiments(next: boolean): void {
	try {
		if (next) globalThis.localStorage?.setItem(STORAGE_KEY, "on")
		else globalThis.localStorage?.removeItem(STORAGE_KEY)
	} catch (failure) {
		console.error(failure)
	}
	on = next
	stamp()
}
