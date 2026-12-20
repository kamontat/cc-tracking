import type { LimitGroup } from "#lib/domain/types"

import { describe, expect, test } from "vitest"

import { MessageError } from "#lib/i18n/error"
import {
	sampleCard,
	sampleCardPayment,
	sampleLimitGroup,
	sampleLocation,
	sampleOwner,
	samplePurchase,
	samplePurchaseList,
	sampleStatementDates,
} from "#lib/storage/contract"
import { InMemoryRepository } from "#lib/storage/repository"
import { seedLocations } from "#lib/storage/seed-locations"
import { seedOwners } from "#lib/storage/seed-owners"
import {
	BACKUP_VERSION,
	countRecords,
	exportBackup,
	importBackup,
	onlySeededDefaults,
	onlySeededOwners,
	parseAnyBackup,
	replaceWithBackup,
} from "#lib/storage/transfer-backup"

/** A limit group saved before the owner field existed. */
const ownerless = (): LimitGroup => {
	const { owner: _, ...group } = sampleLimitGroup()
	return group
}

const NOW = new Date("2026-10-30T00:00:00.000Z")

const captureThrow = (fn: () => unknown): unknown => {
	try {
		fn()
	} catch (failure) {
		return failure
	}
	throw new Error("expected function to throw")
}

const v3 = (patch: Record<string, unknown> = {}): string =>
	JSON.stringify({
		version: 3,
		exportedAt: NOW.toISOString(),
		limitGroups: [sampleLimitGroup()],
		cards: [sampleCard()],
		purchases: [samplePurchase()],
		payments: [sampleCardPayment()],
		statementDates: [sampleStatementDates()],
		lists: [samplePurchaseList()],
		locations: [sampleLocation()],
		...patch,
	})

const v4 = (patch: Record<string, unknown> = {}): string =>
	JSON.stringify({ ...JSON.parse(v3()), version: 4, owners: [sampleOwner()], ...patch })

const rejects = (text: string, key: string, index?: number): void => {
	const failure = captureThrow(() => parseAnyBackup(text))
	expect(failure).toBeInstanceOf(MessageError)
	const error = failure as MessageError
	expect(error.key).toBe(key as never)
	if (index !== undefined) expect(Reflect.get(error.params ?? {}, "index")).toBe(index)
}

const cycleCard = (cycle: unknown) => v3({ cards: [sampleCard({ cycle: cycle as never })] })

