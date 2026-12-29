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
import { planMerge, planRestore } from "#lib/storage/merge-plan"
import { PREVIEW_ITEM_LIMIT, previewTab, restorePreview } from "#lib/ui/restore-preview"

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
const file = (patch: Partial<MergeSnapshot> = {}): Backup => ({ version: 9, exportedAt: T2, ...base(patch) })

/** Each purchase in a preview as its action, label and reason. */
const purchases = (preview: ReturnType<typeof restorePreview>) =>
	preview.kinds
		.find((kind) => kind.kind === "purchase")
		?.items.map((item) => [item.action, item.label, item.reason ?? null, item.warning ?? null])

/** Here: one purchase only here, one newer here, one the copy deletes, one deleted here later. */
const scene = () => {
	const here = base({
		purchases: [
			samplePurchase({ id: "only" }),
			samplePurchase({ id: "newer", note: "mine", updatedAt: T2 }),
			samplePurchase({ id: "gone", updatedAt: T1 }),
		],
		deleted: [{ kind: "purchase", key: "k1:back", deletedAt: T2 }],
	})
	const there = file({
		purchases: [
			samplePurchase({ id: "newer", note: "theirs", updatedAt: T1 }),
			samplePurchase({ id: "back", amount: 7_700, updatedAt: T1 }),
			samplePurchase({ id: "new", amount: 5_500 }),
		],
		deleted: [{ kind: "purchase", key: "k1:gone", deletedAt: T2 }],
	})
	return planMerge(here, there)
}

afterEach(() => resetLocale())

