import type { Card, Purchase, PurchaseList } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import { adoptShopNames } from "#lib/domain/shop-ids"

const card = (id: string, extra: Partial<Card> & Record<string, unknown> = {}): Card =>
	({
		id,
		name: id,
		last4: "0000",
		location: "bkk",
		cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
		archived: false,
		limitGroupId: "g1",
		...extra,
	}) as Card

const purchase = (id: string, cardId: string, merchant?: string): Purchase =>
	({ id, cardId, date: "2026-12-01", amount: 100, note: "", ...(merchant ? { merchant } : {}) }) as Purchase

describe("adoptShopNames", () => {
	test("turns rule shop names into the card's shops, one per name in any case, and points the rules at them", () => {
		const fee = {
			amount: 50_000,
			month: 3,
			waive: {
				match: "any",
				rules: [
					{ goal: "spend", target: 100, shop: "Shell" },
					{ goal: "times", target: 2 },
					{ goal: "times", target: 3, shop: " shell " },
					{ goal: "times", target: 4, shop: "Central" },
				],
			},
		}
		const { cards } = adoptShopNames([card("5", { annualFee: fee } as never)], [], [])
		expect(cards[0]?.shops).toEqual([
			{ id: "s1", name: "Shell" },
			{ id: "s2", name: "Central" },
		])
		expect(cards[0]?.annualFee?.waive?.rules).toEqual([
			{ goal: "spend", target: 100, shopId: "s1" },
			{ goal: "times", target: 2 },
			{ goal: "times", target: 3, shopId: "s1" },
			{ goal: "times", target: 4, shopId: "s2" },
		])
	})

	test("points purchases and list lines at their card's shop by name, adding a shop the rules lacked", () => {
		const c = card("5", { shops: [{ id: "s1", name: "Shell" }] })
		const list = {
			id: "L1",
			date: "2026-12-01",
			status: "draft",
			lines: [
				{ cardId: "5", amount: 100, merchant: "SHELL" },
				{ cardId: "5", amount: 100, merchant: "Lotus" },
				{ cardId: "5", amount: 100 },
			],
		} as unknown as PurchaseList
		const out = adoptShopNames([c], [purchase("p1", "5", "shell"), purchase("p2", "5", "Lotus")], [list])
		expect(out.cards[0]?.shops).toEqual([
			{ id: "s1", name: "Shell" },
			{ id: "s2", name: "Lotus" },
		])
		expect(out.purchases.map((p) => [p.shopId, "merchant" in p])).toEqual([
			["s1", false],
			["s2", false],
		])
		expect(out.lists[0]?.lines.map((l) => l.shopId)).toEqual(["s1", "s2", undefined])
	})

	test("leaves records with no names as they are, the same objects", () => {
		const c = card("5")
		const p = purchase("p1", "5")
		const out = adoptShopNames([c], [p], [])
		expect(out.cards[0]).toBe(c)
		expect(out.purchases[0]).toBe(p)
	})

	test("drops a name on a purchase whose card is not there", () => {
		const out = adoptShopNames([], [purchase("p1", "9", "Shell")], [])
		expect(out.purchases[0]).toEqual({ id: "p1", cardId: "9", date: "2026-12-01", amount: 100, note: "" })
	})
})
