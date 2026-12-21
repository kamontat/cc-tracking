import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

/**
 * The side panel (RD-23, DD-196, DD-247) fits the screen: its head stays put and only its body
 * scrolls, so reading the panel never scrolls the page. Its look is split by frame: the docked
 * column from 900px (`SideBarPanel`), the sheet below (`SheetPanel`), and the head both share
 * (`SidePanel`). Layout is CSS, which happy-dom doesn't lay out, so these hold the rules; the sizes
 * themselves are checked in a browser.
 */
const tokens = await readFile("src/styles/tokens.css", "utf8")
const app = await readFile("src/styles/app.css", "utf8")
const more = (await readFile("src/components/molecules/MoreMenu.svelte", "utf8")).split("<style>")[1] ?? ""
const styleOf = async (path: string) => (await readFile(path, "utf8")).split("<style>")[1] ?? ""
/** The column's frame from 900px. */
const bar = await styleOf("src/components/atoms/SideBarPanel.svelte")
/** The sheet's frame below 900px (the side panel's rules, and the modal dialog's). */
const sheet = await styleOf("src/components/atoms/SheetPanel.svelte")
/** The head both frames share. */
const head = await styleOf("src/components/molecules/SidePanel.svelte")

/** The text inside every `@media (<query>) { ... }` block, in order. */
const media = (css: string, query: string): string[] => {
	const out: string[] = []
	let from = 0
	for (;;) {
		const at = css.indexOf(`@media (${query}) {`, from)
		if (at < 0) return out
		const open = css.indexOf("{", at)
		let depth = 1
		let i = open + 1
		for (; depth > 0; i++) {
			if (css[i] === "{") depth++
			if (css[i] === "}") depth--
		}
		out.push(css.slice(open + 1, i - 1))
		from = i
	}
}

/** The declarations of the first rule whose selector list holds `selector` exactly. */
const rule = (css: string, selector: string): Map<string, string> => {
	for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const selectors = (match[1] ?? "")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.split(",")
			.map((s) => s.trim())
		if (!selectors.includes(selector)) continue
		const out = new Map<string, string>()
		for (const line of (match[2] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").split(";")) {
			const at = line.indexOf(":")
			if (at > 0)
				out.set(
					line.slice(0, at).trim(),
					line
						.slice(at + 1)
						.trim()
						.replace(/\s+/g, " "),
				)
		}
		return out
	}
	throw new Error(`no rule for ${selector}`)
}

const wide = (css: string) => media(css, "min-width: 900px").join("\n")
const narrow = (css: string) => media(css, "max-width: 899px").join("\n")

test("the column's sizes are tokens: one width per kind of panel, and the room the list always keeps", () => {
	expect(tokens).toMatch(/--cc-detail-panel-sm:\s*22rem;/)
	expect(tokens).toMatch(/--cc-detail-panel-md:\s*28rem;/)
	expect(tokens).toMatch(/--cc-detail-panel-lg:\s*40rem;/)
	expect(tokens).toMatch(/--cc-detail-panel:\s*var\(--cc-detail-panel-md\);/)
	expect(tokens).toMatch(/--cc-detail-list-min:\s*20rem;/)
	expect(tokens).toMatch(/--cc-detail-panel-max:\s*calc\(100vw - var\(--cc-detail-list-min\)\);/)
	// The column is docked to the screen's edge now, not parked inside the page's content.
	expect(tokens).not.toMatch(/--cc-detail-column-(top|end):/)
})

test("from 900px the page's foot is the token the column clears", () => {
	expect(rule(wide(app), ".page").get("padding-bottom")).toBe("var(--cc-page-foot)")
})

test("the panel itself never scrolls: its body does, and holds the scroll in, in either frame", () => {
	expect(rule(sheet, ".detail-panel").get("overflow")).toBe("hidden")
	for (const frame of [bar, sheet]) {
		const body = rule(frame, ".detail-panel__body")
		expect(body.get("flex")).toBe("1")
		expect(body.get("min-block-size")).toBe("0")
		expect(body.get("overflow-y")).toBe("auto")
		expect(body.get("overscroll-behavior")).toBe("contain")
	}
})

