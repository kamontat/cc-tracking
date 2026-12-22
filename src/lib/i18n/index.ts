import type { Catalog, Locale, MessageKey, Params } from "#lib/i18n/catalog"

import { en } from "#lib/i18n/en"
import { th } from "#lib/i18n/th"

export type { Catalog, Locale, MessageKey, Params }

const STORAGE_KEY = "cc:lang"

const CATALOGS: Record<Locale, Catalog> = { en, th }

const listeners = new Set<() => void>()

let current: Locale | null = null

/**
 * A saved pick wins; otherwise Thai, whatever the browser prefers (DD-26): the cards are Thai
 * company cards in baht on Asia/Bangkok dates, so Thai is the daily language.
 */
export function detectLocale(saved: string | null): Locale {
	return saved === "en" || saved === "th" ? saved : "th"
}

function readSaved(): string | null {
	try {
		return globalThis.localStorage?.getItem(STORAGE_KEY) ?? null
	} catch {
		// A blocked or full store must not decide the language for the user.
		return null
	}
}

export function getLocale(): Locale {
	// The build has no reader to ask, so it writes English, as the static copy does (PRD
	// DD-171); an island's built frame then agrees with the copy around it until it runs.
	if (typeof document === "undefined") return current ?? "en"
	if (current === null) {
		current = detectLocale(readSaved())
	}
	return current
}

export function setLocale(locale: Locale): void {
	current = locale
	try {
		globalThis.localStorage?.setItem(STORAGE_KEY, locale)
	} catch (failure) {
		console.error(failure)
	}
	if (typeof document !== "undefined") {
		document.documentElement.lang = locale
	}
	for (const listener of [...listeners]) listener()
}

/**
 * Returns the function that removes this listener again. With a `signal` the listener also goes
 * when the signal aborts.
 */
export function subscribe(listener: () => void, options: { signal?: AbortSignal } = {}): () => void {
	const remove = () => {
		listeners.delete(listener)
	}
	if (options.signal?.aborted) return remove
	listeners.add(listener)
	options.signal?.addEventListener("abort", remove, { once: true })
	return remove
}

export function t(key: MessageKey, params?: Params): string {
	const template = CATALOGS[getLocale()][key]
	if (!params) return template
	// An unsupplied placeholder is left as written: a visible {name} is a bug worth seeing,
	// where "undefined" reads like a broken sentence nobody can trace.
	return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole))
}

/**
 * Tests only: forget the resolved locale so the next read re-detects it, or, with `to`, resolve
 * it to `to` as if the reader had picked it, without writing the pick to the store.
 */
export function resetLocale(to: Locale | null = null): void {
	current = to
}
