import type { Card, LimitGroup, LocationRecord, OwnerRecord } from "#lib/domain/types"

import { flushSync, mount, unmount } from "svelte"
import { SvelteMap } from "svelte/reactivity"
import { afterEach, describe, expect, test, vi } from "vitest"

import CardForm from "#components/organisms/CardForm.svelte"
import { DEFAULT_OWNERS } from "#lib/domain/owner"
import { setLocale } from "#lib/i18n/index"

/**
 * The card form, as the card's panel shows it for a new card or an edit (RD-24). The tests read
 * what it draws.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	vi.restoreAllMocks()
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const settle = async () => {
	for (let i = 0; i < 3; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const groups: LimitGroup[] = [{ id: "pool", name: "KBank account", limit: 500_000 }]

/** The three seeded places, stored out of name order. */
const places: LocationRecord[] = [
	{ id: "phichit", name: "Phichit", takesPurchases: false },
	{ id: "krabi", name: "Krabi", takesPurchases: true },
	{ id: "bangkok", name: "Bangkok", takesPurchases: false },
]

const stored = (extra: Partial<Card> = {}): Card => ({
	id: "kbank",
	name: "KBank Visa",
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "pool",
	...extra,
})

interface Shown {
	card?: Card | null
	groups?: LimitGroup[]
	locations?: LocationRecord[]
	owners?: OwnerRecord[]
	error?: string
	busy?: boolean
}

/** Mounts the form; `set` changes a prop afterwards, as the page would. */
const show = async (card: Card | null = null, limitGroups = groups, extra: Shown = {}) => {
	setLocale("en")
	document.body.innerHTML = ""
	const values = new SvelteMap<string, unknown>(
		Object.entries({ card, groups: limitGroups, locations: places, error: "", busy: false, ...extra }),
	)
	const saves: Card[] = []
	mounted = mount(CardForm, {
		target: document.body,
		props: {
			get card() {
				return values.get("card") as Card | null
			},
			get groups() {
				return values.get("groups") as LimitGroup[]
			},
			get locations() {
				return values.get("locations") as LocationRecord[]
			},
			get owners() {
				return (values.get("owners") as OwnerRecord[] | undefined) ?? DEFAULT_OWNERS
			},
			get error() {
				return values.get("error") as string
			},
			get busy() {
				return values.get("busy") as boolean
			},
			onsave: (next: Card) => saves.push(next),
		},
	})
	await settle()
	return {
		saves,
		set: async (changes: Shown) => {
			for (const [key, value] of Object.entries(changes)) values.set(key, value)
			await settle()
		},
	}
}

const $ = <T extends Element = HTMLElement>(selector: string) => document.body.querySelector<T>(selector)

const text = () => document.body.textContent ?? ""

const fill = async (name: string, value: string) => {
	const field = $<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)
	if (!field) throw new Error(`no field named ${name}`)
	field.value = value
	field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }))
	await settle()
}

const press = async (selector: string) => {
	const button = $<HTMLButtonElement>(selector)
	if (!button) throw new Error(`no button ${selector}`)
	button.click()
	await settle()
}

const pickLocation = (location: string) => press(`[data-location="${location}"]`)

/** Every field a valid offset-rule card needs, except the limit group. */
const fillCard = async () => {
	await fill("id", "12.3")
	await fill("name", "KBank Visa")
	await fill("last4", "4821")
	await pickLocation("krabi")
	await fill("closeDay", "18")
	await fill("dueOffsetDays", "15")
}

const submit = async () => {
	$("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
	await settle()
}

test("refuses to save a card with no limit group", async () => {
	const { saves } = await show()
	await fillCard()
	await submit()
	expect(saves).toHaveLength(0)
	expect(text()).toContain("limit group")
})

test("carries the chosen limit group in the saved card", async () => {
	const { saves } = await show()
	await fillCard()
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves[0]?.limitGroupId).toBe("pool")
})

test("opens an existing card on its stored group", async () => {
	await show(stored())
	expect($<HTMLSelectElement>('[name="limitGroupId"]')?.value).toBe("pool")
})

test("keeps the chosen limit group in place when the group list reshapes under the open form", async () => {
	const threeGroups: LimitGroup[] = [
		{ id: "a", name: "Group A", limit: 100_000 },
		{ id: "b", name: "Group B", limit: 200_000 },
		{ id: "c", name: "Group C", limit: 300_000 },
	]
	const { set } = await show(null, threeGroups)
	await fill("limitGroupId", "b")

	// A fourth group lands ahead of "b": the browser's own selection must not drift onto it.
	await set({
		groups: [
			threeGroups[0] as LimitGroup,
			{ id: "d", name: "Group D", limit: 400_000 },
			threeGroups[1] as LimitGroup,
			threeGroups[2] as LimitGroup,
		],
	})
	expect($<HTMLSelectElement>('[name="limitGroupId"]')?.value).toBe("b")

	// "b" is deleted outright: back to the placeholder, not whatever sits in its old slot.
	await set({ groups: [threeGroups[0] as LimitGroup, threeGroups[2] as LimitGroup] })
	expect($<HTMLSelectElement>('[name="limitGroupId"]')?.value).toBe("")
})

