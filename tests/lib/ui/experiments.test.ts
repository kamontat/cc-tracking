import { beforeEach, expect, test } from "vitest"

import { applyExperiments, EXPERIMENTS, experiments, readExperiments, setExperiment } from "#lib/ui/experiments.svelte"

beforeEach(() => {
	document.documentElement.removeAttribute("data-experiments")
})

test("there is one switch per experiment: Ready to use and Trends", () => {
	expect(EXPERIMENTS).toEqual(["ready", "trends"])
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
	expect(experiments.on("ready")).toBe(false)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends")
	expect(localStorage.getItem("cc:experiments")).toBe("trends")
	expect(readExperiments()).toEqual(["trends"])
})

test("each switch moves on its own, kept in the list's order", () => {
	setExperiment("trends", true)
	setExperiment("ready", true)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("ready trends")
	expect(localStorage.getItem("cc:experiments")).toBe("ready trends")
	setExperiment("ready", false)
	expect(experiments.on("ready")).toBe(false)
	expect(experiments.on("trends")).toBe(true)
	setExperiment("trends", false)
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(false)
	expect(localStorage.getItem("cc:experiments")).toBeNull()
})

test("unknown stored words are dropped", () => {
	localStorage.setItem("cc:experiments", "on trends rockets")
	expect(readExperiments()).toEqual(["trends"])
})

test("a fresh page reads the stored switches", () => {
	localStorage.setItem("cc:experiments", "ready")
	applyExperiments()
	expect(experiments.on("ready")).toBe(true)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("ready")
})
