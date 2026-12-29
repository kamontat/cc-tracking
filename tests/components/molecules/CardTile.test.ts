import type { GroupRoom } from "#lib/domain/room"
import type { Card, LimitGroup } from "#lib/domain/types"

import { readFile } from "node:fs/promises"
import { createRawSnippet, flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import CardTile from "#components/molecules/CardTile.svelte"
import { setLocale } from "#lib/i18n/index"

/**
 * One card tile (DD-151): `id) name` and its corner, the group's room and its word, the aside, the facts, and a rail in the group's use. The Cards page and the
 * pickers fill it each their own way.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const card: Card = {
	id: "A",
	name: "Card A",
	last4: "1111",
	location: "bangkok",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
}
const g1: LimitGroup = { id: "g1", name: "SCB", limit: 100_000_00, owner: "KC", color: "blue" }
const room = (used: number, held = 0): GroupRoom => ({
	group: g1,
	used,
	available: g1.limit - used,
	held,
	room: g1.limit - used - held,
	level: "within",
	sharedWith: 0,
})

const show = (props: Record<string, unknown>) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	mounted = mount(CardTile, {
		target: document.body,
		props: { card, room: room(20_000_00), used: 20_000_00, credit: 0, corner: "•••• 1111", ...props } as never,
	})
	flushSync()
	return document.body.querySelector(".tile") as HTMLElement
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""

test("with an href it is a link in its tone, carrying the card's id", () => {
	const tile = show({ href: "/cards?card=A", tone: "blue", mono: true })
	expect(tile.tagName).toBe("A")
	expect(tile.getAttribute("href")).toBe("/cards?card=A")
	expect(tile.dataset["g"]).toBe("blue")
	expect(tile.dataset["card"]).toBe("A")
	expect(tile.querySelector(".corner")?.hasAttribute("data-mono")).toBe(true)
	expect(text(tile.querySelector(".name"))).toBe("A) Card A")
})

test("without one it is a toggle button with the lead before the name", () => {
	let clicks = 0
	const tile = show({
		pressed: true,
		label: "Pick Card A",
		lead: createRawSnippet(() => ({ render: () => `<span class="tick" aria-hidden="true"></span>` })),
		onclick: () => {
			clicks += 1
		},
	})
	expect(tile.tagName).toBe("BUTTON")
	expect(tile.getAttribute("type")).toBe("button")
	expect(tile.getAttribute("aria-pressed")).toBe("true")
	expect(tile.getAttribute("aria-label")).toBe("Pick Card A")
	expect(tile.hasAttribute("data-g")).toBe(false)
	expect(tile.querySelector(".corner")?.hasAttribute("data-mono")).toBe(false)
	expect(tile.querySelector(".name > .tick + .label")).not.toBeNull()
	tile.click()
	expect(clicks).toBe(1)
})

test("line 2: the room and its word, the aside in its tone, then the facts; the rail tells the use", () => {
	const tile = show({ aside: "Due soon", asideTone: "warn", facts: "closes 18 Nov" })
	expect(text(tile.querySelector(".room"))).toBe("฿80,000.00")
	expect(tile.querySelector(".aside")?.getAttribute("data-tone")).toBe("warn")
	expect(text(tile.querySelector(".facts"))).toBe("closes 18 Nov")
	const rail = tile.querySelector<HTMLElement>(".rail")
	expect(rail?.dataset["level"]).toBe("within")
	expect(rail?.getAttribute("role")).toBe("img")
	expect(rail?.getAttribute("aria-label")).toMatch(/20/)
	expect(rail?.querySelector<HTMLElement>("span")?.style.inlineSize).toBe("20%")
})

test("no aside, no facts: neither line is drawn", () => {
	const tile = show({})
	expect(tile.querySelector(".aside")).toBeNull()
	expect(tile.querySelector(".facts")).toBeNull()
})

test("no word *room* after the amount; credit and the card's use still show", () => {
	expect(text(show({}).querySelector(".room"))).toBe("฿80,000.00")
	expect(text(show({ credit: 250_00 }).querySelector(".room"))).toBe("฿80,000.00 credit ฿250.00")
	expect(text(show({ room: room(90_000_00), used: 90_000_00 }).querySelector(".room"))).toBe("฿10,000.00 90% used")
})

test("two cards on one limit: both show the group's room, each rail only its own use", () => {
	const a = show({ room: room(50_000_00), used: 50_000_00 })
	expect(text(a.querySelector(".room b"))).toBe("฿50,000.00")
	expect(a.querySelector<HTMLElement>(".rail span")?.style.inlineSize).toBe("50%")
	const b = show({ room: room(50_000_00), used: 0 })
	expect(text(b.querySelector(".room b"))).toBe("฿50,000.00")
	expect(b.querySelector<HTMLElement>(".rail span")?.style.inlineSize).toBe("0%")
	// A sibling's use never puts *N% used* on this card.
	const quiet = show({ room: room(95_000_00), used: 0 })
	expect(quiet.querySelector(".room small")).toBeNull()
	expect(quiet.querySelector<HTMLElement>(".rail")?.dataset["level"]).toBe("within")
})

test("quiet over: past the limit the amount turns red with no word under it", () => {
	const loud = show({ room: room(120_000_00) })
	expect(text(loud.querySelector(".room small"))).toBe("over limit")
	expect(loud.querySelector(".room")?.hasAttribute("data-tone")).toBe(false)
	const quiet = show({ room: room(120_000_00), quietOver: true })
	expect(quiet.querySelector(".room small")).toBeNull()
	expect(quiet.querySelector(".room")?.getAttribute("data-tone")).toBe("bad")
	expect(quiet.querySelector<HTMLElement>(".rail")?.dataset["level"]).toBe("over")
})

test("no room: line 2 says nothing about a group, and there is no rail (RD-27)", () => {
	const tile = show({ room: null })
	expect(tile.querySelector(".room")).toBeNull()
	expect(text(tile)).not.toContain("No limit group")
	expect(tile.querySelector(".rail")).toBeNull()
})

test("a language switch re-renders the words in place", () => {
	const tile = show({ credit: 250_00 })
	const english = text(tile.querySelector(".room"))
	setLocale("th")
	flushSync()
	expect(document.body.querySelector(".tile")).toBe(tile)
	expect(text(tile.querySelector(".room"))).not.toBe(english)
})

// DD-151: a card tile hovers by deepening its edge in its own colour, never an
// underline, and keeps its focus ring.
test("a tile hovers without an underline and keeps a focus ring", async () => {
	const style = (await readFile("src/components/molecules/CardTile.svelte", "utf8")).split("<style>")[1] ?? ""
	const hover = style.match(/\.tile:hover\s*\{([^}]*)\}/)?.[1] ?? ""
	expect(hover).toContain("text-decoration: none")
	expect(hover).toContain("border-color")
	expect(style).toMatch(/\.tile:focus-visible\s*\{[^}]*box-shadow: var\(--cc-focus-ring\)/)
})

test("a foot adds a last line under the facts, across the tile", () => {
	const tile = show({
		facts: "closes 18 Nov · due 3 Dec",
		foot: createRawSnippet(() => ({ render: () => `<span class="usage">฿12,000.00 in 12 statements</span>` })),
	})
	const foot = tile.querySelector(".foot")
	expect(text(foot)).toBe("฿12,000.00 in 12 statements")
	expect(tile.querySelector(".facts + .foot")).toBe(foot)
	expect(show({}).querySelector(".foot")).toBeNull()
})

test("the card open in the detail panel is marked current", () => {
	expect(show({ href: "/cards?card=A", current: true }).getAttribute("aria-current")).toBe("true")
	expect(show({ href: "/cards?card=A" }).hasAttribute("aria-current")).toBe(false)
})

test("a fee tag adds a small amber tag across the tile; left out, none is drawn", () => {
	const tile = show({ facts: "closes 18 Nov", feeTag: "Fee · 45 days left" })
	const tag = tile.querySelector<HTMLElement>('.tag[data-field="fee"]')
	expect(text(tag)).toBe("Fee · 45 days left")
	expect(tile.querySelector(".facts + .tag")).not.toBeNull()
	expect(show({}).querySelector('[data-field="fee"]')).toBeNull()
})

test("a patterned group's tile wears its pattern faintly over its colour, kept on hover (DD-254)", async () => {
	const link = show({ href: "/cards?card=A", tone: "blue", pattern: "dots" })
	expect(link.dataset["p"]).toBe("dots")
	const button = show({ tone: "blue", pattern: "stripes" })
	expect(button.dataset["p"]).toBe("stripes")
	expect(show({ tone: "blue" }).hasAttribute("data-p")).toBe(false)
	const css = (await readFile("src/components/molecules/CardTile.svelte", "utf8")).match(
		/<style>([\s\S]*)<\/style>/,
	)?.[1]
	expect(css).toMatch(
		/\.tile\[data-p\]\s*\{[^}]*--g-strength:\s*var\(--cc-pattern-fill\)[^}]*background-image:\s*var\(--g-pattern\)/,
	)
	// The hover rule resets `background`, so the pattern rule must come after it to survive.
	expect(css?.indexOf(".tile[data-p]")).toBeGreaterThan(css?.indexOf(".tile:hover") ?? Number.POSITIVE_INFINITY)
})
