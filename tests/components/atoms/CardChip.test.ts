import type { Card, LimitGroup } from "#lib/domain/types"

import { mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import CardChip from "#components/atoms/CardChip.svelte"

/**
 * A purchase list's card chip (UI-14): the holder over the last 4, on the group's colour. A card
 * with no holder is just the last 4; a card no longer stored is an empty chip.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""

const card: Card = {
	id: "10",
	name: "Krungsri Bangkok",
	last4: "4412",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
}
const group: LimitGroup = { id: "g1", name: "Pool", limit: 100_000_00, owner: "RI", color: "teal" }

const show = (props: Record<string, unknown>) => {
	mounted = mount(CardChip, { target: document.body, props: props as never })
	return document.body.querySelector(".mini") as HTMLElement
}

test("the holder, by its stored name, over the last 4, on the group's colour", () => {
	const chip = show({ card, groups: [group], owners: [{ id: "RI", name: "Rin" }] })
	expect(chip.getAttribute("data-g")).toBe("teal")
	expect(chip.hasAttribute("data-owner")).toBe(true)
	expect(text(chip.querySelector(".mini__owner"))).toBe("Rin")
	expect(text(chip)).toBe("Rin 4412")
})

test("a card with no holder shows only its last 4", () => {
	const chip = show({ card: { ...card, limitGroupId: "gone" }, groups: [group] })
	expect(chip.hasAttribute("data-owner")).toBe(false)
	expect(chip.querySelector(".mini__owner")).toBeNull()
	expect(text(chip)).toBe("4412")
})

test("a card no longer stored is an empty chip, hidden from a screen reader", () => {
	const chip = show({ card: undefined })
	expect(text(chip)).toBe("")
	expect(chip.getAttribute("aria-hidden")).toBe("true")
})