test("with no group stored, says to add one first and links to Limits instead of a select (RD-27)", async () => {
	await show(null, [])
	expect($('[name="limitGroupId"]')).toBeNull()
	expect($("[data-no-groups]")?.textContent).toContain("Add one first")
	expect($<HTMLAnchorElement>("[data-no-groups] a")?.getAttribute("href")).toBe("/cards/limits")
})

test("the placeholder cannot be picked: the group is required (RD-27)", async () => {
	await show()
	const select = $<HTMLSelectElement>('[name="limitGroupId"]')
	expect(select?.required).toBe(true)
	const placeholder = $<HTMLOptionElement>('[name="limitGroupId"] option[value=""]')
	expect(placeholder?.disabled).toBe(true)
})

test("refuses a new card id outside the card id form (RD-28)", async () => {
	const { saves } = await show()
	await fillCard()
	await fill("limitGroupId", "pool")
	await fill("id", "K1")
	await submit()
	expect(saves).toHaveLength(0)
	expect(text()).toContain("A card id is numbers joined by dots")
})

test("names each group as name (holder) · limit, A to Z by name", async () => {
	await show(null, [
		{ id: "solo", name: "SCB", limit: 100_000_00 },
		{ id: "pool", name: "KBank account", limit: 500_000_00, owner: "NT" },
	])
	const options = [...document.body.querySelectorAll<HTMLOptionElement>('[name="limitGroupId"] option')].slice(1)
	expect(options.map((option) => option.textContent?.trim())).toEqual([
		"KBank account (NT) · ฿500,000.00",
		"SCB (KC) · ฿100,000.00",
	])
})

test("emits a complete card with an offset rule", async () => {
	const { saves } = await show()
	await fillCard()
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves[0]).toEqual({
		id: "12.3",
		name: "KBank Visa",
		last4: "4821",
		location: "krabi",
		supplementary: false,
		cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
		comment: "",
		archived: false,
		limitGroupId: "pool",
	})
})

test("emits a fixed rule when that kind is chosen", async () => {
	const { saves } = await show()
	await press('[data-kind="fixed"]')
	expect($('[data-kind="fixed"]')?.getAttribute("aria-pressed")).toBe("true")
	await fill("id", "7")
	await fill("name", "SCB Mastercard")
	await fill("last4", "1234")
	await fill("closeDay", "18")
	await fill("dueDay", "5")
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves[0]?.cycle).toEqual({ kind: "fixed", closeDay: 18, dueDay: 5 })
})

test("names the account holder from the chosen group, and asks for a holder only for a supplementary card", async () => {
	await show(null, [{ id: "nt", name: "NT pool", limit: 1, owner: "NT" }])
	const account = () => $<HTMLOptionElement>('[name="holder"] option[value="account"]')?.textContent
	expect(account()).toContain("Account holder (KC)")
	await fill("limitGroupId", "nt")
	expect(account()).toContain("Account holder (NT)")

	expect($('[name="owner"]')).toBeNull()
	await fill("holder", "supplementary")
	const options = [...document.body.querySelectorAll<HTMLOptionElement>('[name="owner"] option')].map((o) => o.value)
	expect(options).toEqual(["", "KC", "NT", "RI"])

	await fill("holder", "account")
	expect($('[name="owner"]')).toBeNull()
})

test("names holders by the stored owners, and offers each of them A to Z by name", async () => {
	const owners = [
		{ id: "NT", name: "Nat" },
		{ id: "pim", name: "Pim" },
		{ id: "KC", name: "Kamontat" },
	]
	const { saves } = await show(null, [{ id: "nt", name: "NT pool", limit: 1, owner: "NT" }], { owners })
	await fill("limitGroupId", "nt")
	expect($<HTMLOptionElement>('[name="holder"] option[value="account"]')?.textContent).toContain("Account holder (Nat)")
	expect($<HTMLOptionElement>('[name="limitGroupId"] option[value="nt"]')?.textContent).toContain("NT pool (Nat)")
	await fill("holder", "supplementary")
	const options = [...document.body.querySelectorAll<HTMLOptionElement>('[name="owner"] option')]
	expect(options.map((o) => [o.value, o.textContent?.trim()])).toEqual([
		["", "Choose who holds it"],
		["KC", "Kamontat"],
		["NT", "Nat"],
		["pim", "Pim"],
	])
	await fill("owner", "pim")
	await fill("id", "77")
	await fill("name", "Pim's card")
	await fill("last4", "1234")
	await fill("closeDay", "18")
	await fill("dueOffsetDays", "15")
	$<HTMLFormElement>("form")?.requestSubmit()
	await Promise.resolve()
	expect(saves[0]?.owner).toBe("pim")
})

test("refuses a supplementary card with no holder chosen", async () => {
	const { saves } = await show()
	await fill("holder", "supplementary")
	await fillCard()
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves).toHaveLength(0)
	expect(text()).toContain("Choose who holds this supplementary card.")
})