describe("backup version 3", () => {
	test("round trip keeps every record", async () => {
		const repo = new InMemoryRepository()
		await importBackup(repo, parseAnyBackup(v3()))
		const out = await exportBackup(repo, NOW)
		expect(out.version).toBe(BACKUP_VERSION)
		expect(out.exportedAt).toBe(NOW.toISOString())
		expect(out.limitGroups).toEqual([sampleLimitGroup({ color: "blue" })])
		expect(out.cards).toEqual([sampleCard()])
		expect(out.purchases).toEqual([samplePurchase()])
		expect(out.payments).toEqual([sampleCardPayment()])
		expect(out.statementDates).toEqual([sampleStatementDates()])
		expect(out.lists).toEqual([samplePurchaseList()])
		expect(out.locations).toEqual([sampleLocation()])

		const again = new InMemoryRepository()
		await importBackup(again, parseAnyBackup(JSON.stringify(out)))
		expect(await exportBackup(again, NOW)).toEqual(out)
	})

	test("a payment's note survives export and import; a payment without one stays without", async () => {
		const noted = sampleCardPayment({ id: "n1", note: "From savings" })
		const plain = sampleCardPayment({ id: "n2" })
		const repo = new InMemoryRepository()
		await importBackup(repo, parseAnyBackup(v3({ payments: [noted, plain] })))
		const out = await exportBackup(repo, NOW)
		const byId = new Map(out.payments.map((p) => [p.id, p]))
		expect(byId.get("n1")?.note).toBe("From savings")
		expect(byId.get("n2")).toBeDefined()
		expect(byId.get("n2")).not.toHaveProperty("note")
		const again = new InMemoryRepository()
		await importBackup(again, parseAnyBackup(JSON.stringify(out)))
		expect(await exportBackup(again, NOW)).toEqual(out)
	})

	test("notes are trimmed on import, and a blank note is dropped (DC-07)", () => {
		const parsed = parseAnyBackup(
			v3({
				payments: [
					sampleCardPayment({ id: "n1", note: "  From savings  " }),
					sampleCardPayment({ id: "n2", note: "   " }),
				],
				lists: [
					samplePurchaseList({
						lines: [
							{ cardId: "k1", amount: 100, note: " gas " },
							{ cardId: "k1", amount: 200, note: "  " },
						],
					}),
				],
			}),
		)
		const [noted, blank] = parsed.payments
		expect(noted?.note).toBe("From savings")
		expect(blank && "note" in blank).toBe(false)
		const [gas, empty] = parsed.lists[0]?.lines ?? []
		expect(gas?.note).toBe("gas")
		expect(empty && "note" in empty).toBe(false)
	})

	test("export writes the location records as stored, renames and ticks included", async () => {
		const repo = new InMemoryRepository()
		await repo.saveSettings({ purchaseLocations: ["bangkok"] })
		await repo.saveLocation(sampleLocation({ id: "krabi", name: "Ao Nang", takesPurchases: true }))
		await repo.saveLocation(sampleLocation({ id: "bangkok", name: "Bangkok", takesPurchases: false }))
		const out = await exportBackup(repo, NOW)
		expect(out.locations).toEqual(await repo.listLocations())
		expect(out.locations.find((l) => l.id === "krabi")).toEqual({
			id: "krabi",
			name: "Ao Nang",
			takesPurchases: true,
		})
	})

	test("export writes the starting locations, ticked from the settings, while none are stored", async () => {
		const repo = new InMemoryRepository()
		await repo.saveSettings({ purchaseLocations: ["bangkok"] })
		expect((await exportBackup(repo, NOW)).locations).toEqual([
			{ id: "bangkok", name: "Bangkok", takesPurchases: true },
			{ id: "phichit", name: "Phichit", takesPurchases: false },
			{ id: "krabi", name: "Krabi", takesPurchases: false },
		])
	})

	test("a copy of cards with no location records stored still reads back", async () => {
		const repo = new InMemoryRepository()
		await repo.saveLimitGroup(sampleLimitGroup())
		await repo.saveCard(sampleCard({ location: "krabi" }))
		const text = JSON.stringify(await exportBackup(repo, NOW))
		expect(parseAnyBackup(text).cards).toEqual(await repo.listCards())
	})

	test("merge keeps a stored location over the file's record with the same id", async () => {
		const repo = new InMemoryRepository()
		const stored = sampleLocation({
			id: "krabi",
			name: "Ao Nang",
			takesPurchases: true,
		})
		await repo.saveLocation(stored)
		await importBackup(
			repo,
			parseAnyBackup(
				v3({
					locations: [
						sampleLocation({
							id: "krabi",
							name: "Krabi",
							takesPurchases: false,
						}),
					],
				}),
			),
		)
		expect(await repo.listLocations()).toEqual([stored])
	})

	test("only the untouched starting places count as seeded defaults", () => {
		const bangkok = sampleLocation({ id: "bangkok", name: "Bangkok" })
		expect(onlySeededDefaults([])).toBe(true)
		expect(
			onlySeededDefaults([
				bangkok,
				sampleLocation({
					id: "phichit",
					name: "Phichit",
					takesPurchases: false,
				}),
				sampleLocation(),
			]),
		).toBe(true)
		// A rename, or a place of the reader's own, is not a seed any more.
		expect(onlySeededDefaults([bangkok, sampleLocation({ name: "Ao Nang" })])).toBe(false)
		expect(onlySeededDefaults([bangkok, sampleLocation({ id: "chiang-mai" })])).toBe(false)
	})

	test("over only seeded defaults, the file's locations win and an unused default it lacks goes", async () => {
		const repo = new InMemoryRepository()
		await seedLocations(repo, { getItem: () => null, setItem: () => {} })
		const fromFile = [
			sampleLocation({ id: "krabi", name: "Ao Nang", takesPurchases: false }),
			sampleLocation({ id: "phichit", name: "Phichit", takesPurchases: true }),
			sampleLocation({ id: "chiang-mai", name: "Chiang Mai" }),
		]
		await importBackup(repo, parseAnyBackup(v3({ locations: fromFile })), {
			overSeeded: true,
		})
		const stored = await repo.listLocations()
		expect(stored.toSorted((a, b) => a.id.localeCompare(b.id))).toEqual(
			fromFile.toSorted((a, b) => a.id.localeCompare(b.id)),
		)
	})

	test("over only seeded defaults, a default a restored card uses stays", async () => {
		const repo = new InMemoryRepository()
		await seedLocations(repo, { getItem: () => null, setItem: () => {} })
		// The file brings one place, and a card at Bangkok.
		const backup = parseAnyBackup(
			v3({
				cards: [sampleCard({ location: "krabi" })],
				locations: [sampleLocation({ name: "Ao Nang" })],
			}),
		)
		backup.cards.push(sampleCard({ id: "scb", location: "bangkok" }))
		await importBackup(repo, backup, { overSeeded: true })
		expect((await repo.listLocations()).map((r) => [r.id, r.name])).toEqual(
			expect.arrayContaining([
				["krabi", "Ao Nang"],
				["bangkok", "Bangkok"],
			]),
		)
		expect((await repo.listLocations()).map((r) => r.id)).not.toContain("phichit")
	})

	test("over a renamed location, overSeeded keeps merge's keep-local rule", async () => {
		const repo = new InMemoryRepository()
		const stored = sampleLocation({ name: "Ao Nang" })
		await repo.saveLocation(stored)
		await importBackup(repo, parseAnyBackup(v3({ locations: [sampleLocation({ takesPurchases: false })] })), {
			overSeeded: true,
		})
		expect(await repo.listLocations()).toEqual([stored])
	})

	test("merge adds a location only the file has", async () => {
		const repo = new InMemoryRepository()
		await repo.saveLocation(sampleLocation())
		const phuket = sampleLocation({
			id: "phuket",
			name: "Phuket",
			takesPurchases: false,
		})
		await importBackup(repo, parseAnyBackup(v3({ locations: [sampleLocation(), phuket] })))
		expect(await repo.listLocations()).toEqual([sampleLocation(), phuket])
	})

	test("replace takes the file's location records", async () => {
		const repo = new InMemoryRepository()
		await repo.saveLocation(sampleLocation({ id: "krabi", name: "Ao Nang", takesPurchases: true }))
		const fromFile = sampleLocation({
			id: "krabi",
			name: "Krabi",
			takesPurchases: false,
		})
		await replaceWithBackup(repo, parseAnyBackup(v3({ locations: [fromFile] })))
		expect(await repo.listLocations()).toEqual([fromFile])
	})

	test("importing a file leaves settings alone", async () => {
		const repo = new InMemoryRepository()
		await repo.saveSettings({ purchaseLocations: ["bangkok"] })
		await importBackup(
			repo,
			parseAnyBackup(
				v3({
					locations: [
						sampleLocation({ id: "krabi", takesPurchases: true }),
						sampleLocation({ id: "phichit", takesPurchases: true }),
					],
				}),
			),
		)
		expect(await repo.getSettings()).toEqual({
			purchaseLocations: ["bangkok"],
		})
	})

	test("merge deletes no stored payment, a converted part included", async () => {
		const repo = new InMemoryRepository()
		await repo.saveCard(sampleCard())
		await repo.saveCardPayment(sampleCardPayment({ id: "m:k1:2026-09:1", period: "2026-09" }))
		await importBackup(
			repo,
			parseAnyBackup(
				v3({
					payments: [sampleCardPayment({ id: "m:k1:2026-09:0", period: "2026-09" })],
				}),
			),
		)
		const ids = (await repo.listCardPayments("k1")).map((p) => p.id).sort()
		expect(ids).toEqual(["m:k1:2026-09:0", "m:k1:2026-09:1"])
	})

	test("a version 3 card at a location the file does not carry is refused", async () => {
		const text = v3({ cards: [sampleCard({ location: "nowhere" })] })
		rejects(text, "backup.card", 1)
		const error = captureThrow(() => parseAnyBackup(text)) as MessageError
		expect(Reflect.get(error.params ?? {}, "problem")).toBe("backup.problem.unknownLocation")
	})

	const problemOf = (text: string): unknown =>
		Reflect.get((captureThrow(() => parseAnyBackup(text)) as MessageError).params ?? {}, "problem")

	test.each(["5.", ".5", "1..2", "K1", "kbank"])("a card id %j outside the card id form is refused (RD-28)", (id) => {
		const text = v3({ cards: [sampleCard({ id })] })
		rejects(text, "backup.card", 1)
		expect(problemOf(text)).toBe("backup.problem.badCardId")
	})

	test("a card with no limit group is refused, and nothing is written (RD-27)", async () => {
		const { limitGroupId: _, ...loose } = sampleCard()
		const text = v3({ cards: [sampleCard({ id: "2" }), loose] })
		rejects(text, "backup.card", 2)
		expect(problemOf(text)).toBe("backup.problem.missingLimitGroup")
	})

	test("a card naming a limit group not in the file is refused (RD-27)", () => {
		const text = v3({ cards: [sampleCard({ limitGroupId: "gone" })] })
		rejects(text, "backup.card", 1)
		expect(problemOf(text)).toBe("backup.problem.unknownLimitGroup")
	})

	test("a version 3 card may sit at any location the file carries", () => {
		const parsed = parseAnyBackup(
			v3({
				cards: [sampleCard({ location: "chiang-mai" })],
				locations: [sampleLocation({ id: "chiang-mai", name: "Chiang Mai" })],
			}),
		)
		expect(parsed.cards[0]?.location).toBe("chiang-mai")
	})

	test("counts include lists", async () => {
		const repo = new InMemoryRepository()
		await importBackup(repo, parseAnyBackup(v3()))
		expect(await countRecords(repo)).toEqual({
			cards: 1,
			purchases: 1,
			payments: 1,
			limitGroups: 1,
			lists: 1,
		})
	})

	test("a version 1 or 2 file is rejected as unsupported", () => {
		rejects(JSON.stringify({ version: 1 }), "backup.version")
		rejects(v3({ version: 2 }), "backup.version")
		rejects(v3({ version: 7 }), "backup.version")
	})

	test("an unreadable file is rejected", () => {
		rejects("not json", "backup.unreadable")
		rejects(v3({ locations: undefined }), "backup.unreadable")
		// JSON that carries no version at all is not a backup, not one of an unknown version.
		rejects(JSON.stringify({ nbformat: 4, cells: [] }), "backup.unreadable")
		rejects(v3({ version: undefined }), "backup.unreadable")
	})

	const bad: [string, string, string][] = [
		["a zero purchase", v3({ purchases: [samplePurchase({ amount: 0 })] }), "backup.purchase"],
		["a negative purchase", v3({ purchases: [samplePurchase({ amount: -5 })] }), "backup.purchase"],
		["a zero limit", v3({ limitGroups: [sampleLimitGroup({ limit: 0 })] }), "backup.limitGroup"],
		["a zero payment amount", v3({ payments: [sampleCardPayment({ amount: 0 })] }), "backup.cardPayment"],
		["a fractional payment amount", v3({ payments: [sampleCardPayment({ amount: 1.5 })] }), "backup.cardPayment"],
		["a bad payment status", v3({ payments: [sampleCardPayment({ status: "late" as never })] }), "backup.cardPayment"],
		[
			"a payment note that is not text",
			v3({ payments: [sampleCardPayment({ note: 12 as never })] }),
			"backup.cardPayment",
		],
		["a three digit last4", v3({ cards: [sampleCard({ last4: "123" })] }), "backup.card"],
		["a letter in last4", v3({ cards: [sampleCard({ last4: "12a4" })] }), "backup.card"],
		["close day 0", cycleCard({ kind: "offset", closeDay: 0, dueOffsetDays: 15 }), "backup.card"],
		["close day 32", cycleCard({ kind: "fixed", closeDay: 32, dueDay: 5 }), "backup.card"],
		["due day 0", cycleCard({ kind: "fixed", closeDay: 5, dueDay: 0 }), "backup.card"],
		["days until due 61", cycleCard({ kind: "offset", closeDay: 5, dueOffsetDays: 61 }), "backup.card"],
		["days until due 0", cycleCard({ kind: "offset", closeDay: 5, dueOffsetDays: 0 }), "backup.card"],
		[
			"a zero line on a list waiting for the spender",
			v3({
				lists: [
					samplePurchaseList({
						status: "sent",
						sentAt: "2026-10-05T01:00:00.000Z",
						lines: [{ cardId: "k1", amount: 0 }],
					}),
				],
			}),
			"backup.list",
		],
		["a bad list status", v3({ lists: [samplePurchaseList({ status: "done" as never })] }), "backup.list"],
		["a bad location record", v3({ locations: [{ id: "x", name: "X" }] }), "backup.location"],
		[
			"bad statement dates",
			v3({ statementDates: [sampleStatementDates({ dueDate: "nope" })] }),
			"backup.statementDates",
		],
	]
	for (const [name, text, key] of bad) {
		test(`rejects ${name}, naming the record`, () => {
			rejects(text, key, 1)
		})
	}

	const badLines: [string, Record<string, unknown>, string][] = [
		["a zero actual", { actual: 0 }, "backup.problem.badLineActual"],
		["a negative actual", { actual: -100 }, "backup.problem.badLineActual"],
		["a fractional actual", { actual: 1.5 }, "backup.problem.badLineActual"],
		["a text actual", { actual: "100" }, "backup.problem.badLineActual"],
		["a text made", { made: "yes" }, "backup.problem.badLineMade"],
		["a numeric made", { made: 1 }, "backup.problem.badLineMade"],
		["a numeric note", { note: 5 }, "backup.problem.badNote"],
		["a null note", { note: null }, "backup.problem.badNote"],
	]
	for (const [name, patch, problem] of badLines) {
		test(`rejects a list line with ${name}, naming the problem`, () => {
			const text = v3({
				lists: [
					samplePurchaseList({
						lines: [{ cardId: "k1", amount: 1_000, ...patch } as never],
					}),
				],
			})
			rejects(text, "backup.list", 1)
			const error = captureThrow(() => parseAnyBackup(text)) as MessageError
			expect(Reflect.get(error.params ?? {}, "problem")).toBe(problem)
		})
	}

	test("accepts list lines with a positive actual and a boolean made", () => {
		const lines = [
			{ cardId: "k1", amount: 1_000, made: true, actual: 900 },
			{ cardId: "k1", amount: 2_000, made: false, note: "next week" },
			{ cardId: "k1", amount: 3_000, note: "" },
		]
		const parsed = parseAnyBackup(v3({ lists: [samplePurchaseList({ lines })] }))
		// A blank note is accepted, then dropped (DC-07).
		expect(parsed.lists[0]?.lines).toEqual([...lines.slice(0, 2), { cardId: "k1", amount: 3_000 }])
	})

	test("accepts a draft line with no amount yet (0) and nothing below it", () => {
		const lines = [{ cardId: "k1", amount: 0 }]
		expect(parseAnyBackup(v3({ lists: [samplePurchaseList({ lines })] })).lists[0]?.lines).toEqual(lines)
		rejects(v3({ lists: [samplePurchaseList({ lines: [{ cardId: "k1", amount: -1 }] })] }), "backup.list", 1)
	})

	test("the rejection names which record is wrong", () => {
		rejects(
			v3({
				purchases: [samplePurchase(), samplePurchase({ id: "p2", amount: 0 })],
			}),
			"backup.purchase",
			2,
		)
	})

	test("nothing is written when a later record is bad", async () => {
		const repo = new InMemoryRepository()
		const text = v3({
			lists: [samplePurchaseList({ status: "done" as never })],
		})
		expect(() => importBackup(repo, parseAnyBackup(text))).toThrow(MessageError)
		const out = await exportBackup(repo, NOW)
		expect(out.cards).toEqual([])
		expect(await repo.listLocations()).toEqual([])
		expect(out.limitGroups).toEqual([])
	})
})

