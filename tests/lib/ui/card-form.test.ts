import type { Card, LimitGroup, LocationRecord } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import {
	blankRule,
	blankShop,
	type CardDraft,
	cardFieldError,
	draftOf,
	type FeeDraft,
	keptIn,
	type RuleDraft,
	readCardDraft,
} from "#lib/ui/card-form"

const groups: LimitGroup[] = [{ id: "pool", name: "KBank account", limit: 500_000 }]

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

/** A valid new card's draft, offset rule, in Krabi, on the pool. */
const valid = (extra: Partial<CardDraft> = {}): CardDraft => ({
	...draftOf(null),
	text: {
		id: "12.3",
		name: "KBank Visa",
		last4: "4821",
		closeDay: "18",
		dueOffsetDays: "15",
		dueDay: "",
		comment: "",
	},
	location: "krabi",
	groupId: "pool",
	...extra,
})

test("a new card's draft is blank, on the offset rule", () => {
	const draft = draftOf(null)
	expect(draft.text.name).toBe("")
	expect(draft.kind).toBe("offset")
	expect(draft.groupId).toBe("")
	expect(draft.location).toBe("")
})

test("a stored card's draft fills every field from it", () => {
	const draft = draftOf(stored({ supplementary: true, owner: "RI", comment: "hi" }))
	expect(draft.text).toEqual({
		id: "kbank",
		name: "KBank Visa",
		last4: "4821",
		closeDay: "18",
		dueOffsetDays: "15",
		dueDay: "",
		comment: "hi",
	})
	expect(draft).toMatchObject({ location: "krabi", groupId: "pool", kind: "offset", supplementary: true, owner: "RI" })
})

test("kept in: the place picked, else Bangkok while stored, else the first A to Z", () => {
	expect(keptIn("phichit", places)).toBe("phichit")
	expect(keptIn("", places)).toBe("bangkok")
	expect(keptIn("", [])).toBe("bangkok")
	expect(
		keptIn("", [
			{ id: "krabi", name: "Krabi", takesPurchases: true },
			{ id: "chiang-mai", name: "Chiang Mai", takesPurchases: false },
		]),
	).toBe("chiang-mai")
})

test("reads a complete card with an offset rule", () => {
	expect(readCardDraft(valid(), null, groups, places)).toEqual({
		ok: true,
		card: {
			id: "12.3",
			name: "KBank Visa",
			last4: "4821",
			location: "krabi",
			supplementary: false,
			cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
			comment: "",
			archived: false,
			limitGroupId: "pool",
		},
	})
})

test("reads a fixed rule when that kind is chosen", () => {
	const draft = valid({ kind: "fixed" })
	draft.text.dueDay = "5"
	const read = readCardDraft(draft, null, groups, places)
	expect(read.ok && read.card.cycle).toEqual({ kind: "fixed", closeDay: 18, dueDay: 5 })
})

test.each([
	["id", { id: " " }, "form.error.id"],
	["name", { name: "" }, "form.error.name"],
	["last4", { last4: "48" }, "form.error.last4"],
	["closeDay", { closeDay: "32" }, "form.error.closeDay"],
	["dueOffsetDays", { dueOffsetDays: "61" }, "form.error.dueOffsetDays"],
] as const)("refuses a bad %s", (_, text, key) => {
	const draft = valid()
	draft.text = { ...draft.text, ...text }
	expect(readCardDraft(draft, null, groups, places)).toEqual({ ok: false, errors: { [_]: key } })
})

test.each(["5.", ".5", "1..2", "K1", "kbank"])("refuses a new card id %j outside the card id form (RD-28)", (id) => {
	const draft = valid()
	draft.text.id = id
	expect(readCardDraft(draft, null, groups, places)).toEqual({ ok: false, errors: { id: "form.error.idFormat" } })
})

test("names every field that is wrong, keyed by input name, in the form's order top to bottom", () => {
	const draft = valid({ groupId: "", supplementary: true })
	draft.text = { ...draft.text, id: "", name: "", last4: "1", closeDay: "0", dueOffsetDays: "" }
	const read = readCardDraft(draft, null, groups, places)
	expect(read).toEqual({
		ok: false,
		errors: {
			name: "form.error.name",
			id: "form.error.id",
			last4: "form.error.last4",
			limitGroupId: "form.error.limitGroup",
			owner: "form.error.owner",
			closeDay: "form.error.closeDay",
			dueOffsetDays: "form.error.dueOffsetDays",
		},
	})
	expect(!read.ok && Object.keys(read.errors)).toEqual([
		"name",
		"id",
		"last4",
		"limitGroupId",
		"owner",
		"closeDay",
		"dueOffsetDays",
	])
})