test("from 900px the panel is docked to the screen's end edge, from under the header to the bottom", () => {
	const column = rule(bar, ".detail-panel")
	expect(column.get("position")).toBe("fixed")
	expect(column.get("top")).toBe("var(--cc-header-height)")
	expect(column.get("bottom")).toBe("0")
	expect(column.get("inset-inline-start")).toBe("auto")
	expect(column.get("inset-inline-end")).toBe("0")
	expect(column.get("inline-size")).toBe("min(var(--cc-detail-panel), var(--cc-detail-panel-max))")
	expect(column.get("block-size")).toBe("auto")
	expect(column.get("border-radius")).toBe("0")
	expect(column.get("border-inline-start")).toBe("var(--cc-border-width) solid var(--cc-border)")
	expect(column.has("max-block-size")).toBe(false)
	// Full width: the screen's width (a fixed box's 100% leaves out the scrollbar), grown to and
	// shrunk back from with the panel's own motion, never while a drag sets the width.
	expect(rule(bar, ".detail-panel[data-expanded]").get("inline-size")).toBe("100%")
	expect(column.get("transition")).toBe("inline-size var(--cc-panel-motion) var(--cc-sheet-ease)")
	// The head keeps its padding at full width, so its buttons stay at the screen's edge; only the
	// body's content keeps to the page's width.
	expect(bar + head).not.toMatch(/\.detail-panel\[data-expanded\] \.detail-panel__bar/)
	expect(rule(bar, ".detail-panel[data-expanded] .detail-panel__body").get("padding-inline")).toBe(
		"max(var(--cc-space-5), (100% - var(--cc-page-width)) / 2)",
	)
	expect(rule(bar, ".detail-panel[data-dragging]").get("transition")).toBe("none")
	expect(bar).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^@]*\.detail-panel\s*\{[^}]*transition:\s*none/)
})

test("from 900px the page ends where the open panel starts, and keeps the header's start while it can", () => {
	const room = rule(wide(app), ".page:has(.panel-layout[data-panel])")
	expect(room.get("--cc-detail-room")).toBe("min(var(--cc-detail-panel), var(--cc-detail-panel-max))")
	expect(room.get("--cc-detail-gutter")?.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")")).toBe(
		"max(0px, min((100% - var(--cc-page-width)) / 2, 100% - var(--cc-detail-room) - var(--cc-detail-list-min)))",
	)
	expect(room.get("width")).toBe("auto")
	expect(room.get("margin-inline")).toBe("var(--cc-detail-gutter) var(--cc-detail-room)")
	// The panel is out of the flow, so the list keeps one column.
	expect(app).not.toMatch(
		/\.panel-layout\[data-panel\]\s*\{\s*grid-template-columns: minmax\(0, 1fr\) var\(--cc-detail-panel\)/,
	)
})

test("a form's sticky save sinks through the body's bottom padding to the panel's foot", () => {
	expect(tokens).toMatch(/--cc-detail-body-end:\s*calc\(var\(--cc-space-5\) \+ env\(safe-area-inset-bottom, 0px\)\);/)
	expect(rule(sheet, ".detail-panel__body").get("padding")).toBe(
		"var(--cc-space-4) var(--cc-space-4) var(--cc-detail-body-end)",
	)
	expect(rule(bar, ".detail-panel__body").get("padding")).toBe(
		"var(--cc-space-4) var(--cc-space-5) var(--cc-detail-body-end)",
	)
	for (const foot of [
		".detail-panel__body .card-form .actions",
		".detail-panel__body .purchase-form .actions",
		".detail-panel__body .pay-actions",
	]) {
		const footer = rule(app, foot)
		expect(footer.get("position")).toBe("sticky")
		expect(footer.get("bottom")).toBe("calc(-1 * var(--cc-detail-body-end))")
	}
})

test("below 900px the page behind the sheet doesn't scroll", () => {
	expect(rule(narrow(app), "html:has(.detail-panel)").get("overflow")).toBe("hidden")
})

test("the head's buttons are one set: as tall as an icon control, square when an icon, one radius", () => {
	expect(tokens).toMatch(/--cc-control-size:\s*calc\(var\(--cc-icon-size\) \+ 2 \* var\(--cc-space-2\)\);/)
	const every = rule(head, ".detail-panel__bar :global(button[data-variant])")
	expect(every.get("block-size")).toBe("var(--cc-control-size)")
	// On the title's centre line, not `.page button`'s flex-start.
	expect(every.get("align-self")).toBe("center")
	expect(every.get("padding-block")).toBe("0")
	expect(every.get("border-radius")).toBe("var(--cc-radius-sm)")
	const icon = rule(head, ".detail-panel__bar .detail-panel__icon")
	expect(icon.get("inline-size")).toBe("var(--cc-control-size)")
	expect(icon.get("padding")).toBe("0")
	// ⋯ is the same square wherever the menu sits.
	const trigger = rule(more, "button.more[data-variant]")
	expect(trigger.get("inline-size")).toBe("var(--cc-control-size)")
	expect(trigger.get("block-size")).toBe("var(--cc-control-size)")
	expect(trigger.get("padding")).toBe("0")
})

test("the panel moves quicker than a sheet: its own motion token, in and out and full width", () => {
	expect(tokens).toMatch(/--cc-panel-motion:\s*160ms;/)
	expect(bar).not.toContain("--cc-sheet-motion")
	// The sheet frame's side-panel rules use the panel's motion; only its modal dialog keeps a sheet's.
	expect(rule(sheet, ".detail-panel").get("animation")).toBe("sheet-rise var(--cc-panel-motion) var(--cc-sheet-ease)")
	expect(rule(sheet, ".detail-panel__backdrop").get("animation")).toBe(
		"backdrop-in var(--cc-panel-motion) var(--cc-sheet-ease)",
	)
})