describe("backup version 4", () => {
	const kc = sampleOwner()
	const pim = sampleOwner({ id: "pim", name: "Pim" })
	const problemOf = (text: string): unknown =>
		Reflect.get((captureThrow(() => parseAnyBackup(text)) as MessageError).params ?? {}, "problem")

	test("export writes the current version with the owner records as stored", async () => {
		const repo = new InMemoryRepository()
		await repo.saveOwner({ id: "KC", name: "Kamontat" })
		await repo.saveOwner(pim)
		const out = await exportBackup(repo, NOW)
		expect(out.version).toBe(BACKUP_VERSION)
		expect(out.owners).toEqual([{ id: "KC", name: "Kamontat" }, pim])
	})

	test("export writes the starting owners while none are stored", async () => {
		expect((await exportBackup(new InMemoryRepository(), NOW)).owners).toEqual([
			{ id: "KC", name: "KC" },
			{ id: "NT", name: "NT" },
			{ id: "RI", name: "RI" },
		])
	})

	test("round trip keeps the owners, and a group and a supplementary card of a new owner", async () => {
		const text = v4({
			owners: [kc, pim],
			limitGroups: [sampleLimitGroup({ owner: "pim" })],
			cards: [sampleCard({ supplementary: true, owner: "KC" })],
		})
		const repo = new InMemoryRepository()
		await importBackup(repo, parseAnyBackup(text))
		const out = await exportBackup(repo, NOW)
		expect(out.owners).toEqual([kc, pim])
		expect(out.limitGroups[0]?.owner).toBe("pim")
		const again = new InMemoryRepository()
		await importBackup(again, parseAnyBackup(JSON.stringify(out)))
		expect(await exportBackup(again, NOW)).toEqual(out)
	})

	test("a version 3 file carries the starting owners", () => {
		const starting = [
			{ id: "KC", name: "KC" },
			{ id: "NT", name: "NT" },
			{ id: "RI", name: "RI" },
		]
		expect(parseAnyBackup(v3()).owners).toEqual(starting)
	})

	test("a version 3 file keeps the closed set of owners (DC-06)", () => {
		const text = v3({ limitGroups: [sampleLimitGroup({ owner: "pim" })] })
		rejects(text, "backup.limitGroup", 1)
		expect(problemOf(text)).toBe("backup.problem.badOwner")
	})

	test("a version 4 file needs its owners", () => {
		rejects(v4({ owners: undefined }), "backup.unreadable")
		rejects(v4({ owners: [{ id: "x" }] }), "backup.owner", 1)
		rejects(v4({ owners: [{ name: "X" }] }), "backup.owner", 1)
	})

	test("a version 4 group must name one of the file's owners", () => {
		const text = v4({ limitGroups: [sampleLimitGroup({ owner: "NT" })] })
		rejects(text, "backup.limitGroup", 1)
		expect(problemOf(text)).toBe("backup.problem.unknownOwner")
		// Absent is a group from before the field: it reads as KC.
		expect(parseAnyBackup(v4({ limitGroups: [ownerless()] })).limitGroups).toHaveLength(1)
	})

	test("a version 4 supplementary card must name one of the file's owners; a stale owner elsewhere is ignored", () => {
		const text = v4({ cards: [sampleCard({ supplementary: true, owner: "NT" })] })
		rejects(text, "backup.card", 1)
		expect(problemOf(text)).toBe("backup.problem.unknownOwner")
		expect(parseAnyBackup(v4({ cards: [sampleCard({ owner: "NT" })] })).cards).toHaveLength(1)
	})

	test("merge keeps a stored owner over the file's record with the same id, and adds the rest", async () => {
		const repo = new InMemoryRepository()
		await repo.saveOwner({ id: "KC", name: "Kamontat" })
		await importBackup(repo, parseAnyBackup(v4({ owners: [kc, pim] })))
		expect(await repo.listOwners()).toEqual([{ id: "KC", name: "Kamontat" }, pim])
	})

	test("only the untouched starting owners count as seeded", () => {
		expect(onlySeededOwners([])).toBe(true)
		expect(onlySeededOwners([kc, sampleOwner({ id: "RI", name: "RI" })])).toBe(true)
		expect(onlySeededOwners([{ id: "KC", name: "Kamontat" }])).toBe(false)
		expect(onlySeededOwners([kc, pim])).toBe(false)
	})

	test("over only seeded owners, the file's owners win and an unused starting owner it lacks goes", async () => {
		const repo = new InMemoryRepository()
		await seedOwners(repo, { getItem: () => null, setItem: () => {} })
		await importBackup(repo, parseAnyBackup(v4({ owners: [{ id: "KC", name: "Kamontat" }, pim] })), {
			overSeeded: true,
		})
		expect(await repo.listOwners()).toEqual([{ id: "KC", name: "Kamontat" }, pim])
	})

	test("replace takes the file's owners", async () => {
		const repo = new InMemoryRepository()
		await repo.saveOwner({ id: "KC", name: "Kamontat" })
		await repo.saveOwner(sampleOwner({ id: "zed", name: "Zed" }))
		await replaceWithBackup(repo, parseAnyBackup(v4({ owners: [kc, pim] })))
		expect(await repo.listOwners()).toEqual([kc, pim])
	})

	test("replace with a version 3 file gives the starting owners", async () => {
		const repo = new InMemoryRepository()
		await repo.saveOwner(pim)
		await replaceWithBackup(repo, parseAnyBackup(v3()))
		expect((await repo.listOwners()).map((o) => o.id)).toEqual(["KC", "NT", "RI"])
	})
})

