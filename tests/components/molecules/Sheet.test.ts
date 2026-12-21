import { readFile } from "node:fs/promises"
import { createRawSnippet, flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import Sheet from "#components/molecules/Sheet.svelte"
import { setLocale } from "#lib/i18n/index"

/**
 * The sheet every page dialog sits in: it opens itself on mount, and Escape, the backdrop and
 * Close only ask the page to close it (and do nothing while held).
 */
type Instance = { leave: (then: () => void) => void }

let mounted: Instance | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const body = createRawSnippet(() => ({ render: () => `<p class="content">body</p>` }))

const show = (props: { heading?: string; held?: boolean } = {}, target: HTMLElement = document.body) => {
	let closed = 0
	mounted = mount(Sheet, {
		target,
		props: {
			heading: props.heading ?? "Make a payment",
			held: props.held ?? false,
			onclose: () => {
				closed += 1
			},
			children: body,
		},
	}) as Instance
	flushSync()
	return { closed: () => closed, instance: mounted }
}

const dialog = () => {
	const found = document.querySelector("dialog")
	if (!found) throw new Error("no dialog")
	return found
}

const close = () => document.querySelector<HTMLButtonElement>('[data-action="close"]')

test("opens itself as a modal dialog headed by its heading, with its content", () => {
	show({ heading: "Add a card" })
	expect(dialog().open).toBe(true)
	const heading = dialog().querySelector("h2")
	expect(heading?.textContent?.trim()).toBe("Add a card")
	expect(heading?.id).toBeTruthy()
	expect(dialog().getAttribute("aria-labelledby")).toBe(heading?.id ?? null)
	expect(dialog().querySelector(".content")?.textContent).toBe("body")
})

test("has a grab handle and a worded, quiet Close that follows the language", () => {
	show()
	expect(dialog().querySelector(".grab")).not.toBeNull()
	expect(close()?.textContent?.trim()).toBe("Close")
	expect(close()?.getAttribute("data-variant")).toBe("quiet")
	setLocale("th")
	flushSync()
	expect(close()?.textContent?.trim()).not.toBe("Close")
})

test("asks to be closed from Close", () => {
	const { closed } = show()
	close()?.click()
	expect(closed()).toBe(1)
})

test("asks to be closed on Escape, rather than closing behind the page's back", () => {
	const { closed } = show()
	const cancel = new Event("cancel", { cancelable: true })
	dialog().dispatchEvent(cancel)
	expect(cancel.defaultPrevented).toBe(true)
	expect(closed()).toBe(1)
})

test("asks to be closed when the backdrop is clicked, but not when its content is", () => {
	const { closed } = show()
	dialog()
		.querySelector(".content")
		?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
	expect(closed()).toBe(0)
	dialog().dispatchEvent(new MouseEvent("click", { bubbles: true }))
	expect(closed()).toBe(1)
})

test("hands focus back to whatever opened it once it is taken away", () => {
	// The opener sits inside a shadow root, so focus has to be handed back across it.
	const host = document.createElement("div")
	const opener = document.createElement("button")
	host.attachShadow({ mode: "open" }).append(opener)
	document.body.append(host)
	opener.focus()
	const target = document.createElement("div")
	document.body.append(target)

	show({}, target)
	close()?.focus()
	expect(document.activeElement).toBe(close())
	if (mounted) unmount(mounted)
	mounted = undefined

	expect(host.shadowRoot?.activeElement).toBe(opener)
})

// A browser runs the closing slide on the dialog; happy-dom runs none, so these stand one in.
const stallExit = () => {
	let finish!: () => void
	const finished = new Promise<void>((resolve) => {
		finish = resolve
	})
	const target = dialog()
	target.getAnimations = () => (target.hasAttribute("data-closing") ? [{ finished } as unknown as Animation] : [])
	return finish
}

test("marks itself closing and asks to close only once its exit animation ends", async () => {
	const { closed } = show()
	const finish = stallExit()
	close()?.click()
	expect(dialog().hasAttribute("data-closing")).toBe(true)
	expect(closed()).toBe(0)
	// A second request while it is leaving is the same close.
	dialog().dispatchEvent(new Event("cancel", { cancelable: true }))
	finish()
	await new Promise((resolve) => setTimeout(resolve, 0))
	expect(closed()).toBe(1)
})

test("leave() lets a page close the sheet after its exit animation too", async () => {
	const { instance } = show()
	const finish = stallExit()
	let left = 0
	instance.leave(() => left++)
	expect(left).toBe(0)
	finish()
	await new Promise((resolve) => setTimeout(resolve, 0))
	expect(left).toBe(1)
})

test("a held sheet ignores every request to close", () => {
	const { closed } = show({ held: true })
	dialog().dispatchEvent(new Event("cancel", { cancelable: true }))
	close()?.click()
	dialog().dispatchEvent(new MouseEvent("click", { bubbles: true }))
	expect(closed()).toBe(0)
	expect(dialog().hasAttribute("data-closing")).toBe(false)
})

test("a held sheet that the browser closes anyway opens again", async () => {
	const { closed } = show({ held: true })
	// A second Escape closes a dialog without a cancel the page could refuse.
	dialog().close()
	await new Promise((resolve) => setTimeout(resolve, 0))
	expect(dialog().open).toBe(true)
	expect(closed()).toBe(0)
})

test("the closing slide and fade are in its styles, and stand down under reduced motion", async () => {
	const source = await readFile("src/components/molecules/Sheet.svelte", "utf8")
	// `data-closing` is set from script, so the selector marks it global for Svelte to keep it.
	expect(source).toMatch(/dialog\[open\]:global\(\[data-closing\]\)/)
	expect(source).toMatch(/@keyframes sheet-fall/)
	expect(source).toMatch(/@keyframes backdrop-out/)
	expect(source).toMatch(/prefers-reduced-motion[\s\S]*data-closing/)
})

test("a wide sheet is marked, and grows to the wide sheet's token from 900px", async () => {
	mounted = mount(Sheet, {
		target: document.body,
		props: { heading: "Add a card", wide: true, onclose: () => {}, children: body },
	}) as Instance
	flushSync()
	expect(dialog().hasAttribute("data-wide")).toBe(true)
	const source = await readFile("src/components/molecules/Sheet.svelte", "utf8")
	expect(source).toMatch(/dialog\[data-wide\] \{[^}]*var\(--cc-sheet-wide-max\)/)
	const tokens = await readFile("src/styles/tokens.css", "utf8")
	expect(tokens).toMatch(/--cc-sheet-wide-max: \d+(\.\d+)?rem;/)
})

test("a sheet is not wide unless asked", () => {
	show()
	expect(dialog().hasAttribute("data-wide")).toBe(false)
})

test("a lead goes before the heading's words, inside the heading", () => {
	mounted = mount(Sheet, {
		target: document.body,
		props: {
			heading: "s1) CardX",
			lead: createRawSnippet(() => ({ render: () => `<span class="mini" aria-hidden="true">9623</span>` })),
			onclose: () => {},
			children: body,
		},
	}) as Instance
	flushSync()
	const heading = dialog().querySelector("h2")
	expect(heading?.firstElementChild?.classList.contains("mini")).toBe(true)
	expect(heading?.querySelector(".words")?.textContent).toBe("s1) CardX")
})

test("a trail goes after the heading's words, inside the heading", () => {
	mounted = mount(Sheet, {
		target: document.body,
		props: {
			heading: "s1) CardX",
			trail: createRawSnippet(() => ({ render: () => `<span class="holder">RI</span>` })),
			onclose: () => {},
			children: body,
		},
	}) as Instance
	flushSync()
	const heading = dialog().querySelector("h2")
	expect(heading?.lastElementChild?.classList.contains("holder")).toBe(true)
	expect(heading?.querySelector(".words")?.textContent).toBe("s1) CardX")
	expect(heading?.textContent).toBe("s1) CardX RI")
})

// The filter sheets dock to the side from 900px and rise from the bottom on a phone; the other
// sheets stay centred dialogs. Where it docks is the media query's call (tests/styles/sheet.test.ts);
// the markup only carries the locale-invariant mark `data-placement="side"`.
test("a side sheet is marked data-placement=side, and is otherwise the same dialog", () => {
	mounted = mount(Sheet, {
		target: document.body,
		props: { heading: "Filter and sort", placement: "side", onclose: () => {}, children: body },
	}) as Instance
	flushSync()
	expect(dialog().getAttribute("data-placement")).toBe("side")
	expect(dialog().tagName).toBe("DIALOG")
	expect(dialog().open).toBe(true)
	const heading = dialog().querySelector("h2")
	expect(dialog().getAttribute("aria-labelledby")).toBe(heading?.id ?? null)
	// The phone's bottom sheet keeps its grab handle; the 900px rule hides it.
	expect(dialog().querySelector(".grab")).not.toBeNull()
	expect(close()).not.toBeNull()
})

test("a sheet is not side-docked unless asked", () => {
	show()
	expect(dialog().hasAttribute("data-placement")).toBe(false)
})

test("a side sheet closes from Close and from Escape, like any sheet", () => {
	let closed = 0
	mounted = mount(Sheet, {
		target: document.body,
		props: {
			heading: "Filter and sort",
			placement: "side",
			onclose: () => {
				closed += 1
			},
			children: body,
		},
	}) as Instance
	flushSync()
	close()?.click()
	expect(closed).toBe(1)
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""

	mounted = mount(Sheet, {
		target: document.body,
		props: {
			heading: "Filter and sort",
			placement: "side",
			onclose: () => {
				closed += 1
			},
			children: body,
		},
	}) as Instance
	flushSync()
	const cancel = new Event("cancel", { cancelable: true })
	dialog().dispatchEvent(cancel)
	expect(cancel.defaultPrevented).toBe(true)
	expect(closed).toBe(2)
})

test("a side sheet opens modal (showModal, so aria-modal and a backdrop), not as a bare panel", () => {
	const proto = HTMLDialogElement.prototype
	const real = { showModal: proto.showModal, show: proto.show }
	const calls: string[] = []
	proto.showModal = function (this: HTMLDialogElement) {
		calls.push("showModal")
		return real.showModal.call(this)
	}
	proto.show = function (this: HTMLDialogElement) {
		calls.push("show")
		return real.show.call(this)
	}
	try {
		mounted = mount(Sheet, {
			target: document.body,
			props: { heading: "Filter and sort", placement: "side", onclose: () => {}, children: body },
		}) as Instance
		flushSync()
	} finally {
		proto.showModal = real.showModal
		proto.show = real.show
	}
	expect(calls).toEqual(["showModal"])
	expect(dialog().open).toBe(true)
})

test("a side sheet hands focus back to its opener once taken away", () => {
	const opener = document.createElement("button")
	document.body.append(opener)
	opener.focus()
	const target = document.createElement("div")
	document.body.append(target)
	mounted = mount(Sheet, {
		target,
		props: { heading: "Filter and sort", placement: "side", onclose: () => {}, children: body },
	}) as Instance
	flushSync()
	close()?.focus()
	expect(dialog().contains(document.activeElement)).toBe(true)
	if (mounted) unmount(mounted)
	mounted = undefined
	expect(document.activeElement).toBe(opener)
})
