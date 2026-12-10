import { expect, test } from "vitest"

import { DEFAULT_SETTINGS, toSettings } from "#lib/domain/settings"

test("reads stored settings back", () => {
	expect(toSettings({ purchaseLocations: ["bangkok", "phichit"] })).toEqual({
		purchaseLocations: ["bangkok", "phichit"],
	})
})

test("falls back to the default for anything that is not stored settings", () => {
	expect(toSettings(null)).toEqual(DEFAULT_SETTINGS)
	expect(toSettings(undefined)).toEqual(DEFAULT_SETTINGS)
	expect(toSettings("krabi")).toEqual(DEFAULT_SETTINGS)
	expect(toSettings({})).toEqual(DEFAULT_SETTINGS)
	expect(toSettings({ purchaseLocations: "krabi" })).toEqual(DEFAULT_SETTINGS)
})

test("drops a stored location the closed set no longer recognises", () => {
	expect(toSettings({ purchaseLocations: ["krabi", "chiang-mai"] })).toEqual({
		purchaseLocations: ["krabi"],
	})
})

test("an empty stored list is an answer, not an absence", () => {
	expect(toSettings({ purchaseLocations: [] })).toEqual({
		purchaseLocations: [],
	})
})

test("developer mode is read when stored as true, and absent otherwise", () => {
	expect(toSettings({ purchaseLocations: ["krabi"], developerMode: true })).toEqual({
		purchaseLocations: ["krabi"],
		developerMode: true,
	})
	expect(toSettings({ purchaseLocations: ["krabi"], developerMode: "yes" })).toEqual({ purchaseLocations: ["krabi"] })
	expect(toSettings({ purchaseLocations: ["krabi"], developerMode: false })).toEqual({ purchaseLocations: ["krabi"] })
	expect(toSettings({ developerMode: true })).toEqual({ ...DEFAULT_SETTINGS, developerMode: true })
})
