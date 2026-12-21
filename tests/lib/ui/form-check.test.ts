import { flushSync } from "svelte"
import { afterEach, expect, test, vi } from "vitest"

import { FormCheck, problemError, problemWarning } from "#lib/ui/form-check.svelte"

afterEach(() => {
	vi.restoreAllMocks()
	document.body.innerHTML = ""
})

type Field = "name" | "amount" | "date"

const make = () => {
	document.body.innerHTML = "<form></form>"
	const form = document.querySelector("form") as HTMLFormElement
	return new FormCheck<Field>("t", () => form)
}

const NAME = problemError("form.error.name")
const AMOUNT = problemError("quickAdd.error.badAmount")
const FUTURE = problemWarning("quickAdd.futureDateWarning")

test("starts ready: nothing shown, the action enabled", () => {
	const check = make()
	expect(check.mode).toBe("ready")
	expect(check.problems).toEqual({})
})

test("a submit with nothing wrong goes ahead", () => {
	const check = make()
	expect(check.submit({})).toBe(true)
})

test("a submit with an error shows every problem, blocks, and holds until each error clears", () => {
	const check = make()
	expect(check.submit({ name: NAME, amount: AMOUNT, date: FUTURE })).toBe(false)
	expect(check.problems).toEqual({ name: NAME, amount: AMOUNT, date: FUTURE })
	expect(check.mode).toBe("blocked")
	check.set("name", null)
	expect(check.mode).toBe("blocked")
	check.set("amount", null)
	// Only the warning is left: the action asks to confirm it.
	expect(check.mode).toBe("confirm")
})

test("a submit with only warnings shows them and asks; the next submit goes ahead", () => {
	const check = make()
	expect(check.submit({ date: FUTURE })).toBe(false)
	expect(check.mode).toBe("confirm")
	expect(check.submit({ date: FUTURE })).toBe(true)
})

test("a warning shown live while typing is already seen: the first submit goes ahead", () => {
	const check = make()
	check.set("date", FUTURE)
	expect(check.mode).toBe("confirm")
	expect(check.submit({ date: FUTURE })).toBe(true)
})

test("a warning only the submit finds is shown first, even while another is being confirmed", () => {
	const check = make()
	check.set("date", FUTURE)
	const over = problemWarning("quickAdd.closeDateWarning")
	expect(check.submit({ date: FUTURE, amount: over })).toBe(false)
	expect(check.problems.amount).toEqual(over)
	expect(check.submit({ date: FUTURE, amount: over })).toBe(true)
})

test("live checks show and clear a field's problem at once", () => {
	const check = make()
	check.set("amount", AMOUNT)
	expect(check.mode).toBe("blocked")
	check.set("amount", null)
	expect(check.mode).toBe("ready")
	expect(check.problems).toEqual({})
})

test("a field's attributes name its message and mark an error invalid, a warning not", () => {
	const check = make()
	expect(check.attrs("name")).toEqual({})
	check.set("name", NAME)
	check.set("date", FUTURE)
	expect(check.attrs("name")).toEqual({
		"aria-invalid": "true",
		"aria-describedby": check.id("name"),
		"data-problem": "error",
	})
	expect(check.attrs("date")).toEqual({ "aria-describedby": check.id("date"), "data-problem": "warning" })
	expect(check.id("name")).not.toBe(check.id("date"))
})

test("a control that takes no aria-invalid (a button, a group) gets the rest without it", () => {
	const check = make()
	check.set("name", NAME)
	expect(check.attrs("name", { invalid: false })).toEqual({
		"aria-describedby": check.id("name"),
		"data-problem": "error",
	})
})

test("reset clears everything", () => {
	const check = make()
	check.submit({ name: NAME })
	check.reset()
	expect(check.problems).toEqual({})
	expect(check.mode).toBe("ready")
})

test("a refused submit scrolls to the topmost problem once drawn", async () => {
	const scrolled: Element[] = []
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
		scrolled.push(this)
	})
	const check = make()
	const form = document.querySelector("form") as HTMLFormElement
	form.innerHTML = '<input name="a" data-problem="warning"><input name="b" data-problem="error">'
	check.submit({ name: NAME })
	flushSync()
	await new Promise((resolve) => setTimeout(resolve, 0))
	// An error wins over a warning above it: the error is what holds the action.
	expect(scrolled).toEqual([form.querySelector('[name="b"]')])
})
