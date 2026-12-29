import { beforeEach, expect, test } from "vitest"

import { applyExperiments, EXPERIMENTS, experiments, readExperiments, setExperiment } from "#lib/ui/experiments.svelte"

beforeEach(() => {
	document.documentElement.removeAttribute("data-experiments")
})

test("there is one switch per experiment: Trends, Usage history and Limit usage history", () => {
	expect(EXPERIMENTS).toEqual(["trends", "usage", "limit-usage"])
})

test("every experiment is on until turned off", () => {
	expect(readExperiments()).toEqual(["trends", "usage", "limit-usage"])
	for (const name of EXPERIMENTS) expect(experiments.on(name)).toBe(true)
	applyExperiments()
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends usage limit-usage")
})

test("turning one off stamps the root without it and is remembered", () => {
	setExperiment("trends", false)
	expect(experiments.on("trends")).toBe(false)
	expect(experiments.on("usage")).toBe(true)
	expect(experiments.on("limit-usage")).toBe(true)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("usage limit-usage")
	expect(localStorage.getItem("cc:experiments-off")).toBe("trends")
	expect(readExperiments()).toEqual(["usage", "limit-usage"])
})

test("turning every one off clears the stamp", () => {
	setExperiment("trends", false)
	setExperiment("usage", false)
	setExperiment("limit-usage", false)
	expect(document.documentElement.hasAttribute("data-experiments")).toBe(false)
	expect(localStorage.getItem("cc:experiments-off")).toBe("trends usage limit-usage")
})

test("turning it on again drops the stored word", () => {
	setExperiment("trends", false)
	setExperiment("trends", true)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends usage limit-usage")
	expect(localStorage.getItem("cc:experiments-off")).toBeNull()
})

test("unknown stored words are ignored, and the old on-list key is not read", () => {
	localStorage.setItem("cc:experiments-off", "on ready usage rockets")
	localStorage.setItem("cc:experiments", "usage")
	expect(readExperiments()).toEqual(["trends", "limit-usage"])
})

test("a fresh page reads the stored switches", () => {
	localStorage.setItem("cc:experiments-off", "usage")
	applyExperiments()
	expect(experiments.on("usage")).toBe(false)
	expect(document.documentElement.getAttribute("data-experiments")).toBe("trends limit-usage")
})
