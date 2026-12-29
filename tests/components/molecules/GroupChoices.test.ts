import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import GroupChoices from "#components/molecules/GroupChoices.svelte"
import { setLocale } from "#lib/i18n/index"

/**
 * The Cards filter sheet's *Limit group* section (DD-257): a chip per group, folded past ten
 * with *Show all N groups* / *Show fewer*, and a find box past fifteen.
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const many = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `g${i + 1}`, label: `Group ${i + 1} (KC)` }))

const show = (options: { value: string; label: string }[], selected: string[] = []) => {
	const toggled: string[] = []
	mounted = mount(GroupChoices, {
		target: document.body,
		props: { legend: "Limit group", options, selected, ontoggle: (id: string) => toggled.push(id) },
	})
	flushSync()
	const root = document.body
	return {
		root,
		toggled,
		chips: () => [...root.querySelectorAll("[data-group]")].map((el) => el.getAttribute("data-group")),
		more: () => root.querySelector("[data-action=more-groups]")?.textContent?.trim(),
		click: (selector: string) => {
			const target = root.querySelector<HTMLElement>(selector)
			if (!target) throw new Error(`no ${selector}`)
			target.click()
			flushSync()
		},
		find: (value: string) => {
			const input = root.querySelector<HTMLInputElement>("input[name=groupq]")
			if (!input) throw new Error("no find box")
			input.value = value
			input.dispatchEvent(new Event("input", { bubbles: true }))
			flushSync()
		},
	}
}

test("ten groups: every chip, no fold and no find", () => {
	const { root, chips, more } = show(many(10))
	expect(root.querySelector("legend")?.textContent).toBe("Limit group")
	expect(chips()).toHaveLength(10)
	expect(more()).toBeUndefined()
	expect(root.querySelector("input[name=groupq]")).toBeNull()
})

test("eleven groups fold to ten with Show all, then Show fewer; still no find", () => {
	const { root, chips, more, click } = show(many(11))
	expect(chips()).toHaveLength(10)
	expect(root.querySelector("input[name=groupq]")).toBeNull()
	expect(more()).toBe("Show all 11 groups")
	click("[data-action=more-groups]")
	expect(chips()).toHaveLength(11)
	expect(more()).toBe("Show fewer")
	click("[data-action=more-groups]")
	expect(chips()).toHaveLength(10)
})

test("a group picked when the sheet opens, or tapped since, stays past the fold", () => {
	const { chips, click, toggled } = show(many(12), ["g12"])
	expect(chips()).toContain("g12")
	click("[data-action=more-groups]")
	click("[data-group=g11]")
	expect(toggled).toEqual(["g11"])
	click("[data-action=more-groups]")
	expect(chips()).toEqual(["g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8", "g9", "g10", "g11", "g12"])
})

test("sixteen groups add a Find a limit group box; a find shows every match and says when none does", () => {
	const { root, chips, more, find } = show(many(16))
	const input = root.querySelector<HTMLInputElement>("input[name=groupq]")
	expect(input?.getAttribute("type")).toBe("search")
	expect(input?.getAttribute("aria-label")).toBe("Find a limit group")
	find("group 1")
	expect(chips()).toEqual(["g1", "g10", "g11", "g12", "g13", "g14", "g15", "g16"])
	expect(more()).toBeUndefined()
	find("zzz")
	expect(chips()).toEqual([])
	expect(root.querySelector(".filter-none")?.textContent).toBe("No limit group matches")
})

test("its words follow the language", () => {
	setLocale("th")
	const { root, more } = show(many(16))
	expect(root.querySelector("input[name=groupq]")?.getAttribute("placeholder")).toBe("ค้นหากลุ่มวงเงิน")
	expect(more()).toBe("แสดงกลุ่มทั้งหมด 16 กลุ่ม")
})
