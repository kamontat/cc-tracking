import type { MergeSnapshot } from "#lib/storage/merge-plan"
import type { Backup } from "#lib/storage/transfer-backup"

import { afterEach, describe, expect, test } from "vitest"

import { resetLocale, setLocale } from "#lib/i18n/index"
import {
	sampleCard,
	sampleCardPayment,
	sampleLimitGroup,
	sampleLocation,
	sampleOwner,
	samplePurchase,
} from "#lib/storage/contract"
import { planMerge } from "#lib/storage/merge-plan"
import { mergePreview, PREVIEW_ITEM_LIMIT } from "#lib/ui/merge-preview"

const T1 = "2026-11-01T00:00:00.000Z"
const T2 = "2026-11-02T00:00:00.000Z"

const base = (patch: Partial<MergeSnapshot> = {}): MergeSnapshot => ({
	limitGroups: [sampleLimitGroup({ color: "blue" })],
	cards: [sampleCard()],
	purchases: [],
	payments: [],
	statementDates: [],
	lists: [],
	locations: [sampleLocation()],
	owners: [sampleOwner()],
	deleted: [],
	...patch,
})
const file = (patch: Partial<MergeSnapshot> = {}): Backup => ({ version: 8, exportedAt: T2, ...base(patch) })

afterEach(() => resetLocale())

describe("mergePreview", () => {
	test("sums what Merge does across kinds, unchanged aside", () => {
		setLocale("en")
		const here = base({ purchases: [samplePurchase({ id: "old", updatedAt: T1 })] })
		const there = file({
			purchases: [samplePurchase({ id: "new" })],
			deleted: [{ kind: "purchase", key: "k1:old", deletedAt: T2 }],
		})
		const preview = mergePreview(planMerge(here, there))
		expect(preview.total).toBe("1 added · 1 deleted")
		expect(preview.nothing).toBe(false)
	})

	test("a kind's row names its counts and lists its records by outcome", () => {
		setLocale("en")
		const here = base({ purchases: [samplePurchase({ updatedAt: T1 })] })
		const there = file({ purchases: [samplePurchase({ amount: 25_000, note: "gas", updatedAt: T2 })] })
		const purchases = mergePreview(planMerge(here, there)).kinds.find((kind) => kind.kind === "purchase")
		expect(purchases?.title).toBe("Purchases")
		expect(purchases?.summary).toBe("1 updated")
		expect(purchases?.groups).toEqual([
			{
				outcome: "updated",
				heading: "Updated from the copy",
				items: [
					{
						key: "k1:p1",
						label: "05 Sep 2026 · ฿100.00 · KBank Visa",
						diffs: ["Amount: ฿100.00 → ฿250.00", "Note: fuel → gas"],
					},
				],
				more: 0,
			},
		])
	})

	test("a record kept newer here shows both sides", () => {
		setLocale("en")
		const here = base({ cards: [sampleCard({ name: "Mine", updatedAt: T2 })] })
		const there = file({ cards: [sampleCard({ name: "Theirs", updatedAt: T1 })] })
		const cards = mergePreview(planMerge(here, there)).kinds.find((kind) => kind.kind === "card")
		expect(cards?.groups[0]?.items[0]).toEqual({
			key: "k1",
			label: "Mine ·4821",
			diffs: ["Name: Mine here, Theirs in the copy"],
		})
	})

	test("ids show as names, and true or false as yes or no", () => {
		setLocale("en")
		const there = file({
			locations: [sampleLocation(), sampleLocation({ id: "far", name: "Far away", takesPurchases: false })],
			cards: [sampleCard({ location: "far", archived: true, updatedAt: T2 })],
		})
		const cards = mergePreview(planMerge(base(), there)).kinds.find((kind) => kind.kind === "card")
		expect(cards?.groups[0]?.items[0]?.diffs).toEqual(["Location: Krabi → Far away", "Archived: No → Yes"])
	})

	test("an annual fee reads as its amount and month, and a shop by its name", () => {
		setLocale("en")
		const here = base({ purchases: [samplePurchase({ updatedAt: T1 })] })
		const there = file({
			cards: [
				sampleCard({
					annualFee: { amount: 50_000, month: 3, waive: { match: "any", rules: [{ goal: "times", target: 10 }] } },
					shops: [{ id: "s1", name: "Central" }],
					updatedAt: T2,
				}),
			],
			purchases: [samplePurchase({ shopId: "s1", updatedAt: T2 })],
		})
		const preview = mergePreview(planMerge(here, there))
		expect(preview.kinds.find((kind) => kind.kind === "card")?.groups[0]?.items[0]?.diffs).toEqual([
			"Annual fee: — → ฿500.00 · March · 1 waive condition",
			"Shops: — → Central",
		])
		expect(preview.kinds.find((kind) => kind.kind === "purchase")?.groups[0]?.items[0]?.diffs).toEqual([
			"Shop: — → Central",
		])
	})

	test("a kind with nothing but unchanged records says so", () => {
		setLocale("en")
		const preview = mergePreview(planMerge(base(), file()))
		expect(preview.nothing).toBe(true)
		expect(preview.kinds.find((kind) => kind.kind === "card")?.summary).toBe("1 unchanged")
	})

	test("a long list stops at the limit and counts the rest", () => {
		setLocale("en")
		const many = Array.from({ length: PREVIEW_ITEM_LIMIT + 3 }, (_, i) => samplePurchase({ id: `p${i}` }))
		const purchases = mergePreview(planMerge(base(), file({ purchases: many }))).kinds.find(
			(kind) => kind.kind === "purchase",
		)
		expect(purchases?.groups[0]?.items).toHaveLength(PREVIEW_ITEM_LIMIT)
		expect(purchases?.groups[0]?.more).toBe(3)
	})

	test("Replace would lose what is only here or newer here", () => {
		setLocale("en")
		const here = base({
			purchases: [samplePurchase({ id: "mine" })],
			payments: [sampleCardPayment({ amount: 1, updatedAt: T2 })],
		})
		const there = file({ payments: [sampleCardPayment({ updatedAt: T1 })] })
		expect(mergePreview(planMerge(here, there)).replaceLoses).toBe(2)
	})

	test("reads in Thai", () => {
		setLocale("th")
		const preview = mergePreview(planMerge(base(), file({ purchases: [samplePurchase()] })))
		expect(preview.kinds.find((kind) => kind.kind === "purchase")?.title).toBe("รายการซื้อ")
	})
})
