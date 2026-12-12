import { beforeEach, expect, test } from "vitest"

import { applyExperiments, EXPERIMENTS, experiments, readExperiments, setExperiment } from "#lib/ui/experiments.svelte"

beforeEach(() => {
	document.documentElement.removeAttribute("data-experiments")
})

test("there is one switch per experiment: Trends", () => {
	expect(EXPERIMENTS).toEqual(["trends"])
})

test("every experiment is off until turned on", () => {
	expect(readExperiments()).toEqual([])
	for (const name of EXPERIMENTS) expect(experiments.on(name)).toBe(false)
	applyExperiments()
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(false)
})

test("turning one on stamps the root with it alone and is remembered", () => {
	setExperiment("trends", true)
	expect(experiments.on("trends")).toBe(true)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends")
	expect(localStorage.getItem("cc:experiments")).toBe("trends")
	expect(readExperiments()).toEqual(["trends"])
})

test("turning it off again clears the stamp and the stored word", () => {
	setExperiment("trends", true)
	setExperiment("trends", false)
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(false)
	expect(localStorage.getItem("cc:experiments")).toBeNull()
})

test("unknown stored words are dropped, the retired ready among them", () => {
	localStorage.setItem("cc:experiments", "on ready trends rockets")
	expect(readExperiments()).toEqual(["trends"])
})

test("a fresh page reads the stored switches", () => {
	localStorage.setItem("cc:experiments", "trends")
	applyExperiments()
	expect(experiments.on("trends")).toBe(true)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends")
})
