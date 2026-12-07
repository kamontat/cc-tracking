import type { Card } from "#lib/domain/types"

import { mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import CardIdLabel from "#components/atoms/CardIdLabel.svelte"

/**
 * A card on a purchase list (UI-14): `id) name`, the id in its own part so the label can let it
 * go when the line is too narrow for the whole of it, and keep the name. The holder is on the
 * chip (`CardChip`).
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

const show = (props: Record<string, unknown>) => {
	mounted = mount(CardIdLabel, { target: document.body, props: props as never })
	return document.body.querySelector(".card-label") as HTMLElement
}

test("names the card as id) name, the id and the name apart", () => {
	const label = show({ id: "10", card })
	expect(text(label)).toBe("10) Krungsri Bangkok")
	expect(text(label.querySelector(".card-label__id"))).toBe("10)")
	expect(text(label.querySelector(".card-label__name"))).toBe("Krungsri Bangkok")
	expect(label.getAttribute("title")).toBe("10) Krungsri Bangkok")
})

test("a card no longer stored keeps its id and shows a dash", () => {
	const label = show({ id: "5", card: undefined })
	expect(text(label)).toBe("5) —")
})
