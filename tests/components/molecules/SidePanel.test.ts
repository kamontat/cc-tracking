import type { Snippet } from "svelte"

import { readFile } from "node:fs/promises"
import { createRawSnippet, flushSync, mount, unmount } from "svelte"
import { SvelteMap } from "svelte/reactivity"
import { afterEach, expect, test } from "vitest"

import SidePanel from "#components/molecules/SidePanel.svelte"
import { setLocale } from "#lib/i18n/index"
import { phone } from "../../viewport"

/**
 * The side panel (RD-23, DD-247): from 900px the docked column (`SideBarPanel`), below it a sheet
 * with a backdrop (`SheetPanel`), swapped live at the breakpoint; the head is the molecule's own.
 * Layout is CSS, so these hold its markup and what each way out calls.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

type Props = {
	title: string
	detail?: string
	lead?: Snippet
	actions?: Snippet
	onback?: () => void
	backLabel?: string
	onclose: () => void
	ontouch?: () => void
	size?: "sm" | "md" | "lg"
	children?: Snippet
}

const raw = (html: string) => createRawSnippet(() => ({ render: () => html }))

const show = (props: Partial<Props> = {}) => {
	const calls: string[] = []
	mounted = mount(SidePanel, {
		target: document.body,
		props: {
			title: "KBank Visa",
			onclose: () => calls.push("close"),
			children: raw('<div class="body-content"><input name="amount"><select name="pick"></select></div>'),
			...props,
		},
	})
	flushSync()
	return { calls, root: document.body }
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)

test("an aside named by its head: the lead, the title over its detail, the actions and ×", () => {
	show({
		detail: "12.3 · Kept in Krabi",
		lead: raw('<span class="mini">4821</span>'),
		actions: raw('<button type="button" data-action="edit">Edit</button>'),
	})
	const aside = $("aside.detail-panel")
	expect(aside).not.toBeNull()
	const labelledBy = aside?.getAttribute("aria-labelledby") ?? ""
	expect(document.getElementById(labelledBy)?.textContent).toBe("KBank Visa")
	const head = $(".detail-panel__head")
	expect(head?.querySelector(".mini")?.textContent).toBe("4821")
	expect(head?.querySelector(".detail-panel__detail")?.textContent).toBe("12.3 · Kept in Krabi")
	expect(head?.querySelector('[data-action="edit"]')).not.toBeNull()
	const close = head?.querySelector('button[data-action="close-panel"]')
	expect(close?.getAttribute("aria-label")).toBe("Close")
	expect(close?.querySelector("svg")).not.toBeNull()
	expect($(".detail-panel__body .body-content")).not.toBeNull()
})

test("no ‹ without onback; with it, a ‹ before the title that calls it", () => {
	show()
	expect($('[data-action="panel-back"]')).toBeNull()
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	let backs = 0
	show({
		onback: () => {
			backs++
		},
		backLabel: "Back to KBank Visa",
	})
	const back = $('.detail-panel__head [data-action="panel-back"]')
	expect(back?.getAttribute("aria-label")).toBe("Back to KBank Visa")
	back?.click()
	expect(backs).toBe(1)
})

test("× and Escape ask to close; the column has no backdrop", () => {
	const { calls } = show()
	$('[data-action="close-panel"]')?.click()
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
	expect(calls).toEqual(["close", "close"])
	expect($(".detail-panel__backdrop")).toBeNull()
})

test("on a phone it is a sheet over a backdrop, whose click asks to close too", () => {
	phone()
	const { calls } = show()
	expect($("aside.detail-panel .detail-panel__grab")).not.toBeNull()
	$(".detail-panel__backdrop")?.click()
	$('[data-action="close-panel"]')?.click()
	expect(calls).toEqual(["close", "close"])
})

test("Escape is left to an open sheet or menu over the panel", () => {
	const { calls } = show()
	const dialog = document.createElement("dialog")
	dialog.setAttribute("open", "")
	document.body.append(dialog)
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
	dialog.remove()
	const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
	handled.preventDefault()
	document.dispatchEvent(handled)
	expect(calls).toEqual([])
})

test("a swipe down on the sheet's head closes it; a short one or a swipe up does not", () => {
	phone()
	const { calls } = show()
	const head = $(".detail-panel__head")
	const swipe = (from: number, to: number) => {
		head?.dispatchEvent(new PointerEvent("pointerdown", { clientY: from, bubbles: true }))
		head?.dispatchEvent(new PointerEvent("pointerup", { clientY: to, bubbles: true }))
	}
	swipe(100, 120)
	swipe(300, 100)
	expect(calls).toEqual([])
	swipe(100, 260)
	expect(calls).toEqual(["close"])
})

test("typing or picking in the body tells the page a field changed", () => {
	let touched = 0
	show({
		ontouch: () => {
			touched++
		},
	})
	$('input[name="amount"]')?.dispatchEvent(new Event("input", { bubbles: true }))
	$('select[name="pick"]')?.dispatchEvent(new Event("change", { bubbles: true }))
	expect(touched).toBe(2)
})

test("a pressed choice in a form counts as a change too", () => {
	let touched = 0
	show({
		ontouch: () => {
			touched++
		},
		children: raw(
			'<form><button type="button" aria-pressed="false" data-location="krabi">Krabi</button><button type="button" data-action="other">Other</button></form>',
		),
	})
	$('[data-location="krabi"]')?.click()
	$('[data-action="other"]')?.click()
	expect(touched).toBe(1)
})

test("a picked radio in a form counts as a change too (a group's holder or colour)", () => {
	let touched = 0
	show({
		ontouch: () => {
			touched++
		},
		children: raw(
			'<form><div role="radiogroup"><button type="button" role="radio" aria-checked="false" data-owner="NT">NT</button></div></form>',
		),
	})
	$('[data-owner="NT"]')?.click()
	expect(touched).toBe(1)
})

test("the panel takes focus when it opens", () => {
	show()
	expect(document.activeElement).toBe($("aside.detail-panel"))
})

test("a focused head control that goes (Edit, as its form opens) leaves focus in the panel", () => {
	const values = new SvelteMap<string, unknown>([
		["title", "KBank Visa"],
		["actions", raw('<button type="button" data-action="edit">Edit</button>')],
	])
	mounted = mount(SidePanel, {
		target: document.body,
		props: {
			get title() {
				return values.get("title") as string
			},
			get actions() {
				return values.get("actions") as Snippet | undefined
			},
			onclose: () => {},
			children: raw("<p>body</p>"),
		},
	})
	flushSync()
	$('[data-action="edit"]')?.focus()
	values.set("title", "Edit card")
	values.delete("actions")
	flushSync()
	expect(document.activeElement).toBe($("aside.detail-panel"))
})

test("the close label follows a language switch", () => {
	show()
	setLocale("th")
	flushSync()
	expect($('[data-action="close-panel"]')?.getAttribute("aria-label")).toBe("ปิด")
})

test("a form opening slides the body in, ‹ back slides it out; the panel's first form does not", () => {
	const values = new SvelteMap<string, boolean>([["form", false]])
	mounted = mount(SidePanel, {
		target: document.body,
		props: {
			title: "KBank Visa",
			get form() {
				return values.get("form") ?? false
			},
			onclose: () => {},
			children: raw("<p>body</p>"),
		},
	})
	flushSync()
	const body = () => $(".detail-panel__body")
	expect(body()?.hasAttribute("data-slide")).toBe(false)
	values.set("form", true)
	flushSync()
	expect(body()?.getAttribute("data-slide")).toBe("in")
	values.set("form", false)
	flushSync()
	expect(body()?.getAttribute("data-slide")).toBe("out")
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	mounted = mount(SidePanel, {
		target: document.body,
		props: { title: "New card", form: true, onclose: () => {}, children: raw("<p>body</p>") },
	})
	flushSync()
	expect(body()?.hasAttribute("data-slide")).toBe(false)
})

// A form stays in the sheet over the list: the sheet keeps its height, its rounded top and the
// page behind it, rather than jumping to the full screen with no motion.
test("a form keeps the phone's sheet at one height", async () => {
	const style = (await readFile("src/components/atoms/SheetPanel.svelte", "utf8")).split("<style>")[1] ?? ""
	expect(style).not.toContain("data-full")
	// The side sheet keeps one height; only the modal dialog sizes itself to the screen.
	const sheet = style.match(/\n\t\.detail-panel \{([^}]*)\}/)?.[1] ?? ""
	expect(sheet).toMatch(/block-size:\s*var\(--cc-detail-sheet-height\)/)
	expect(sheet).not.toContain("100dvh")
	expect(style).toMatch(/\.detail-panel__body\[data-slide="in"\]\s*\{[^}]*animation:/)
	expect(style).toMatch(/\.detail-panel__body\[data-slide="out"\]\s*\{[^}]*animation:/)
})

// A form's action held by an error (UI-23) must look held, as it does in a sheet.
test("a disabled button in the panel is dimmed, as in a sheet, in either frame", async () => {
	for (const frame of ["SideBarPanel", "SheetPanel"]) {
		const style = (await readFile(`src/components/atoms/${frame}.svelte`, "utf8")).split("<style>")[1] ?? ""
		expect(style).toMatch(/\.detail-panel__body :global\(button:disabled\)[^{]*\{[^}]*opacity:\s*0\.55/)
	}
})

// From 900px the column can be made wider or narrower, or take the screen's whole width (DD-245).
const panelWidth = () => document.documentElement.style.getPropertyValue("--cc-detail-panel")

test("the column opens at its kind's width: a record's by default, or the size asked for", () => {
	show()
	expect(panelWidth()).toBe("var(--cc-detail-panel-md)")
	if (mounted) unmount(mounted)
	mounted = undefined
	expect(panelWidth()).toBe("")
	show({ size: "sm" })
	expect(panelWidth()).toBe("var(--cc-detail-panel-sm)")
	if (mounted) unmount(mounted)
	mounted = undefined
	show({ size: "lg" })
	expect(panelWidth()).toBe("var(--cc-detail-panel-lg)")
})

test("a resize handle on the column's edge: arrows widen and narrow it, Home and End go to the ends", () => {
	show()
	const handle = $("hr.detail-panel__resize")
	expect(handle?.getAttribute("aria-orientation")).toBe("vertical")
	expect(handle?.getAttribute("aria-label")).toBe("Resize panel")
	expect(handle?.tabIndex).toBe(0)
	const before = Number(handle?.getAttribute("aria-valuenow"))
	handle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
	flushSync()
	expect(Number(handle?.getAttribute("aria-valuenow"))).toBe(before + 32)
	expect(panelWidth()).toBe(`${before + 32}px`)
	handle?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
	flushSync()
	expect(handle?.getAttribute("aria-valuenow")).toBe(handle?.getAttribute("aria-valuemin"))
	handle?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
	flushSync()
	expect(handle?.getAttribute("aria-valuenow")).toBe(handle?.getAttribute("aria-valuemax"))
})

test("dragging the handle to the left widens the column; a double click puts it back", () => {
	show()
	const handle = $(".detail-panel__resize") as HTMLElement
	const before = Number(handle.getAttribute("aria-valuenow"))
	handle.dispatchEvent(new PointerEvent("pointerdown", { clientX: 900, pointerId: 1, bubbles: true }))
	flushSync()
	// While held, the width follows the pointer with no motion of its own.
	expect($("aside.detail-panel")?.hasAttribute("data-dragging")).toBe(true)
	handle.dispatchEvent(new PointerEvent("pointermove", { clientX: 800, pointerId: 1, bubbles: true }))
	handle.dispatchEvent(new PointerEvent("pointerup", { clientX: 800, pointerId: 1, bubbles: true }))
	flushSync()
	expect($("aside.detail-panel")?.hasAttribute("data-dragging")).toBe(false)
	expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before + 100)
	handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
	flushSync()
	expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before)
	expect(panelWidth()).toBe("var(--cc-detail-panel-md)")
})

test("nothing is remembered: a new panel opens at its own width, not full width", () => {
	show()
	const handle = $(".detail-panel__resize") as HTMLElement
	handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
	;($('[data-action="expand-panel"]') as HTMLButtonElement).click()
	flushSync()
	expect($("aside.detail-panel")?.hasAttribute("data-expanded")).toBe(true)
	if (mounted) unmount(mounted)
	mounted = undefined
	show()
	expect($("aside.detail-panel")?.hasAttribute("data-expanded")).toBe(false)
	expect(panelWidth()).toBe("var(--cc-detail-panel-md)")
	expect(localStorage.length).toBe(0)
})

test("window controls are one group at the head's end: full width, then ×", () => {
	show({ actions: raw('<button type="button" data-action="edit">Edit</button>') })
	const group = $(".detail-panel__window")
	const buttons = [...(group?.querySelectorAll("button") ?? [])].map((b) => b.getAttribute("data-action"))
	expect(buttons).toEqual(["expand-panel", "close-panel"])
	const toggle = $('[data-action="expand-panel"]') as HTMLButtonElement
	expect(toggle.getAttribute("aria-label")).toBe("Full width")
	expect(toggle.getAttribute("aria-pressed")).toBe("false")
	toggle.click()
	flushSync()
	expect(toggle.getAttribute("aria-pressed")).toBe("true")
	expect($("aside.detail-panel")?.hasAttribute("data-expanded")).toBe(true)
	// The record's own actions come first, apart from the window's.
	expect($(".detail-panel__actions")?.nextElementSibling).toBe(group)
})

test("the column's resize and full width are desktop only: a phone's sheet has neither", () => {
	phone()
	show()
	expect($("aside.detail-panel")).not.toBeNull()
	expect($(".detail-panel__resize")).toBeNull()
	expect($('[data-action="expand-panel"]')).toBeNull()
	expect($('[data-action="close-panel"]')).not.toBeNull()
	expect(panelWidth()).toBe("")
})

test("it swaps its frame live as the screen crosses 900px, keeping its head and body", () => {
	show({ detail: "12.3 · Kept in Krabi" })
	expect($(".detail-panel__resize")).not.toBeNull()
	phone()
	flushSync()
	expect($(".detail-panel__resize")).toBeNull()
	expect($(".detail-panel__grab")).not.toBeNull()
	expect($(".detail-panel__detail")?.textContent).toBe("12.3 · Kept in Krabi")
	expect($(".detail-panel__body .body-content")).not.toBeNull()
})

test("it leaves as it came: each frame and the sheet's backdrop have a way out, even as the page drops it", async () => {
	const bar = await readFile("src/components/atoms/SideBarPanel.svelte", "utf8")
	expect(bar).toMatch(/<aside[^>]*out:leave\|global/)
	const sheet = await readFile("src/components/atoms/SheetPanel.svelte", "utf8")
	expect(sheet).toMatch(/class="detail-panel__backdrop"\s+out:leaveBackdrop\|global/)
	expect(sheet).toMatch(/<aside[^>]*out:leaveSheet\|global/)
})
