import type { MessageKey } from "#lib/i18n/index"

import { beforeEach, expect, test } from "vitest"

import { en } from "#lib/i18n/en"
import { detectLocale, getLocale, resetLocale, setLocale, subscribe, t } from "#lib/i18n/index"
import { th } from "#lib/i18n/th"

beforeEach(() => {
	globalThis.localStorage.clear()
	resetLocale()
})

test("the Thai catalog covers exactly the English key set", () => {
	expect(Object.keys(th).sort()).toEqual(Object.keys(en).sort())
})

test("no catalog entry is left empty", () => {
	for (const [key, value] of Object.entries(th)) {
		expect(value.length, `th.${key} is empty`).toBeGreaterThan(0)
	}
	for (const [key, value] of Object.entries(en)) {
		expect(value.length, `en.${key} is empty`).toBeGreaterThan(0)
	}
})

test("every Thai entry substitutes the same placeholders as its English counterpart", () => {
	// The key-set test above guarantees the keys line up; it says nothing about a Thai
	// string quietly dropping a {name}, {id}, {date}, or {count} that the English one
	// still substitutes -- a regression that typechecks, passes every other test, and
	// deletes a card name or a date from the sentence for Thai readers only.
	const params = (s: string) =>
		[...s.matchAll(/\{(\w+)\}/g)]
			.map((m) => m[1])
			.sort()
			.join(",")
	for (const key of Object.keys(en) as MessageKey[]) {
		expect(params(th[key]), key).toBe(params(en[key]))
	}
})

test("a saved choice wins", () => {
	expect(detectLocale("en")).toBe("en")
	expect(detectLocale("th")).toBe("th")
})

test("with nothing saved the language is Thai, whatever the browser prefers (DD-26)", () => {
	expect(detectLocale(null)).toBe("th")
	expect(detectLocale("de")).toBe("th")
	expect(detectLocale("")).toBe("th")
})

test("an English browser with nothing saved still opens in Thai", () => {
	const originalLanguages = globalThis.navigator.languages
	try {
		Object.defineProperty(globalThis.navigator, "languages", { value: ["en-US", "en"], configurable: true })
		expect(getLocale()).toBe("th")
	} finally {
		Object.defineProperty(globalThis.navigator, "languages", { value: originalLanguages, configurable: true })
	}
})

test("setting a locale persists it and notifies subscribers", () => {
	let notified = 0
	const unsubscribe = subscribe(() => {
		notified += 1
	})

	setLocale("en")
	expect(getLocale()).toBe("en")
	expect(globalThis.localStorage.getItem("cc:lang")).toBe("en")
	expect(notified).toBe(1)

	unsubscribe()
	setLocale("th")
	expect(notified).toBe(1)
})

test("the resolved locale survives a storage that throws", () => {
	const original = globalThis.localStorage.getItem
	try {
		globalThis.localStorage.getItem = () => {
			throw new Error("blocked")
		}
		expect(getLocale()).toBe("th")
	} finally {
		globalThis.localStorage.getItem = original
	}
})

test("translates a key", () => {
	setLocale("en")
	expect(t("cards.title")).toBe("Cards")
	setLocale("th")
	expect(t("cards.title")).toBe("บัตร")
})

test("substitutes named parameters", () => {
	setLocale("en")
	expect(t("cards.archivedList", { count: 3 })).toBe("Archived (3)")
	expect(t("form.deleteAsk", { name: "KBank Visa" })).toBe("Delete KBank Visa?")
})

test("leaves an unsupplied placeholder alone rather than printing undefined", () => {
	setLocale("en")
	expect(t("form.deleteAsk")).toBe("Delete {name}?")
})

test("a listener given a signal is dropped once the signal aborts", () => {
	const controller = new AbortController()
	let calls = 0
	subscribe(() => calls++, { signal: controller.signal })
	setLocale("th")
	controller.abort()
	setLocale("en")
	expect(calls).toBe(1)
})

test("a listener given an already-aborted signal never runs", () => {
	const controller = new AbortController()
	controller.abort()
	let calls = 0
	subscribe(() => calls++, { signal: controller.signal })
	setLocale("th")
	expect(calls).toBe(0)
})

test("the words for a card without a limit group are gone from both catalogs (RD-27)", () => {
	const gone = [
		"card.hero.noGroup",
		"card.noGroupNote",
		"cards.page.noGroup",
		"cards.filter.ungrouped",
		"spendable.unassigned.one",
		"spendable.unassigned.many",
		"spendable.unassignedAction",
		"group.noHolder",
	]
	for (const key of gone) {
		expect(key in en).toBe(false)
		expect(key in th).toBe(false)
	}
})
