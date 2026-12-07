import type { Card, LimitGroup } from "#lib/domain/types"

import { mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import CardIdLabel from "#components/atoms/CardIdLabel.svelte"

/**
 * A card on a purchase list (UI-14): `id) name`, then its holder in a pill. The id is in its own
 * part so the label can let it go when the line is too narrow, and keep the name and the pill.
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
const group: LimitGroup = { id: "g1", name: "Pool", limit: 100_000_00, owner: "RI" }

const show = (props: Record<string, unknown>) => {
	mounted = mount(CardIdLabel, { target: document.body, props: props as never })
	return document.body.querySelector(".card-label") as HTMLElement
}

test("names the card as id) name, then its holder by the stored name in a pill", () => {
	const label = show({ id: "10", card, groups: [group], owners: [{ id: "RI", name: "สมชาย" }] })
	expect(text(label.querySelector(".card-label__fit"))).toBe("10) Krungsri Bangkok")
	expect(text(label.querySelector(".card-label__id"))).toBe("10)")
	expect(text(label.querySelector(".card-label__name"))).toBe("Krungsri Bangkok")
	expect(text(label.querySelector(".card-label__holder"))).toBe("สมชาย")
	expect(label.getAttribute("title")).toBe("10) Krungsri Bangkok (สมชาย)")
})

test("a card with no holder has no pill", () => {
	const label = show({ id: "10", card: { ...card, limitGroupId: "gone" }, groups: [group] })
	expect(label.querySelector(".card-label__holder")).toBeNull()
	expect(label.getAttribute("title")).toBe("10) Krungsri Bangkok")
})

test("a card no longer stored keeps its id and shows a dash", () => {
	const label = show({ id: "5", card: undefined })
	expect(text(label)).toBe("5) —")
})
