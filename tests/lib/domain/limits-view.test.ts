import type { GroupPanel } from "#lib/domain/cards-view"
import type { Card, LimitGroup } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	DEFAULT_LIMITS_VIEW,
	LIMITS_DIRS,
	LIMITS_GROUPS,
	LIMITS_SORTS,
	LIMITS_USED,
	limitLevel,
	limitsResults,
	limitsSections,
	usedBand,
} from "#lib/domain/limits-view"

const group = (id: string, o: Partial<LimitGroup> = {}): LimitGroup => ({
	id,
	name: id,
	limit: 100_000,
	owner: "KC",
	...o,
})

const card = (id: string, limitGroupId: string, name = id): Card => ({
	id,
	name,
	last4: "1234",
	location: "bangkok",
	cycle: { kind: "offset", closeDay: 10, dueOffsetDays: 20 },
	archived: false,
	limitGroupId,
})

const panel = (g: LimitGroup, room: number, usedPct: number, cardIds: string[] = []): GroupPanel => ({
	group: g,
	room,
	limit: g.limit,
	usedPct,
	cardIds,
	cards: [],
	full: usedPct >= 80,
})

const KBANK = group("g1", { name: "KBank", owner: "KC" })
const SCB = group("g2", { name: "SCB", owner: "NT" })
const AMEX = group("g3", { name: "Amex", owner: "RI" })

const PANELS = [panel(AMEX, 90_000, 10, ["5"]), panel(KBANK, 20_000, 80, ["7", "9"]), panel(SCB, 50_000, 50, ["12.3"])]
const CARDS = [card("5", "g3", "Platinum"), card("7", "g1", "Visa"), card("9", "g1", "Titanium"), card("12.3", "g2")]

const names = (panels: GroupPanel[]) => panels.map((p) => p.group.name)

describe("the Limits tab's view", () => {
	test("sorts by name, room or used; room and used run most first", () => {
		expect(LIMITS_SORTS).toEqual(["name", "room", "used"])
		expect(LIMITS_DIRS).toEqual({ name: "asc", room: "desc", used: "desc" })
		expect(DEFAULT_LIMITS_VIEW).toEqual({ q: "", owners: [], used: [], sort: "name", dir: "asc", by: "holder" })
	})
})