describe("restorePreview", () => {
	test("Merge sorts every record into add, update, delete, keep or same, with why", () => {
		setLocale("en")
		const preview = restorePreview(scene(), "merge")
		expect(purchases(preview)).toEqual([
			["add", "05 Sep 2026 · ฿55.00 · KBank Visa", null, null],
			["delete", "05 Sep 2026 · ฿100.00 · KBank Visa", "Deleted in the copy", null],
			["keep", "05 Sep 2026 · ฿77.00 · KBank Visa", "Deleted here more recently, so it stays deleted", null],
			["keep", "05 Sep 2026 · ฿100.00 · KBank Visa", "Changed here more recently", null],
			["keep", "05 Sep 2026 · ฿100.00 · KBank Visa", "Only here", null],
		])
		expect(preview.counts).toEqual({ add: 1, update: 0, archive: 0, delete: 1, keep: 3, same: 4 })
	})

	test("Replace adds, updates or deletes the same records, warning where a newer change here is lost", () => {
		setLocale("en")
		const preview = restorePreview(scene(), "replace")
		expect(purchases(preview)).toEqual([
			["add", "05 Sep 2026 · ฿77.00 · KBank Visa", "Deleted here; the copy brings it back", null],
			["add", "05 Sep 2026 · ฿55.00 · KBank Visa", null, null],
			["update", "05 Sep 2026 · ฿100.00 · KBank Visa", null, "Changed here more recently: that change is lost"],
			["delete", "05 Sep 2026 · ฿100.00 · KBank Visa", "Deleted in the copy", null],
			["delete", "05 Sep 2026 · ฿100.00 · KBank Visa", "Only here", null],
		])
		expect(preview.counts.keep).toBe(0)
		expect(preview.deletes).toBe(2)
		expect(preview.overwrites).toBe(1)
	})

	test("a record kept newer here shows both sides; Replace shows what it becomes", () => {
		setLocale("en")
		const plan = planMerge(
			base({ cards: [sampleCard({ name: "Mine", updatedAt: T2 })] }),
			file({ cards: [sampleCard({ name: "Theirs", updatedAt: T1 })] }),
		)
		const card = (strategy: "merge" | "replace") =>
			restorePreview(plan, strategy).kinds.find((kind) => kind.kind === "card")?.items[0]
		expect(card("merge")?.diffs).toEqual(["Name: Mine here, Theirs in the copy"])
		expect(card("replace")?.diffs).toEqual(["Name: Mine → Theirs"])
	})

	test("an update lists each changed field, ids as names and ticks as yes or no", () => {
		setLocale("en")
		const there = file({
			locations: [sampleLocation(), sampleLocation({ id: "far", name: "Far away", takesPurchases: false })],
			cards: [sampleCard({ location: "far", archived: true, updatedAt: T2 })],
		})
		const card = restorePreview(planMerge(base(), there), "merge").kinds.find((kind) => kind.kind === "card")
		expect(card?.items[0]?.action).toBe("update")
		expect(card?.items[0]?.diffs).toEqual(["Location: Krabi → Far away", "Archived: No → Yes"])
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
		const preview = restorePreview(planMerge(here, there), "merge")
		expect(preview.kinds.find((kind) => kind.kind === "card")?.items[0]?.diffs).toEqual([
			"Annual fee: — → ฿500.00 · March · 1 waive condition",
			"Shops: — → Central",
		])
		expect(preview.kinds.find((kind) => kind.kind === "purchase")?.items[0]?.diffs).toEqual(["Shop: — → Central"])
	})

	test("a location renamed here with no stamps is kept as it is here", () => {
		setLocale("en")
		const plan = planMerge(
			base({ locations: [sampleLocation({ name: "Ao Nang" })] }),
			file({ locations: [sampleLocation()] }),
		)
		const location = restorePreview(plan, "merge").kinds.find((kind) => kind.kind === "location")?.items[0]
		expect(location?.action).toBe("keep")
		expect(location?.reason).toBe("Kept as it is here: an older copy can't undo a rename")
		// Replace takes the copy's name, but no newer stamp here is lost.
		const replaced = restorePreview(plan, "replace").kinds.find((kind) => kind.kind === "location")?.items[0]
		expect(replaced?.action).toBe("update")
		expect(replaced?.warning).toBeUndefined()
	})

	test("the same on both sides is nothing to do", () => {
		setLocale("en")
		const preview = restorePreview(planMerge(base(), file()), "merge")
		expect(preview.nothing).toBe(true)
		expect(preview.counts).toEqual({ add: 0, update: 0, archive: 0, delete: 0, keep: 0, same: 4 })
	})

	test("Replace over records only here deletes them all", () => {
		setLocale("en")
		const here = base({ payments: [sampleCardPayment()] })
		const preview = restorePreview(planMerge(here, file()), "replace")
		expect(preview.nothing).toBe(false)
		expect(preview.deletes).toBe(1)
	})

	test("a card the copy deleted but records here use is archived, saying why (DD-253)", () => {
		setLocale("en")
		const here = base({ purchases: [samplePurchase({ updatedAt: T2 })] })
		const there = file({ cards: [], deleted: [{ kind: "card", key: "k1", deletedAt: T2 }] })
		const preview = restorePreview(planMerge(here, there), "merge")
		const card = preview.kinds.find((kind) => kind.kind === "card")?.items[0]
		expect(card?.action).toBe("archive")
		expect(card?.reason).toBe("Deleted in the copy, but records here use it, so it is archived instead")
		expect(preview.counts.archive).toBe(1)
		expect(preview.nothing).toBe(false)
	})

	test("Replace over cards archives a card only here that records use, and deletes the rest only here", () => {
		setLocale("en")
		const here = base({
			cards: [sampleCard(), sampleCard({ id: "k2", name: "Spare" })],
			purchases: [samplePurchase({ cardId: "k2" })],
		})
		const plan = planRestore(here, file(), { scope: { kinds: ["cards"] }, strategy: "replace" })
		const cards = restorePreview(plan, "replace").kinds.find((kind) => kind.kind === "card")?.items
		expect(cards?.map((item) => [item.action, item.reason ?? null])).toEqual([
			["archive", "Not in the copy, but records here use it, so it is archived instead"],
			["same", null],
		])
	})

	test("Replace over a scope says a record only here is only here", () => {
		setLocale("en")
		const here = base({ payments: [sampleCardPayment()] })
		const plan = planRestore(here, file(), { scope: { kinds: ["payments"] }, strategy: "replace" })
		const item = restorePreview(plan, "replace").kinds.find((kind) => kind.kind === "payment")?.items[0]
		expect([item?.action, item?.reason]).toEqual(["delete", "Only here"])
	})

	test("reads in Thai", () => {
		setLocale("th")
		const preview = restorePreview(planMerge(base(), file({ purchases: [samplePurchase()] })), "merge")
		expect(preview.kinds.find((kind) => kind.kind === "purchase")?.title).toBe("รายการซื้อ")
	})
})

describe("previewTab", () => {
	test("All shows each kind with something to do, records the same left out", () => {
		setLocale("en")
		const kinds = previewTab(restorePreview(scene(), "merge"), "all")
		expect(kinds.map((kind) => [kind.kind, kind.count])).toEqual([["purchase", 5]])
	})

	test("an action's tab shows only its records, by kind", () => {
		setLocale("en")
		const kinds = previewTab(restorePreview(scene(), "replace"), "delete")
		expect(kinds.map((kind) => [kind.kind, kind.count, kind.items.map((item) => item.action)])).toEqual([
			["purchase", 2, ["delete", "delete"]],
		])
	})

	test("Same lists the records the same on both sides", () => {
		setLocale("en")
		const kinds = previewTab(restorePreview(planMerge(base(), file()), "merge"), "same")
		expect(kinds.map((kind) => kind.kind)).toEqual(["card", "limitGroup", "location", "owner"])
	})

	test("a long kind stops at the limit and counts the rest", () => {
		setLocale("en")
		const many = Array.from({ length: PREVIEW_ITEM_LIMIT + 3 }, (_, i) => samplePurchase({ id: `p${i}` }))
		const [purchases] = previewTab(restorePreview(planMerge(base(), file({ purchases: many })), "merge"), "add")
		expect(purchases?.items).toHaveLength(PREVIEW_ITEM_LIMIT)
		expect(purchases?.more).toBe(3)
		expect(purchases?.count).toBe(PREVIEW_ITEM_LIMIT + 3)
	})
})
