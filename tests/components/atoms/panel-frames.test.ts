import { createRawSnippet, flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import PopupPanel from "#components/atoms/PopupPanel.svelte"
import SheetPanel from "#components/atoms/SheetPanel.svelte"
import SideBarPanel from "#components/atoms/SideBarPanel.svelte"

/**
 * The panel frames (DD-247): the atoms the two panel molecules pick between. Each draws only its
 * frame, the head and body it is handed, and what its own frame needs (the column's divider, the
 * sheet's grab handle and backdrop); the controls in the head are the molecule's.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const raw = (html: string) => createRawSnippet(() => ({ render: () => html }))
const head = raw('<h2 id="t">Title</h2>')
const children = raw('<p class="content">body</p>')
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)

test("SideBarPanel: the column, its divider, the head and the scrolling body, named by its title", () => {
	mounted = mount(SideBarPanel, { target: document.body, props: { labelledby: "t", head, children } })
	flushSync()
	const aside = $("aside.detail-panel")
	expect(aside?.getAttribute("aria-labelledby")).toBe("t")
	expect(aside?.firstElementChild?.matches("hr.detail-panel__resize")).toBe(true)
	expect($(".detail-panel__head h2")?.textContent).toBe("Title")
	expect($(".detail-panel__body .content")).not.toBeNull()
	// A column, not a sheet: no backdrop, no grab handle.
	expect($(".detail-panel__backdrop")).toBeNull()
	expect($(".detail-panel__grab")).toBeNull()
	expect(document.documentElement.style.getPropertyValue("--cc-detail-panel")).toBe("var(--cc-detail-panel-md)")
})

test("SideBarPanel marks full width from its `expanded`, which it does not set itself", () => {
	mounted = mount(SideBarPanel, { target: document.body, props: { labelledby: "t", expanded: true, head, children } })
	flushSync()
	expect($("aside.detail-panel")?.hasAttribute("data-expanded")).toBe(true)
})

test("SheetPanel, not modal: the side panel's sheet over a backdrop, its grab in the head", () => {
	let closed = 0
	mounted = mount(SheetPanel, {
		target: document.body,
		props: { labelledby: "t", onclose: () => closed++, head, children },
	})
	flushSync()
	expect($("dialog")).toBeNull()
	expect($("aside.detail-panel .detail-panel__head .detail-panel__grab")).not.toBeNull()
	expect($(".detail-panel__head h2")?.textContent).toBe("Title")
	expect($(".detail-panel__body .content")).not.toBeNull()
	$(".detail-panel__backdrop")?.click()
	expect(closed).toBe(1)
	expect($(".detail-panel__resize")).toBeNull()
})

test("SheetPanel, modal: a dialog with its grab, opened by the behaviour it is handed", () => {
	const attached: HTMLDialogElement[] = []
	mounted = mount(SheetPanel, {
		target: document.body,
		props: {
			labelledby: "t",
			modal: true,
			dialog: (node: HTMLDialogElement) => {
				attached.push(node)
			},
			head,
			children,
		},
	})
	flushSync()
	const dialog = $("dialog")
	expect(attached).toEqual([dialog])
	expect(dialog?.getAttribute("aria-labelledby")).toBe("t")
	expect(dialog?.querySelector(".body > .grab")).not.toBeNull()
	expect(dialog?.querySelector(".body h2")?.textContent).toBe("Title")
	expect(dialog?.querySelector(".body .content")).not.toBeNull()
	expect($("aside")).toBeNull()
})

test("PopupPanel: a dialog with no grab, wide when asked, opened by the behaviour it is handed", () => {
	const attached: HTMLDialogElement[] = []
	mounted = mount(PopupPanel, {
		target: document.body,
		props: {
			labelledby: "t",
			wide: true,
			dialog: (node: HTMLDialogElement) => {
				attached.push(node)
			},
			head,
			children,
		},
	})
	flushSync()
	const dialog = $("dialog")
	expect(attached).toEqual([dialog])
	expect(dialog?.hasAttribute("data-wide")).toBe(true)
	expect(dialog?.querySelector(".grab")).toBeNull()
	expect(dialog?.querySelector(".body h2")?.textContent).toBe("Title")
})
