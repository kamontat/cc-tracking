import type { GroupPanel } from "#lib/domain/cards-view"
import type { LimitsGroup } from "#lib/domain/limits-view"
import type { Owner } from "#lib/domain/owner"
import type { Card, LimitGroup, OwnerRecord } from "#lib/domain/types"

import { readFile } from "node:fs/promises"
import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import GroupPanels from "#components/organisms/GroupPanels.svelte"
import { limitsSections } from "#lib/domain/limits-view"
import { setLocale, t } from "#lib/i18n/index"

/**
 * The Limits tab's groups (RD-22, DD-255): a compact tile per group, in sections by holder or
 * status, each tile opening its group, the open one marked.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const g = (id: string, name: string, owner: Owner, o: Partial<LimitGroup> = {}): LimitGroup => ({
	id,
	name,
	limit: 200_000_00,
	owner,
	...o,
})
const card = (id: string, name: string, last4: string, limitGroupId: string, archived = false): Card => ({
	id,
	name,
	last4,
	location: "krabi",
	cycle: { kind: "offset", closeDay: 10, dueOffsetDays: 20 },
	archived,
	limitGroupId,
})

const scb: GroupPanel = {
	group: g("g1", "SCB Business", "KC", { color: "blue", pattern: "dots" }),
	room: 61_550_00,
	limit: 200_000_00,
	usedPct: 69,
	cardIds: ["1", "2", "3"],
	cards: [
		{ card: card("1", "Gold Visa", "4821", "g1"), used: 100_000_00 },
		{ card: card("2", "Gold Master", "1180", "g1"), used: 38_450_00 },
		{ card: card("3", "Gold Amex", "3302", "g1", true), used: 0 },
	],
	full: false,
}
const uob: GroupPanel = {
	group: g("g/2", "UOB", "NT"),
	room: 16_000_00,
	limit: 200_000_00,
	usedPct: 92,
	cardIds: [],
	cards: [],
	full: true,
}
const ktc: GroupPanel = {
	group: g("g3", "KTC", "KC", { color: "rose" }),
	room: -20_000_00,
	limit: 200_000_00,
	usedPct: 110,
	cardIds: ["7"],
	cards: [{ card: card("7", "KTC Visa", "7001", "g3"), used: 220_000_00 }],
	full: true,
}
const panels = [ktc, scb, uob]
const owners: OwnerRecord[] = [
	{ id: "KC", name: "Kamontat" },
	{ id: "NT", name: "Nat" },
]

const show = (by: LimitsGroup = "holder", list: GroupPanel[] = panels, current: string | null = null) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	const opened: string[] = []
	mounted = mount(GroupPanels, {
		target: document.body,
		props: {
			sections: limitsSections(list, by, owners),
			owners,
			empty: "No limit groups yet. Add one.",
			current,
			onopengroup: (id: string) => opened.push(id),
		},
	})
	flushSync()
	return { root: document.body.querySelector(".group-panels") as HTMLElement, opened }
}

const source = () => readFile("src/components/organisms/GroupPanels.svelte", "utf8")

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""

const tile = (root: Element, id: string) => root.querySelector(`button[data-group="${id}"]`)

test("by holder: a section per holder, its head counting limits and cards, then their room", () => {
	const { root } = show("holder")
	const heads = [...root.querySelectorAll(".lsec")]
	expect(heads.map((s) => s.getAttribute("data-section"))).toEqual(["KC", "NT"])
	expect(text(heads[0]?.querySelector("h2"))).toBe("Kamontat 2 limits · 4 cards")
	expect(text(heads[0]?.querySelector(".lsec-sum"))).toBe("฿41,550.00 left of ฿400,000.00 · 90% used")
	expect(text(heads[1]?.querySelector("h2"))).toBe("Nat 1 limit · 0 cards")
	expect(
		[...(heads[0]?.querySelectorAll("button[data-group]") ?? [])].map((b) => b.getAttribute("data-group")),
	).toEqual(["g3", "g1"])
})

test("by status: over limit, getting full, then room to spend", () => {
	const { root } = show("status")
	const heads = [...root.querySelectorAll(".lsec h2")].map((h) => text(h).split(" ")[0])
	expect([...root.querySelectorAll(".lsec")].map((s) => s.getAttribute("data-section"))).toEqual([
		"over",
		"high",
		"within",
	])
	expect(heads).toEqual(["Over", "Getting", "Room"])
})

test("not grouped: one list with no section head", () => {
	const { root } = show("none")
	expect(root.querySelectorAll(".lsec")).toHaveLength(1)
	expect(root.querySelector(".lsec h2")).toBeNull()
	expect(root.querySelectorAll("button[data-group]")).toHaveLength(3)
})

test("a tile: its mark, name (holder) and room, then the bar, its word and the share of the limit", () => {
	const { root } = show()
	const first = tile(root, "g1")
	const mark = first?.querySelector(".gmark")
	expect(mark?.getAttribute("data-g")).toBe("blue")
	expect(mark?.getAttribute("data-p")).toBe("dots")
	expect(mark?.getAttribute("aria-hidden")).toBe("true")
	expect(text(first?.querySelector(".lname"))).toBe("SCB Business (Kamontat)")
	expect(text(first?.querySelector(".lroom"))).toBe("฿61,550.00")
	expect(text(first?.querySelector(".lpct"))).toBe("69% of ฿200,000.00")
	expect(first?.querySelector(".lword")).toBeNull()
	expect(first?.getAttribute("data-g")).toBe("blue")
	expect(first?.getAttribute("data-p")).toBe("dots")
})

test("each card: its use's share in the bar, the chip, id) name and its use", () => {
	const { root } = show()
	const first = tile(root, "g1")
	const segs = [...(first?.querySelectorAll<HTMLElement>(".lbar > span") ?? [])]
	expect(segs.map((s) => s.style.inlineSize)).toEqual(["50%", "19.2%"])
	const lines = [...(first?.querySelectorAll(".lcard") ?? [])]
	expect(lines.map((l) => text(l.querySelector(".lcard-name")))).toEqual([
		"1) Gold Visa",
		"2) Gold Master",
		"3) Gold Amex",
	])
	expect(text(lines[0]?.querySelector(".mini"))).toBe("4821")
	expect(lines[0]?.querySelector(".mini")?.getAttribute("data-g")).toBe("blue")
	expect(lines[0]?.querySelector(".mini")?.getAttribute("data-p")).toBe("dots")
	expect(text(lines[0]?.querySelector(".lcard-use"))).toBe("฿100,000.00")
	expect(text(lines[2]?.querySelector(".lcard-use"))).toBe("—")
	expect(lines[2]?.hasAttribute("data-archived")).toBe(true)
	expect(lines[2]?.querySelector(".lcard-name")?.getAttribute("title")).toBe("Archived")
})

test("getting full and over limit say so beside the bar; over limit turns the room red", () => {
	const { root } = show()
	expect(text(tile(root, "g/2")?.querySelector(".lword"))).toBe("Getting full")
	expect(tile(root, "g/2")?.querySelector(".lword")?.getAttribute("data-level")).toBe("high")
	const over = tile(root, "g3")
	expect(text(over?.querySelector(".lword"))).toBe("Over limit")
	expect(over?.querySelector(".lroom")?.hasAttribute("data-over")).toBe(true)
	expect(over?.querySelector(".lbar")?.getAttribute("data-level")).toBe("over")
	// Past the limit the segments share the whole bar.
	expect(over?.querySelector<HTMLElement>(".lbar > span")?.style.inlineSize).toBe("100%")
})

test("the group open in the panel is marked, and a tap opens a group", () => {
	const { root, opened } = show("holder", panels, "g/2")
	expect(tile(root, "g/2")?.getAttribute("aria-current")).toBe("true")
	expect(tile(root, "g1")?.hasAttribute("aria-current")).toBe(false)
	;(tile(root, "g/2") as HTMLElement).click()
	expect(opened).toEqual(["g/2"])
})

test("no groups says what the page passes", () => {
	const { root } = show("holder", [])
	expect(text(root.querySelector(".empty"))).toBe("No limit groups yet. Add one.")
})

test("a group with no colour wears none; tiles take the soft tint, a 3-across grid from 900px", async () => {
	const { root } = show()
	expect(tile(root, "g/2")?.hasAttribute("data-g")).toBe(false)
	expect(tile(root, "g/2")?.querySelector(".gmark")?.hasAttribute("data-g")).toBe(false)
	const css = await source()
	expect(css).toMatch(/\.ltile\[data-g\][^}]*var\(--g-soft\)/)
	expect(css).toMatch(/grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(var\(--cc-limit-tile-min\),\s*1fr\)\)/)
})

test("a language switch re-renders in place", () => {
	const { root } = show("status")
	setLocale("th")
	flushSync()
	expect(text(root.querySelector('.lsec[data-section="over"] h2'))).toContain(t("limits.section.over"))
	expect(t("limits.section.over")).not.toBe("Over limit")
})
