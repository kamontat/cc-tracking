import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import FieldProblem from "#components/atoms/FieldProblem.svelte"

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const show = (props: { id: string; level: "error" | "warning"; text: string; inLabel?: boolean }) => {
	mounted = mount(FieldProblem, { target: document.body, props })
	flushSync()
	return document.body.querySelector("p") as HTMLParagraphElement
}

test("draws the message under its id, marked by level", () => {
	const p = show({ id: "f-name", level: "error", text: "Give the card a name." })
	expect(p.id).toBe("f-name")
	expect(p.textContent).toBe("Give the card a name.")
	expect(p.getAttribute("data-level")).toBe("error")
})

test("inside a label it stays out of the field's name; outside one it is read in place", () => {
	expect(show({ id: "a", level: "warning", text: "Heads up." }).getAttribute("aria-hidden")).toBe("true")
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	expect(show({ id: "b", level: "warning", text: "Heads up.", inLabel: false }).hasAttribute("aria-hidden")).toBe(false)
})