describe("backup version 5", () => {
	const v5 = (patch: Record<string, unknown> = {}): string =>
		JSON.stringify({ ...JSON.parse(v4()), version: 5, ...patch })
	const problemOf = (text: string): unknown =>
		Reflect.get((captureThrow(() => parseAnyBackup(text)) as MessageError).params ?? {}, "problem")

	test("a purchase's list and a saved line's purchase survive export and import", async () => {
		const repo = new InMemoryRepository()
		const list = samplePurchaseList({
			id: "l1",
			status: "saved",
			lines: [{ cardId: "k1", amount: 1_000, made: true, purchaseId: "l1-0" }],
		})
		const purchase = samplePurchase({ id: "l1-0", listId: "l1" })
		const file = parseAnyBackup(v5({ purchases: [purchase], lists: [list] }))
		await importBackup(repo, file)
		const out = await exportBackup(repo, NOW)
		expect(out.purchases).toEqual([purchase])
		expect(out.lists).toEqual([list])
	})

	test("versions 3, 4 and 5 are read", () => {
		for (const text of [v3(), v4(), v5()]) expect(parseAnyBackup(text).version).toBe(BACKUP_VERSION)
	})

	test("a purchase's list must be text", () => {
		const text = v5({ purchases: [samplePurchase({ listId: 5 as never })] })
		rejects(text, "backup.purchase", 1)
		expect(problemOf(text)).toBe("backup.problem.badListId")
	})

	test("a list line's purchase must be text", () => {
		const text = v5({
			lists: [samplePurchaseList({ lines: [{ cardId: "k1", amount: 1_000, made: true, purchaseId: 3 } as never] })],
		})
		rejects(text, "backup.list", 1)
		expect(problemOf(text)).toBe("backup.problem.badPurchaseId")
	})
})