test("saves the holder of a supplementary card", async () => {
	const { saves } = await show()
	await fill("holder", "supplementary")
	await fillCard()
	await fill("limitGroupId", "pool")
	await fill("owner", "NT")
	await submit()
	expect(saves[0]?.supplementary).toBe(true)
	expect(saves[0]?.owner).toBe("NT")
})

test("a stored group that no longer exists falls back to the placeholder", async () => {
	const { set, saves } = await show(stored())
	await set({ card: stored({ id: "other", limitGroupId: "gone" }) })
	expect($<HTMLSelectElement>('[name="limitGroupId"]')?.value).toBe("")
	// The stale id is not kept behind the blank select: the save asks for a group.
	await submit()
	expect(saves).toHaveLength(0)
	expect(text()).toContain("Choose the limit group this card draws on.")
	// Nor does it come back once a group with that id is listed.
	await set({ groups: [...groups, { id: "gone", name: "Gone", limit: 1 }] })
	expect($<HTMLSelectElement>('[name="limitGroupId"]')?.value).toBe("")
})

test("drops the owner once the card is no longer supplementary", async () => {
	const { saves } = await show(stored({ supplementary: true, owner: "NT" }))
	await fill("holder", "account")
	await submit()
	expect(saves[0]?.supplementary).toBe(false)
	expect(saves[0] && "owner" in saves[0]).toBe(false)
})

test("shows the edited card's supplementary answer and holder, and saves them back untouched", async () => {
	const { saves } = await show(stored({ supplementary: true, owner: "RI" }))
	expect($<HTMLSelectElement>('[name="holder"]')?.value).toBe("supplementary")
	expect($<HTMLSelectElement>('[name="owner"]')?.value).toBe("RI")
	await submit()
	expect(saves[0]?.supplementary).toBe(true)
	expect(saves[0]?.owner).toBe("RI")
})

test("refuses a last4 that is not four digits", async () => {
	const { saves } = await show()
	await fillCard()
	await fill("last4", "48")
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves).toHaveLength(0)
	expect(text()).toContain("four digits")
})

test("re-renders a displayed error in the new language when the locale switches", async () => {
	await show()
	await fillCard()
	await fill("last4", "48")
	await submit()
	expect(text()).toContain("Last 4 must be exactly four digits.")

	setLocale("th")
	await settle()
	expect(text()).toContain("เลข 4 ตัวท้ายต้องเป็นตัวเลขสี่หลัก")
})

/** The message shown under the field named `name`, through its `aria-describedby`. */
const errorOf = (name: string) => {
	const field = $(`[name="${name}"]`)
	const id = field?.getAttribute("aria-describedby")
	return id ? (document.getElementById(id)?.textContent ?? "") : ""
}

test("shows each error under its own field, marks the field invalid, and no message above the form", async () => {
	await show()
	await fill("last4", "48")
	await fill("closeDay", "40")
	await submit()
	expect(errorOf("name")).toBe("Give the card a name.")
	expect(errorOf("last4")).toBe("Last 4 must be exactly four digits.")
	expect(errorOf("closeDay")).toBe("Closing day must be between 1 and 31.")
	expect($('[name="last4"]')?.getAttribute("aria-invalid")).toBe("true")
	expect($('[name="comment"]')?.getAttribute("aria-invalid")).not.toBe("true")
	expect(errorOf("comment")).toBe("")
	// The form opens on its first section: no message sits above the fields.
	expect($("form")?.firstElementChild?.matches("[role=alert]")).toBe(false)
	expect($("form > [role=alert]")).toBeNull()
})

test("scrolls to and focuses the topmost field in error", async () => {
	const scrolled: Element[] = []
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
		scrolled.push(this)
	})
	await show()
	await fill("name", "KBank Visa")
	await fill("id", "12.3")
	await fill("closeDay", "40")
	await submit()
	const last4 = $('[name="last4"]')
	expect(scrolled[0]).toBe(last4)
	expect(document.activeElement).toBe(last4)
})

test("typing in a field clears only that field's error", async () => {
	await show()
	await fill("last4", "48")
	await submit()
	await fill("last4", "4821")
	expect(errorOf("last4")).toBe("")
	expect($('[name="last4"]')?.getAttribute("aria-invalid")).not.toBe("true")
	expect(errorOf("name")).toBe("Give the card a name.")
})

const submitButton = () => $<HTMLButtonElement>('button[type="submit"]')

test("the submit starts enabled, is disabled by a refused save, and comes back once every error is fixed", async () => {
	await show()
	expect(submitButton()?.disabled).toBe(false)
	await fillCard()
	await fill("last4", "48")
	await submit()
	expect(submitButton()?.disabled).toBe(true)
	await fill("last4", "4821")
	// The limit group is still wrong.
	expect(submitButton()?.disabled).toBe(true)
	await fill("limitGroupId", "pool")
	expect(submitButton()?.disabled).toBe(false)
})