test("a new card id is read trimmed, then checked", () => {
	const draft = valid()
	draft.text.id = " k1.2 "
	const read = readCardDraft(draft, null, groups, places)
	expect(read.ok && read.card.id).toBe("k1.2")
})

test("refuses a bad due day on the fixed rule", () => {
	const draft = valid({ kind: "fixed" })
	draft.text.dueDay = "0"
	expect(readCardDraft(draft, null, groups, places)).toEqual({ ok: false, errors: { dueDay: "form.error.dueDay" } })
})

test("refuses a card with no limit group, or one no longer stored", () => {
	expect(readCardDraft(valid({ groupId: "" }), null, groups, places)).toEqual({
		ok: false,
		errors: { limitGroupId: "form.error.limitGroup" },
	})
	expect(readCardDraft(valid({ groupId: "gone" }), null, groups, places)).toEqual({
		ok: false,
		errors: { limitGroupId: "form.error.limitGroup" },
	})
})

test("a supplementary card needs its holder, and a primary one drops it", () => {
	expect(readCardDraft(valid({ supplementary: true }), null, groups, places)).toEqual({
		ok: false,
		errors: { owner: "form.error.owner" },
	})
	const supplementary = readCardDraft(valid({ supplementary: true, owner: "NT" }), null, groups, places)
	expect(supplementary.ok && supplementary.card.owner).toBe("NT")
	const primary = readCardDraft(valid({ owner: "NT" }), null, groups, places)
	expect(primary.ok && "owner" in primary.card).toBe(false)
})

test("an edited card keeps its id and archived flag, whatever is typed in the id", () => {
	const draft = valid()
	draft.text.id = "other"
	const read = readCardDraft(draft, stored({ archived: true }), groups, places)
	expect(read.ok && read.card.id).toBe("kbank")
	expect(read.ok && read.card.archived).toBe(true)
})

test("a new card with no place picked is kept in the default place", () => {
	const read = readCardDraft(valid({ location: "" }), null, groups, places)
	expect(read.ok && read.card.location).toBe("bangkok")
})

test("checks one field on its own, as the form does while typing", () => {
	const draft = valid({ supplementary: true })
	draft.text = { ...draft.text, last4: "48", closeDay: "18" }
	expect(cardFieldError("last4", draft, null, groups)).toBe("form.error.last4")
	expect(cardFieldError("closeDay", draft, null, groups)).toBeNull()
	expect(cardFieldError("owner", draft, null, groups)).toBe("form.error.owner")
	expect(cardFieldError("limitGroupId", valid({ groupId: "gone" }), null, groups)).toBe("form.error.limitGroup")
	// A due field the chosen kind does not use is never wrong.
	expect(cardFieldError("dueDay", valid(), null, groups)).toBeNull()
	// An edited card's id is kept, so it is never wrong.
	expect(cardFieldError("id", valid({ text: { ...valid().text, id: "" } }), stored(), groups)).toBeNull()
})

