import type { Repository } from "#lib/storage/repository"

import { mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import ListEntryPage from "#components/organisms/ListEntryPage.svelte"
import ListPanel from "#components/organisms/ListPanel.svelte"
import ListReplyPage from "#components/organisms/ListReplyPage.svelte"
import { InMemoryRepository } from "#lib/storage/repository"
import { RecordPanel } from "#lib/ui/record-panel.svelte"
import { fakeHistory } from "../../lib/ui/fake-history"
import {
	card,
	cleanup,
	click,
	closeCard,
	flatText,
	openCard,
	settle,
	setupPage,
	stored,
	typeField,
} from "./list-support"

/** A line's shop (DD-238): picked on the list, sent, shown to the spender, and kept on its purchase. */
afterEach(cleanup)

/** Card A's annual fee is waived by buying at Central or Lotus; card B names no shop. */
const withShops = async (repo: Repository) => {
	await repo.saveCard(
		card("A", {
			annualFee: {
				amount: 500_00,
				month: 3,
				waive: {
					rules: [
						{ goal: "times" as const, target: 1, shopId: "c" },
						{ goal: "times" as const, target: 1, shopId: "l" },
					],
					match: "any",
				},
			},
			shops: [
				{ id: "c", name: "Central" },
				{ id: "l", name: "Lotus" },
			],
		}),
	)
}

const pickShop = async (cardId: string, id: string, order = 0) => {
	const select = (await openCard(cardId)).querySelectorAll<HTMLSelectElement>('[data-field="merchant"]')[order]
	if (!select) throw new Error(`no shop ${order} for ${cardId}`)
	select.value = id
	select.dispatchEvent(new Event("change", { bubbles: true }))
	await settle()
	await closeCard()
}

const shopsOf = async (cardId: string) =>
	[...(await openCard(cardId)).querySelectorAll<HTMLSelectElement>('[data-field="merchant"]')].map((s) => s.value)

const entryPage = (repo: Repository, mode: "new" | "draft", search: string) =>
	setupPage(ListEntryPage, { repo, search, before: withShops, props: { mode, newId: () => "l1", share: {} } })

const showPanel = async (repo: Repository, id: string) => {
	const panel = new RecordPanel({
		address: fakeHistory(`/transactions/lists?list=${id}`).bar,
		path: "/transactions/lists",
		kinds: ["card", "list"],
	})
	const stop = panel.start()
	const shown = mount(ListPanel, {
		target: document.body,
		props: { panel, open: async () => ({ ok: true as const, repo }), clock: () => new Date("2026-10-31T03:00:00Z") },
	})
	await settle()
	return () => {
		unmount(shown)
		stop()
	}
}

test("a card without shops has no shop box", async () => {
	await entryPage(new InMemoryRepository(), "new", "?cards=A&cards=B")
	expect(await shopsOf("A")).toEqual([""])
	expect(await shopsOf("B")).toEqual([])
})

test("a picked shop is saved on a draft's line, and the draft reopens with it picked", async () => {
	const repo = new InMemoryRepository()
	const entry = await entryPage(repo, "new", "?cards=A&cards=B")
	await pickShop("A", "l")
	await typeField("B", "amount", "50")
	await click(entry.root, "save-draft")
	expect((await stored(repo))[0]?.lines).toEqual([
		{ cardId: "A", amount: 0, shopId: "l" },
		{ cardId: "B", amount: 50_00 },
	])

	await entryPage(repo, "draft", "?list=l1")
	expect(await shopsOf("A")).toEqual(["l"])
	await closeCard()
	await typeField("A", "amount", "120")
	await click(document, "mark-sent")
	expect((await stored(repo))[0]?.lines).toEqual([
		{ cardId: "A", amount: 120_00, shopId: "l" },
		{ cardId: "B", amount: 50_00 },
	])
})

test("a sent line's shop shows on the panel and to the spender, and goes onto its purchase", async () => {
	const repo = new InMemoryRepository()
	const entry = await entryPage(repo, "new", "?cards=A")
	await typeField("A", "amount", "125")
	await typeField("A", "note", "gift")
	await pickShop("A", "c")
	await click(entry.root, "mark-sent")
	expect((await stored(repo))[0]?.lines).toEqual([{ cardId: "A", amount: 125_00, note: "gift", shopId: "c" }])

	// The waiting list's panel names the shop before the note.
	let close = await showPanel(repo, "l1")
	expect([...document.querySelectorAll('.list-lines [data-card="A"] .set-row__sub')].map((el) => flatText(el))).toEqual(
		["at Central", "gift"],
	)
	close()

	// The spender sees where to buy, on the row and in the card's sheet, and the reply keeps it.
	await setupPage(ListReplyPage, { repo, search: "?list=l1", before: withShops })
	expect(flatText(document.querySelector('.lines > .line[data-card="A"] .what small'))).toContain("at Central · gift")
	const sheet = await openCard("A")
	expect(flatText(sheet.querySelector('[data-order="0"] [data-field="merchant"]'))).toBe("at Central")
	sheet.querySelector<HTMLElement>('[data-answer="made"]')?.click()
	await settle()
	await closeCard()
	document.querySelector<HTMLElement>('[data-action="save-reply"]')?.click()
	await settle()
	expect((await repo.listPurchases("A")).map((p) => p.shopId)).toEqual(["c"])

	close = await showPanel(repo, "l1")
	expect(flatText(document.querySelector('.list-lines [data-card="A"]'))).toContain("at Central")
	close()
})