test("a field's own error shows while it is typed in, and holds the submit", async () => {
	await show()
	await fill("last4", "48")
	expect(errorOf("last4")).toBe("Last 4 must be exactly four digits.")
	expect(submitButton()?.disabled).toBe(true)
	// Fields not touched yet say nothing until a save.
	expect(errorOf("name")).toBe("")
	await fill("last4", "4821")
	expect(errorOf("last4")).toBe("")
	expect(submitButton()?.disabled).toBe(false)
})

test("choosing a supplementary card leaves its untouched holder quiet until a save", async () => {
	vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {})
	await show(stored())
	await fill("holder", "supplementary")
	expect(errorOf("owner")).toBe("")
	expect(submitButton()?.disabled).toBe(false)
	await submit()
	expect(errorOf("owner")).toBe("Choose who holds this supplementary card.")
})

test("switching the cycle kind clears the due field it leaves", async () => {
	await show()
	await fill("dueOffsetDays", "99")
	expect(errorOf("dueOffsetDays")).not.toBe("")
	await press('[data-kind="fixed"]')
	expect(submitButton()?.disabled).toBe(false)
})

test("with no group stored, the group's error shows on the note", async () => {
	await show(null, [])
	await fillCard()
	await submit()
	expect($("[data-no-groups]")?.parentElement?.textContent).toContain("Choose the limit group this card draws on.")
})

test("shows a four-digit example in the id field", async () => {
	await show()
	expect($<HTMLInputElement>('[name="id"]')?.placeholder).toBe("0001")
})

test("shows the id of a saved card disabled, and saves under it", async () => {
	const { saves } = await show(stored())
	const id = $<HTMLInputElement>('[name="id"]')
	expect(id?.disabled).toBe(true)
	expect(id?.value).toBe("kbank")
	// The page's sub-header says the id can't change; the form does not repeat it.
	expect(text()).not.toContain("Card id can't change")

	await fill("name", "Renamed")
	await submit()
	expect(saves[0]?.id).toBe("kbank")
	expect(saves[0]?.name).toBe("Renamed")
})

const locationButtons = () => [...document.body.querySelectorAll<HTMLButtonElement>(".seg [data-location]")]

test("offers the stored locations as a segmented control, A to Z by name", async () => {
	await show()
	const buttons = locationButtons()
	expect(buttons.map((button) => button.dataset["location"])).toEqual(["bangkok", "krabi", "phichit"])
	expect(buttons.map((button) => button.textContent?.trim())).toEqual(["Bangkok", "Krabi", "Phichit"])
	expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"])
})

test("Kept in lists a custom location and saves its id", async () => {
	const { saves } = await show(null, groups, {
		locations: [...places, { id: "chiang-mai", name: "Chiang Mai", takesPurchases: false }],
	})
	expect(locationButtons().map((b) => b.textContent?.trim())).toEqual(["Bangkok", "Chiang Mai", "Krabi", "Phichit"])

	await fillCard()
	await pickLocation("chiang-mai")
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves[0]?.location).toBe("chiang-mai")
})

test("Kept in follows the language: a seeded name in Thai sorts by its Thai name", async () => {
	await show(null, groups, {
		locations: [...places, { id: "ayutthaya", name: "Ayutthaya", takesPurchases: false }],
	})
	setLocale("th")
	await settle()
	const names = locationButtons().map((b) => b.textContent?.trim())
	expect(names).toEqual([...(names as string[])].sort((a, b) => a.localeCompare(b, "th")))
	expect(names).toContain("กระบี่")
})

test("a new card defaults to the first location A to Z when Bangkok is gone", async () => {
	const { saves } = await show(null, groups, {
		locations: [
			{ id: "krabi", name: "Krabi", takesPurchases: true },
			{ id: "chiang-mai", name: "Chiang Mai", takesPurchases: false },
		],
	})
	expect($('[data-location="chiang-mai"]')?.getAttribute("aria-pressed")).toBe("true")

	await fill("id", "12.3")
	await fill("name", "KBank Visa")
	await fill("last4", "4821")
	await fill("closeDay", "18")
	await fill("dueOffsetDays", "15")
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves[0]?.location).toBe("chiang-mai")
})

test("defaults a new card to Bangkok without the user touching the field", async () => {
	const { saves } = await show()
	await fill("id", "12.3")
	await fill("name", "KBank Visa")
	await fill("last4", "4821")
	await fill("closeDay", "18")
	await fill("dueOffsetDays", "15")
	await fill("limitGroupId", "pool")
	await submit()
	expect(saves[0]?.location).toBe("bangkok")
})

test("shows the edited card's own location pressed", async () => {
	await show(stored({ location: "phichit" }))
	expect($('[data-location="phichit"]')?.getAttribute("aria-pressed")).toBe("true")
})

test("renders its labels and locations in the chosen language", async () => {
	await show()
	expect(text()).toContain("Add card")
	expect(text()).toContain("Bangkok")

	setLocale("th")
	await settle()
	expect(text()).toContain("เพิ่มบัตร")
	expect(text()).toContain("กรุงเทพฯ")
})