describe("annual fee (DD-237)", () => {
	const fee = (extra: Partial<FeeDraft> = {}): FeeDraft => ({
		...draftOf(null).fee,
		on: true,
		amount: "500",
		month: "3",
		...extra,
	})
	const rule = (extra: Partial<RuleDraft> = {}): RuleDraft => ({ ...blankRule(), ...extra })
	const read = (extra: Partial<FeeDraft>) => readCardDraft(valid({ fee: fee(extra) }), null, groups, places)

	test("a new card has no fee and no rule, all to be met", () => {
		expect(draftOf(null).fee).toEqual({ on: false, amount: "", month: "", shops: [], rules: [], match: "all" })
	})

	test("a blank rule counts times, with no shop and no minimum", () => {
		expect(blankRule()).toEqual({ goal: "times", target: "", shopId: "", minEach: "" })
	})

	test("a new shop gets an id no other shop of the card has, and no name yet", () => {
		const shop = blankShop()
		expect(shop.name).toBe("")
		expect(shop.id).not.toBe(blankShop().id)
	})

	test("a stored fee fills the draft, a rule per rule", () => {
		const draft = draftOf(
			stored({
				annualFee: {
					amount: 50_000,
					month: 3,
					waive: {
						rules: [
							{ goal: "spend", target: 100_000, shopId: "s1" },
							{ goal: "times", target: 5, minEach: 100_000 },
						],
						match: "any",
					},
				},
				shops: [{ id: "s1", name: "Central" }],
			}),
		)
		expect(draft.fee).toEqual({
			on: true,
			amount: "500",
			month: "3",
			shops: [{ id: "s1", name: "Central" }],
			rules: [
				{ goal: "spend", target: "1000", shopId: "s1", minEach: "" },
				{ goal: "times", target: "5", shopId: "", minEach: "1000" },
			],
			match: "any",
		})
	})

	test("with the fee off, the card is saved without one", () => {
		const result = readCardDraft(
			valid({ fee: fee({ on: false, rules: [rule({ target: "x" })] }) }),
			null,
			groups,
			places,
		)
		expect(result.ok && "annualFee" in result.card).toBe(false)
	})

	test("a fee with no rule can't be waived", () => {
		const result = read({})
		expect(result.ok && result.card.annualFee).toEqual({ amount: 50_000, month: 3 })
	})

	test("keeps a card's shops while the fee is off, so purchases at them still show them", () => {
		const shops = [{ id: "s1", name: "Central" }]
		const result = readCardDraft(valid({ fee: fee({ on: false, shops }) }), null, groups, places)
		expect(result.ok && result.card.shops).toEqual(shops)
	})

	test("reads the shops trimmed, in order; a card with none has no list", () => {
		const result = read({
			shops: [
				{ id: "a", name: " Shop A " },
				{ id: "b", name: "Shop B" },
			],
		})
		expect(result.ok && result.card.shops).toEqual([
			{ id: "a", name: "Shop A" },
			{ id: "b", name: "Shop B" },
		])
		const none = read({})
		expect(none.ok && "shops" in none.card).toBe(false)
	})

	test("reads every rule: the goal and target, a listed shop and a minimum, each only when given", () => {
		const result = read({
			shops: [
				{ id: "a", name: "Shop A" },
				{ id: "b", name: "Shop B" },
			],
			rules: [
				rule({ goal: "spend", target: "1,000", shopId: "a" }),
				rule({ goal: "times", target: "10", shopId: "b" }),
				rule({ goal: "spend", target: "10000" }),
				rule({ goal: "times", target: "5", minEach: "1000", shopId: "gone" }),
			],
			match: "any",
		})
		expect(result.ok && result.card.annualFee).toEqual({
			amount: 50_000,
			month: 3,
			waive: {
				rules: [
					{ goal: "spend", target: 100_000, shopId: "a" },
					{ goal: "times", target: 10, shopId: "b" },
					{ goal: "spend", target: 1_000_000 },
					{ goal: "times", target: 5, minEach: 100_000 },
				],
				match: "any",
			},
		})
	})

	test.each([
		[{ amount: "" }, { feeAmount: "form.error.feeAmount" }],
		[{ amount: "0" }, { feeAmount: "form.error.feeAmount" }],
		[{ month: "" }, { feeMonth: "form.error.feeMonth" }],
		[{ month: "13" }, { feeMonth: "form.error.feeMonth" }],
		[{ rules: [rule({ target: "0" })] }, { "ruleTarget.0": "form.error.feeTimes" }],
		[{ rules: [rule({ target: "1.5" })] }, { "ruleTarget.0": "form.error.feeTimes" }],
		[
			{ rules: [rule({ target: "2" }), rule({ goal: "spend", target: "abc" })] },
			{ "ruleTarget.1": "form.error.feeSpend" },
		],
		[{ rules: [rule({ target: "3", minEach: "0" })] }, { "ruleMinEach.0": "form.error.feeMinEach" }],
		[{ shops: [{ id: "a", name: "  " }] }, { "shopName.0": "form.error.shopName" }],
		[
			{
				shops: [
					{ id: "a", name: "Shell" },
					{ id: "b", name: " shell" },
				],
			},
			{ "shopName.1": "form.error.shopSame" },
		],
		[
			{ amount: "", month: "", rules: [rule({ target: "", minEach: "x" })] },
			{
				feeAmount: "form.error.feeAmount",
				feeMonth: "form.error.feeMonth",
				"ruleTarget.0": "form.error.feeTimes",
				"ruleMinEach.0": "form.error.feeMinEach",
			},
		],
	] satisfies [Partial<FeeDraft>, Record<string, string>][])(
		"refuses %j, naming every wrong field",
		(extra, errors) => {
			expect(read(extra)).toEqual({ ok: false, errors })
		},
	)
})