describe("backup version 6", () => {
	const v6 = (patch: Record<string, unknown> = {}): string =>
		JSON.stringify({ ...JSON.parse(v4()), version: 6, deleted: [], ...patch })
	const problemOf = (text: string): unknown =>
		Reflect.get((captureThrow(() => parseAnyBackup(text)) as MessageError).params ?? {}, "problem")
	const STAMP = "2026-11-01T00:00:00.000Z"

	test("export writes version 6 with the stamps and the tombstones", async () => {
		const repo = new InMemoryRepository({ now: () => new Date(STAMP) })
		await repo.saveLimitGroup(sampleLimitGroup())
		await repo.saveCard(sampleCard())
		await repo.savePurchaseList(samplePurchaseList())
		await repo.deletePurchaseList("l1")
		const out = await exportBackup(repo, NOW)
		expect(out.version).toBe(6)
		expect(out.cards[0]?.updatedAt).toBe(STAMP)
		expect(out.deleted).toEqual([{ kind: "list", key: "l1", deletedAt: STAMP }])
	})

	test("versions 3 to 6 are read, the older ones with no tombstones", () => {
		for (const text of [v3(), v4(), v6()]) {
			const backup = parseAnyBackup(text)
			expect(backup.version).toBe(BACKUP_VERSION)
			expect(backup.deleted).toEqual([])
		}
	})

	test("version 7 is refused, naming 3–6", () => {
		const failure = captureThrow(() => parseAnyBackup(v6({ version: 7 }))) as MessageError
		expect(failure.key).toBe("backup.version")
		expect(failure.params).toMatchObject({ oldest: 3, newest: 6 })
	})

	test("a tombstone and a stamp come through the parse", () => {
		const tombstone = { kind: "purchase", key: "k1:p9", deletedAt: STAMP }
		const backup = parseAnyBackup(v6({ deleted: [tombstone], cards: [sampleCard({ updatedAt: STAMP })] }))
		expect(backup.deleted).toEqual([tombstone])
		expect(backup.cards[0]?.updatedAt).toBe(STAMP)
	})

	test("a stamp on any kind must be a date and time", () => {
		const text = v6({ purchases: [samplePurchase({ updatedAt: "soon" })] })
		rejects(text, "backup.purchase", 1)
		expect(problemOf(text)).toBe("backup.problem.badUpdatedAt")
		rejects(v6({ owners: [{ id: "KC", name: "KC", updatedAt: 5 }] }), "backup.owner", 1)
		rejects(v6({ lists: [samplePurchaseList({ updatedAt: "" })] }), "backup.list", 1)
	})

	test("a tombstone must name a kind, a key and a time", () => {
		const bad = [
			[{ kind: "pet", key: "a", deletedAt: STAMP }, "backup.problem.badKind"],
			[{ kind: "card", key: "", deletedAt: STAMP }, "backup.problem.missingKey"],
			[{ kind: "card", key: "a", deletedAt: "later" }, "backup.problem.badDeletedAt"],
			["card", "backup.problem.notObject"],
		] as const
		for (const [tombstone, problem] of bad) {
			const text = v6({ deleted: [tombstone] })
			rejects(text, "backup.deleted", 1)
			expect(problemOf(text)).toBe(problem)
		}
		rejects(v6({ deleted: "none" }), "backup.unreadable")
	})

	test("replace keeps the file's tombstones", async () => {
		const repo = new InMemoryRepository()
		const tombstone = { kind: "card", key: "gone", deletedAt: STAMP } as const
		await replaceWithBackup(repo, parseAnyBackup(v6({ deleted: [tombstone] })))
		expect(await repo.listDeleted()).toEqual([tombstone])
	})
})
