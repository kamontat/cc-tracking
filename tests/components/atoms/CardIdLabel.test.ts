import type { Card, LimitGroup } from "#lib/domain/types"

import { mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import CardIdLabel from "#components/atoms/CardIdLabel.svelte"

/**
 * A card on a purchase list (UI-14): `id) name (owner)`, the id in its own part so the label
 * can let it go when the line is too narrow for the whole of it, and keep the name.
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

test("names the card as id) name (owner), the owner by its stored name", () => {
	const label = show({ id: "10", card, groups: [group], owners: [{ id: "RI", name: "Rin" }] })
	expect(text(label)).toBe("10) Krungsri Bangkok (Rin)")
	expect(text(label.querySelector(".card-label__id"))).toBe("10)")
	expect(text(label.querySelector(".card-label__name"))).toBe("Krungsri Bangkok (Rin)")
	expect(label.getAttribute("title")).toBe("10) Krungsri Bangkok (Rin)")
})

test("a card with no holder is just id) name", () => {
	const label = show({ id: "10", card: { ...card, limitGroupId: "gone" } })
	expect(text(label)).toBe("10) Krungsri Bangkok")
})

test("a card no longer stored keeps its id and shows a dash", () => {
	const label = show({ id: "5", card: undefined })
	expect(text(label)).toBe("5) —")
})