describe("limitsResults", () => {
	test("the defaults keep every group, A to Z", () => {
		expect(names(limitsResults(PANELS, CARDS, DEFAULT_LIMITS_VIEW))).toEqual(["Amex", "KBank", "SCB"])
	})

	test("searches a group's name and its cards' names, any case, trimmed", () => {
		expect(names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, q: " kba " }))).toEqual(["KBank"])
		expect(names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, q: "TITAN" }))).toEqual(["KBank"])
		expect(names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, q: "plat" }))).toEqual(["Amex"])
		expect(names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, q: "nothing" }))).toEqual([])
	})

	test("filters by the group's account holder", () => {
		expect(names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, owners: ["NT", "RI"] }))).toEqual([
			"Amex",
			"SCB",
		])
	})

	test("filters by the share of the limit used, any of the bands picked (DD-256)", () => {
		expect(LIMITS_USED).toEqual(["0-20", "20-50", "50-80", "80-100", "over"])
		const over = panel(group("g4", { name: "KTC" }), -5_000, 105)
		const all = [...PANELS, over]
		const pick = (used: (typeof LIMITS_USED)[number][]) =>
			names(limitsResults(all, CARDS, { ...DEFAULT_LIMITS_VIEW, used }))
		expect(pick(["0-20"])).toEqual(["Amex"])
		expect(pick(["50-80"])).toEqual(["SCB"])
		expect(pick(["80-100"])).toEqual(["KBank"])
		expect(pick(["over"])).toEqual(["KTC"])
		expect(pick(["0-20", "over"])).toEqual(["Amex", "KTC"])
		expect(pick([])).toHaveLength(4)
	})

	test("a group's band: by its share used, over once its room is below zero", () => {
		expect(usedBand(panel(KBANK, 1, 0))).toBe("0-20")
		expect(usedBand(panel(KBANK, 1, 19))).toBe("0-20")
		expect(usedBand(panel(KBANK, 1, 20))).toBe("20-50")
		expect(usedBand(panel(KBANK, 1, 49))).toBe("20-50")
		expect(usedBand(panel(KBANK, 1, 50))).toBe("50-80")
		expect(usedBand(panel(KBANK, 1, 79))).toBe("50-80")
		expect(usedBand(panel(KBANK, 0, 80))).toBe("80-100")
		expect(usedBand(panel(KBANK, 0, 100))).toBe("80-100")
		expect(usedBand(panel(KBANK, -1, 100))).toBe("over")
	})

	test("sorts by room or by the share used, either way, ties by name", () => {
		const by = (sort: "room" | "used", dir: "asc" | "desc") =>
			names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, sort, dir }))
		expect(by("room", "desc")).toEqual(["Amex", "SCB", "KBank"])
		expect(by("room", "asc")).toEqual(["KBank", "SCB", "Amex"])
		expect(by("used", "desc")).toEqual(["KBank", "SCB", "Amex"])
		expect(by("used", "asc")).toEqual(["Amex", "SCB", "KBank"])
		const tied = [panel(SCB, 10, 5), panel(KBANK, 10, 5)]
		expect(names(limitsResults(tied, [], { ...DEFAULT_LIMITS_VIEW, sort: "room", dir: "desc" }))).toEqual([
			"KBank",
			"SCB",
		])
		expect(names(limitsResults(PANELS, CARDS, { ...DEFAULT_LIMITS_VIEW, dir: "desc" }))).toEqual([
			"SCB",
			"KBank",
			"Amex",
		])
	})
})

describe("limitsSections (DD-255)", () => {
	const OVER = panel(group("g4", { name: "KTC", owner: "KC" }), -5_000, 105, ["2"])
	const all = [...PANELS, OVER]
	const owners = [
		{ id: "RI", name: "Rin" },
		{ id: "KC", name: "Kamontat" },
		{ id: "NT", name: "Nat" },
	]

	test("the ways to group: holder (the default), status, none", () => {
		expect(LIMITS_GROUPS).toEqual(["holder", "status", "none"])
	})

	test("a panel's level: over below zero room, high from 80%, else within", () => {
		expect(limitLevel(OVER)).toBe("over")
		expect(limitLevel(panel(KBANK, 20_000, 80))).toBe("high")
		expect(limitLevel(panel(SCB, 50_000, 50))).toBe("within")
	})

	test("by holder: a section per holder, A to Z by the owner's name, keeping the panels' order", () => {
		const sections = limitsSections(all, "holder", owners)
		expect(sections.map((s) => s.key)).toEqual(["KC", "NT", "RI"])
		expect(sections[0]?.panels.map((p) => p.group.id)).toEqual(["g1", "g4"])
		expect(sections.every((s) => s.kind === "holder")).toBe(true)
	})

	test("by status: over limit, getting full, then room to spend, empty ones left out", () => {
		const sections = limitsSections(all, "status", owners)
		expect(sections.map((s) => s.key)).toEqual(["over", "high", "within"])
		expect(sections[0]?.panels.map((p) => p.group.id)).toEqual(["g4"])
		expect(limitsSections([PANELS[0] as GroupPanel], "status", owners).map((s) => s.key)).toEqual(["within"])
	})

	test("by none: one section with no head; no panels, no sections", () => {
		expect(limitsSections(all, "none", owners)).toEqual([{ kind: "none", key: "none", panels: all }])
		expect(limitsSections([], "holder", owners)).toEqual([])
	})

	test("each section's totals: limits, cards, room, limit and use", () => {
		const [kc] = limitsSections(all, "holder", owners)
		expect(kc).toMatchObject({ limit: 200_000, room: 15_000, cardCount: 3 })
	})
})
