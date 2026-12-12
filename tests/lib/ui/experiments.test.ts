import { beforeEach, expect, test } from "vitest"

import { applyExperiments, experiments, readExperiments, setExperiments } from "#lib/ui/experiments.svelte"

beforeEach(() => {
	document.documentElement.removeAttribute("data-experiments")
})

test("is off until turned on", () => {
	expect(readExperiments()).toBe(false)
	expect(experiments.on).toBe(false)
	applyExperiments()
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(false)
})

test("turning it on stamps the root and is remembered", () => {
	setExperiments(true)
	expect(experiments.on).toBe(true)
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(true)
	expect(localStorage.getItem("cc:experiments")).toBe("on")
	expect(readExperiments()).toBe(true)
})

test("turning it off clears the stamp and the stored value", () => {
	setExperiments(true)
	setExperiments(false)
	expect(experiments.on).toBe(false)
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(false)
	expect(localStorage.getItem("cc:experiments")).toBeNull()
})

test("an unknown stored value reads as off", () => {
	localStorage.setItem("cc:experiments", "yes")
	expect(readExperiments()).toBe(false)
})

test("a fresh page reads the stored value", () => {
	localStorage.setItem("cc:experiments", "on")
	applyExperiments()
	expect(experiments.on).toBe(true)
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(true)
})