test("keeps what was typed when the page hands back a fresh copy of the same card", async () => {
	const { set } = await show(stored())
	await fill("name", "Typed")
	await set({ card: stored() })
	expect($<HTMLInputElement>('[name="name"]')?.value).toBe("Typed")
})

test("a new card has no archive, no delete and no cancel -- the sub-header leaves", async () => {
	await show()
	expect($('[data-action="archive"]')).toBeNull()
	expect($('[data-action="delete-card"]')).toBeNull()
	expect($('[data-action="cancel"]')).toBeNull()
	expect($('button[type="submit"]')?.textContent?.trim()).toBe("Add card")
})

test("editing saves changes, with no Archive or Delete -- they live on the card panel", async () => {
	await show(stored())
	expect($('button[type="submit"]')?.textContent?.trim()).toBe("Save changes")
	expect($('[data-action="archive"]')).toBeNull()
	expect($('[data-action="delete-card"]')).toBeNull()
	expect(text()).not.toContain("Archive card")
	expect(text()).not.toContain("Delete card")
})

test("groups the fields in sections: Card, Where and who, Billing cycle, Annual fee, Comment, then Save", async () => {
	await show(stored())
	const sections = [...document.body.querySelectorAll("form > section")]
	expect(sections.map((section) => section.querySelector("h2")?.textContent?.trim())).toEqual([
		"Card",
		"Where and who",
		"Billing cycle",
		"Annual fee",
		"Comment",
	])
	const names = (section: Element | undefined) =>
		[...(section?.querySelectorAll("[name], [data-location], [data-kind]") ?? [])].map(
			(field) => field.getAttribute("name") ?? (field.hasAttribute("data-location") ? "location" : "kind"),
		)
	expect(names(sections[0])).toEqual(["name", "id", "last4"])
	expect([...new Set(names(sections[1]))]).toEqual(["location", "limitGroupId", "holder"])
	expect([...new Set(names(sections[2]))]).toEqual(["kind", "closeDay", "dueOffsetDays"])
	expect(names(sections[3])).toEqual(["feeOn"])
	expect(names(sections[4])).toEqual(["comment"])
	// Each section is named by its heading.
	for (const section of sections) {
		const id = section.getAttribute("aria-labelledby")
		expect(id && section.querySelector(`#${CSS.escape(id)}`)?.tagName).toBe("H2")
	}
	// The cycle's kinds are a fieldset named by the section's heading, not a div with a role.
	const kinds = sections[2]?.querySelector("fieldset")
	expect(kinds?.querySelector("[data-kind]")).not.toBeNull()
	expect(kinds?.getAttribute("aria-labelledby")).toBe(sections[2]?.getAttribute("aria-labelledby"))
	// Save closes the form, after the last section.
	expect($("form")?.lastElementChild?.querySelector('button[type="submit"]')).not.toBeNull()
})

