import { afterEach, expect, test, vi } from "vitest"

import { showFirstError } from "#lib/ui/field-errors"

afterEach(() => {
	vi.restoreAllMocks()
	document.body.innerHTML = ""
})

const form = (html: string) => {
	document.body.innerHTML = `<form>${html}</form>`
	return document.querySelector("form") as HTMLFormElement
}

const scrolls = () => {
	const scrolled: { el: Element; options: ScrollIntoViewOptions | boolean | undefined }[] = []
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (
		this: HTMLElement,
		options?: ScrollIntoViewOptions | boolean,
	) {
		scrolled.push({ el: this, options })
	})
	return scrolled
}

test("scrolls the first wrong field to the middle and focuses it", () => {
	const scrolled = scrolls()
	const root = form('<input name="a"><input name="b" data-problem="error"><input name="c" data-problem="error">')
	showFirstError(root)
	const b = root.querySelector('[name="b"]')
	expect(scrolled.map((s) => s.el)).toEqual([b])
	expect(scrolled[0]?.options).toMatchObject({ block: "center" })
	expect(document.activeElement).toBe(b)
})

test("a wrong group that is not itself focusable focuses its tab stop", () => {
	scrolls()
	const root = form(
		'<div role="radiogroup" data-problem="error"><button tabindex="-1">A</button><button tabindex="0">B</button></div>',
	)
	showFirstError(root)
	expect(document.activeElement?.textContent).toBe("B")
})

test("does nothing when no field is wrong", () => {
	const scrolled = scrolls()
	showFirstError(form("<input>"))
	expect(scrolled).toEqual([])
})

test("an error wins over a warning above it; with only warnings, the topmost warning", () => {
	const scrolled = scrolls()
	const root = form('<input name="w" data-problem="warning"><input name="e" data-problem="error">')
	showFirstError(root)
	expect(scrolled[0]?.el).toBe(root.querySelector('[name="e"]'))
	root.querySelector('[name="e"]')?.removeAttribute("data-problem")
	showFirstError(root)
	expect(scrolled[1]?.el).toBe(root.querySelector('[name="w"]'))
})
