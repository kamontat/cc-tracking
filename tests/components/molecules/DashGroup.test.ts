import { createRawSnippet, flushSync } from "svelte"
import { afterEach, expect, test } from "vitest"

import DashGroup from "#components/molecules/DashGroup.svelte"
import { clear, show, text } from "../dash-mount"

/** A group of the dashboard's panels under a heading that folds it away (DD-232). */
afterEach(clear)

const children = createRawSnippet(() => ({ render: () => "<p class='inside'>panels</p>" }))

test("an open group shows its panels; its heading folds them away and back", () => {
	const root = show(DashGroup, { id: "g-flow", title: "Cash flow", count: 2, children })
	const head = root.querySelector<HTMLButtonElement>("button.dash-group__head")
	expect(text(head)).toBe("Cash flow")
	expect(head?.getAttribute("aria-expanded")).toBe("true")
	expect(head?.getAttribute("aria-controls")).toBe("g-flow")
	expect(root.querySelector("#g-flow .inside")).not.toBeNull()
	head?.click()
	flushSync()
	expect(head?.getAttribute("aria-expanded")).toBe("false")
	expect(root.querySelector(".inside")).toBeNull()
	expect(text(root.querySelector(".dash-group__count"))).toBe("2 panels")
})

test("starts folded when asked", () => {
	const root = show(DashGroup, { id: "g-p", title: "Patterns", count: 2, open: false, children })
	expect(root.querySelector("button")?.getAttribute("aria-expanded")).toBe("false")
	expect(root.querySelector(".inside")).toBeNull()
})