test("shows the page's reason a write failed, and holds the buttons while busy", async () => {
	await show(stored(), groups, { error: "Could not save the card.", busy: true })
	expect($(".error-banner")?.textContent).toContain("Could not save the card.")
	// The form's banner only says what went wrong: the submit tries again.
	expect($(".error-banner button")).toBeNull()
	expect($<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
})

test("a submit while busy saves nothing", async () => {
	const { saves } = await show(stored(), groups, { busy: true })
	await submit()
	expect(saves).toHaveLength(0)
})

test("Cancel shows only with oncancel, beside the submit, and calls it", async () => {
	await show(stored())
	expect($('[data-action="cancel"]')).toBeNull()
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	let cancelled = 0
	mounted = mount(CardForm, {
		target: document.body,
		props: {
			card: stored(),
			groups,
			locations: places,
			onsave: () => {},
			oncancel: () => {
				cancelled++
			},
		},
	})
	await settle()
	const cancel = $('.actions button[data-action="cancel"]')
	expect(cancel?.getAttribute("type")).toBe("button")
	expect(cancel?.getAttribute("data-variant")).toBe("quiet")
	cancel?.click()
	expect(cancelled).toBe(1)
})

describe("the annual fee section (DD-237)", () => {
	const tick = async (name: string, on = true) => {
		const box = $<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`)
		if (!box) throw new Error(`no checkbox ${name}`)
		if (box.checked !== on) {
			box.checked = on
			box.dispatchEvent(new Event("change", { bubbles: true }))
		}
		await settle()
	}

	const rule = (index: number) => $(`[data-rule="${index}"]`)
	const typeIn = async (index: number, name: string, value: string) => {
		const input = rule(index)?.querySelector<HTMLInputElement>(`[name="${name}"]`)
		if (!input) throw new Error(`no ${name} on rule ${index}`)
		input.value = value
		input.dispatchEvent(new Event("input", { bubbles: true }))
		await settle()
	}
	const addRule = () => press('[data-action="add-rule"]')
	const shopRow = (index: number) => document.body.querySelectorAll("[data-shop]")[index]
	const nameShop = async (index: number, value: string) => {
		const input = shopRow(index)?.querySelector<HTMLInputElement>('[name="shopName"]')
		if (!input) throw new Error(`no shop ${index}`)
		input.value = value
		input.dispatchEvent(new Event("input", { bubbles: true }))
		await settle()
	}
	const addShop = async (name: string) => {
		await press('[data-action="add-shop"]')
		await nameShop(document.body.querySelectorAll("[data-shop]").length - 1, name)
	}
	const pickShop = async (index: number, label: string) => {
		const select = rule(index)?.querySelector<HTMLSelectElement>('[name="ruleShop"]')
		const option = [...(select?.options ?? [])].find((o) => o.textContent?.trim() === label)
		if (!select || !option) throw new Error(`no shop ${label} on rule ${index}`)
		select.value = option.value
		select.dispatchEvent(new Event("change", { bubbles: true }))
		await settle()
	}

	const ready = async () => {
		const shown = await show()
		await fillCard()
		await fill("limitGroupId", "pool")
		await tick("feeOn")
		await fill("feeAmount", "2000")
		await fill("feeMonth", "11")
		return shown
	}

	test("sits after Billing cycle and before Comment, off, with no fee fields", async () => {
		await show()
		const headings = [...document.body.querySelectorAll("section > h2")].map((h) => h.textContent?.trim())
		expect(headings).toEqual(["Card", "Where and who", "Billing cycle", "Annual fee", "Comment"])
		const box = $<HTMLInputElement>('input[type="checkbox"][name="feeOn"]')
		expect(box?.checked).toBe(false)
		expect(box?.closest("label")?.textContent?.trim()).toBe("This card has an annual fee")
		expect($('[name="feeAmount"]')).toBeNull()
		expect($('[name="feeMonth"]')).toBeNull()
	})

	test("a card saved with the toggle off carries no fee", async () => {
		const { saves } = await show()
		await fillCard()
		await fill("limitGroupId", "pool")
		await submit()
		expect(saves[0]).toBeDefined()
		expect(saves[0]?.annualFee).toBeUndefined()
	})

	test("the toggle shows the amount, the bill month and an empty rule list with Add a condition", async () => {
		await show()
		await tick("feeOn")
		expect($('[name="feeAmount"]')?.getAttribute("inputmode")).toBe("decimal")
		const options = [...document.body.querySelectorAll<HTMLOptionElement>('[name="feeMonth"] option')]
		expect(options).toHaveLength(13)
		expect(options[0]?.value).toBe("")
		expect(options[0]?.disabled).toBe(true)
		expect(options[1]?.textContent?.trim()).toBe("January")
		expect(options[12]?.textContent?.trim()).toBe("December")
		expect($("[data-rule]")).toBeNull()
		expect($("[data-match]")).toBeNull()
		expect(text()).toContain("No condition yet, so the fee can't be waived.")
		const add = $('[data-action="add-rule"]')
		expect(add?.getAttribute("data-variant")).toBe("quiet")
		expect(add?.textContent?.trim()).toBe("Add a condition")
	})

	test("a fee with no rule saves as one that can't be waived", async () => {
		const { saves } = await ready()
		await submit()
		expect(saves[0]?.annualFee).toEqual({ amount: 200_000, month: 11 })
	})

	test("a fee with no month is refused", async () => {
		const { saves } = await show()
		await fillCard()
		await fill("limitGroupId", "pool")
		await tick("feeOn")
		await fill("feeAmount", "1500")
		await submit()
		expect(saves).toHaveLength(0)
		expect(text()).toContain("Choose the month the fee is billed in.")
	})

	test("a new rule counts times; Baht switches its field; shop and each-at-least are optional", async () => {
		await ready()
		await addRule()
		const first = rule(0)
		expect(first?.querySelector(".cond-head")?.textContent?.trim()).toBe("Condition 1")
		expect(first?.querySelector('[data-goal="times"]')?.getAttribute("aria-pressed")).toBe("true")
		expect(first?.querySelector("label")?.textContent).toContain("Times a year")
		expect(first?.querySelector('[name="ruleTarget"]')?.getAttribute("inputmode")).toBe("numeric")
		expect(first?.querySelector('[name="ruleShop"]')?.closest("label")?.textContent).toContain("Only at shop")
		const shops = [...(first?.querySelectorAll<HTMLOptionElement>('[name="ruleShop"] option') ?? [])]
		expect(shops.map((o) => [o.value, o.textContent?.trim()])).toEqual([["", "Any shop"]])
		expect(first?.querySelector('[name="ruleMinEach"]')?.closest("label")?.textContent).toContain("Each at least (฿)")
		expect(first?.querySelector('[name="ruleMinEach"]')?.getAttribute("placeholder")).toBe("Any amount")
		await press('[data-rule="0"] [data-goal="spend"]')
		expect(rule(0)?.querySelector('[data-goal="spend"]')?.getAttribute("aria-pressed")).toBe("true")
		expect(rule(0)?.querySelector("label")?.textContent).toContain("Baht a year (฿)")
		expect(rule(0)?.querySelector('[name="ruleTarget"]')?.getAttribute("inputmode")).toBe("decimal")
	})

	test("฿1,000 at shop A, or 10 times at shop B: two rules, Needs any, saved as typed", async () => {
		const { saves } = await ready()
		await addShop(" Shop A ")
		await addShop("Shop B")
		await addRule()
		await press('[data-rule="0"] [data-goal="spend"]')
		await typeIn(0, "ruleTarget", "1,000")
		await pickShop(0, "Shop A")
		expect($("[data-match]")).toBeNull()
		await addRule()
		expect(rule(1)?.querySelector(".cond-head")?.textContent?.trim()).toBe("Condition 2")
		await typeIn(1, "ruleTarget", "10")
		await pickShop(1, "Shop B")
		expect($('[data-match="all"]')?.getAttribute("aria-pressed")).toBe("true")
		await press('[data-match="any"]')
		await submit()
		const [a, b] = saves[0]?.shops ?? []
		expect([a?.name, b?.name]).toEqual(["Shop A", "Shop B"])
		expect(saves[0]?.annualFee).toEqual({
			amount: 200_000,
			month: 11,
			waive: {
				rules: [
					{ goal: "spend", target: 100_000, shopId: a?.id },
					{ goal: "times", target: 10, shopId: b?.id },
				],
				match: "any",
			},
		})
	})

	test("Shops: added and named, offered to each rule, renamed in place; removing one sets its rules to any shop (DD-238)", async () => {
		const { saves } = await ready()
		expect($('[data-action="add-shop"]')?.textContent?.trim()).toBe("Add a shop")
		await addShop("Shell")
		await addShop("Central")
		await addRule()
		await pickShop(0, "Central")
		await nameShop(1, "Central World")
		const labels = [...document.body.querySelectorAll<HTMLOptionElement>('[data-rule="0"] [name="ruleShop"] option')]
		expect(labels.map((o) => o.textContent?.trim())).toEqual(["Any shop", "Shell", "Central World"])
		expect(shopRow(1)?.querySelector('[data-action="remove-shop"]')?.getAttribute("aria-label")).toBe("Remove shop 2")
		await press('[data-shop]:nth-child(2) [data-action="remove-shop"]')
		await typeIn(0, "ruleTarget", "3")
		await submit()
		expect(saves[0]?.shops?.map((shop) => shop.name)).toEqual(["Shell"])
		expect(saves[0]?.annualFee?.waive?.rules).toEqual([{ goal: "times", target: 3 }])
	})

	test("Shops come after the conditions, folded under a summary of their names (DD-238)", async () => {
		await ready()
		const shops = $<HTMLDetailsElement>("details.shops")
		const waive = $("fieldset.waive")
		if (!shops || !waive) throw new Error("no shops or conditions")
		expect(waive.compareDocumentPosition(shops) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
		expect(shops.open).toBe(false)
		const names = () => shops.querySelector(".shops-names")?.textContent?.trim()
		expect(shops.querySelector(".shops-title")?.textContent?.trim()).toBe("Shops")
		expect(names()).toBe("None yet")
		await addShop("Shell")
		await addShop(" Central ")
		expect(names()).toBe("Shell, Central")
		expect(shops.querySelector(".shop-panel > [data-action='add-shop']")).not.toBeNull()
	})

	test("a save refused for a shop's name unfolds the shops", async () => {
		await ready()
		const shops = $<HTMLDetailsElement>("details.shops")
		await press('[data-action="add-shop"]')
		if (shops) shops.open = false
		await settle()
		await submit()
		expect(shops?.open).toBe(true)
	})

	test("a blank or repeated shop name is named on that shop", async () => {
		const { saves } = await ready()
		await addShop("Shell")
		await addShop(" shell ")
		await press('[data-action="add-shop"]')
		await submit()
		expect(saves).toHaveLength(0)
		const messageOf = (index: number) => {
			const input = shopRow(index)?.querySelector('[name="shopName"]')
			expect(input?.getAttribute("aria-invalid")).toBe("true")
			return document.getElementById(input?.getAttribute("aria-describedby") ?? "")?.textContent?.trim()
		}
		expect(shopRow(0)?.querySelector('[name="shopName"]')?.getAttribute("aria-invalid")).toBeNull()
		expect(messageOf(1)).toBe("Another shop already has this name.")
		expect(messageOf(2)).toBe("Name the shop, or remove it.")
	})

	test("5 times at ฿1,000 or more each", async () => {
		const { saves } = await ready()
		await addRule()
		await typeIn(0, "ruleTarget", "5")
		await typeIn(0, "ruleMinEach", "1000")
		await submit()
		expect(saves[0]?.annualFee?.waive).toEqual({
			rules: [{ goal: "times", target: 5, minEach: 100_000 }],
			match: "all",
		})
	})

	test("a bad amount, month or rule field is named on that field, and typing clears it", async () => {
		const { saves } = await show()
		await fillCard()
		await fill("limitGroupId", "pool")
		await tick("feeOn")
		await addRule()
		await typeIn(0, "ruleTarget", "0")
		await typeIn(0, "ruleMinEach", "x")
		await submit()
		expect(saves).toHaveLength(0)
		const onField = (selector: string) => {
			const input = $(selector)
			expect(input?.getAttribute("aria-invalid")).toBe("true")
			return document.getElementById(input?.getAttribute("aria-describedby") ?? "")?.textContent?.trim()
		}
		expect(onField('[name="feeAmount"]')).toBe("The annual fee must be an amount above zero.")
		expect(onField('[name="feeMonth"]')).toBe("Choose the month the fee is billed in.")
		expect(onField('[data-rule="0"] [name="ruleTarget"]')).toBe("Times a year must be a whole number, 1 or more.")
		expect(onField('[data-rule="0"] [name="ruleMinEach"]')).toBe(
			"Each at least must be an amount above zero, or left blank.",
		)
		await typeIn(0, "ruleTarget", "5")
		expect($('[data-rule="0"] [name="ruleTarget"]')?.getAttribute("aria-invalid")).toBeNull()
		expect($('[data-rule="0"] [name="ruleMinEach"]')?.getAttribute("aria-invalid")).toBe("true")
	})

	test("a fee field checks itself as it is typed in and holds Save; switching the fee off lets go", async () => {
		await ready()
		await addRule()
		expect($('[data-rule="0"] [name="ruleTarget"]')?.hasAttribute("aria-invalid")).toBe(false)
		expect(submitButton()?.disabled).toBe(false)
		await fill("feeAmount", "abc")
		expect(errorOf("feeAmount")).toBe("The annual fee must be an amount above zero.")
		expect(submitButton()?.disabled).toBe(true)
		await fill("feeAmount", "2000")
		expect(submitButton()?.disabled).toBe(false)
		await typeIn(0, "ruleTarget", "0")
		expect($('[data-rule="0"] [name="ruleTarget"]')?.getAttribute("aria-invalid")).toBe("true")
		expect(submitButton()?.disabled).toBe(true)
		await tick("feeOn", false)
		expect($("[data-problem]")).toBeNull()
		expect(submitButton()?.disabled).toBe(false)
	})

	test("removing a rule takes it out of the list and the card; the rest renumber", async () => {
		const { saves } = await ready()
		await addRule()
		await typeIn(0, "ruleTarget", "12")
		await addRule()
		await press('[data-rule="1"] [data-goal="spend"]')
		await typeIn(1, "ruleTarget", "50000")
		const remove = rule(0)?.querySelector('[data-action="remove-rule"]')
		expect(remove?.getAttribute("aria-label")).toBe("Remove condition 1")
		expect(remove?.getAttribute("data-variant")).toBe("quiet")
		await press('[data-rule="0"] [data-action="remove-rule"]')
		expect(document.body.querySelectorAll("[data-rule]")).toHaveLength(1)
		expect(rule(0)?.querySelector(".cond-head")?.textContent?.trim()).toBe("Condition 1")
		expect(rule(0)?.querySelector<HTMLInputElement>('[name="ruleTarget"]')?.value).toBe("50000")
		expect($("[data-match]")).toBeNull()
		await submit()
		expect(saves[0]?.annualFee?.waive).toEqual({ rules: [{ goal: "spend", target: 5_000_000 }], match: "all" })
	})

	test("an edit opens on the card's stored fee and rules", async () => {
		await show(
			stored({
				annualFee: {
					amount: 150_000,
					month: 4,
					waive: {
						rules: [
							{ goal: "times", target: 6, minEach: 50_000 },
							{ goal: "spend", target: 100_000, shopId: "s1" },
						],
						match: "all",
					},
				},
				shops: [{ id: "s1", name: "Lazada" }],
			}),
		)
		expect(shopRow(0)?.querySelector<HTMLInputElement>('[name="shopName"]')?.value).toBe("Lazada")
		expect($<HTMLInputElement>('[name="feeOn"]')?.checked).toBe(true)
		expect($<HTMLInputElement>('[name="feeAmount"]')?.value).toBe("1500")
		expect($<HTMLSelectElement>('[name="feeMonth"]')?.value).toBe("4")
		expect(rule(0)?.querySelector<HTMLInputElement>('[name="ruleTarget"]')?.value).toBe("6")
		expect(rule(0)?.querySelector<HTMLInputElement>('[name="ruleMinEach"]')?.value).toBe("500")
		expect(rule(1)?.querySelector('[data-goal="spend"]')?.getAttribute("aria-pressed")).toBe("true")
		const picked = rule(1)?.querySelector<HTMLSelectElement>('[name="ruleShop"]')
		expect(picked?.value).toBe("s1")
		expect(picked?.selectedOptions[0]?.textContent?.trim()).toBe("Lazada")
		expect($('[data-match="all"]')?.getAttribute("aria-pressed")).toBe("true")
	})
})
