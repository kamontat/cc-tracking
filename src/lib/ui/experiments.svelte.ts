/*
 * Experiments (DD-231): features still being tried out, each behind its own switch, all on by
 * default. Unlike Developer mode (DD-229) the switches are remembered in this browser, as the theme
 * is, since an experiment unlocks no data: never in the stored settings or a backup. The store
 * holds the names switched off (`cc:experiments-off`, space-separated), so a new experiment starts
 * on. `BaseLayout`'s boot script
 * stamps them on `<html data-experiments>` before paint, and app.css hides each
 * `[data-experiment="<name>"]` (its tab, its page) while that one is off and each
 * `[data-experiment-off="<name>"]` (the note that says how to turn it on) while it is on, so static
 * markup needs no JavaScript to follow them.
 */

/**
 * Every experiment, in Settings' order: Transactions' _Trends_, the card panel's _Usage history_,
 * and the limit panel's (`limit-usage`).
 */
export const EXPERIMENTS = ["trends", "usage", "limit-usage"] as const

export type Experiment = (typeof EXPERIMENTS)[number]

const STORAGE_KEY = "cc:experiments-off"

/** The experiments on in this browser (every one not stored off), in `EXPERIMENTS`' order; a blocked store reads as all on. */
export function readExperiments(): Experiment[] {
	try {
		const off = (globalThis.localStorage?.getItem(STORAGE_KEY) ?? "").split(/\s+/)
		return EXPERIMENTS.filter((name) => !off.includes(name))
	} catch {
		return [...EXPERIMENTS]
	}
}

let on = $state<Experiment[]>(readExperiments())

/** Which experiments show, as last read or set. */
export const experiments = {
	on(name: Experiment): boolean {
		return on.includes(name)
	},
}

const stamp = () => {
	if (typeof document === "undefined") return
	if (on.length > 0) document.documentElement.setAttribute("data-experiments", on.join(" "))
	else document.documentElement.removeAttribute("data-experiments")
}

/** Reads the stored switches again and stamps the root, as the boot script does on a fresh page. */
export function applyExperiments(): void {
	on = readExperiments()
	stamp()
}

/** Turns one experiment on or off in this browser, leaving the others as they are. */
export function setExperiment(name: Experiment, next: boolean): void {
	on = EXPERIMENTS.filter((n) => (n === name ? next : on.includes(n)))
	const off = EXPERIMENTS.filter((n) => !on.includes(n))
	try {
		if (off.length > 0) globalThis.localStorage?.setItem(STORAGE_KEY, off.join(" "))
		else globalThis.localStorage?.removeItem(STORAGE_KEY)
	} catch (failure) {
		console.error(failure)
	}
	stamp()
}
