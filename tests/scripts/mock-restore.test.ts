import type { MergeOutcome } from "#lib/storage/merge-plan"

import { expect, test } from "vitest"

import { memoryStorage } from "#lib/storage/contract"
import { linkSavedLists } from "#lib/storage/link-saved-lists"
import { planMerge, snapshotOf } from "#lib/storage/merge-plan"
import { migrateLocations } from "#lib/storage/migrate-locations"
import { migrateOwners } from "#lib/storage/migrate-owners"
import { InMemoryRepository } from "#lib/storage/repository"
import { seedLocations } from "#lib/storage/seed-locations"
import { seedOwners } from "#lib/storage/seed-owners"
import { importBackup, onlySeededDefaults, onlySeededOwners, parseAnyBackup } from "#lib/storage/transfer-backup"
import { mergePreview } from "#lib/ui/merge-preview"
import { buildRestoreMocks } from "../../scripts/mock-restore"

/**
 * The restore mocks: `00-here.json` goes into a new browser first, then each other file shows one
 * thing on the restore question. Each is restored here as the sheet does it, so a file never
 * quietly stops showing what its name promises.
 */
const mocks = buildRestoreMocks()
const file = (name: string) => {
	const found = mocks.find((mock) => mock.file === name)
	if (!found) throw new Error(`no ${name}`)
	return found
}

/** A new browser as the app leaves it, with `00-here.json` restored the way the sheet does. */
const browserWithHere = async () => {
	const repo = new InMemoryRepository()
	const storage = memoryStorage()
	await seedLocations(repo, storage)
	await seedOwners(repo, storage)
	expect(onlySeededDefaults(await repo.listLocations())).toBe(true)
	expect(onlySeededOwners(await repo.listOwners())).toBe(true)
	await importBackup(repo, parseAnyBackup(file("00-here.json").text), { overSeeded: true })
	await seedLocations(repo, storage)
	await migrateLocations(repo, storage)
	await seedOwners(repo, storage)
	await migrateOwners(repo)
	await linkSavedLists(repo)
	return repo
}

const planFor = async (name: string) => {
	const repo = await browserWithHere()
	return planMerge(await snapshotOf(repo), parseAnyBackup(file(name).text))
}

const outcomesOf = (plan: Awaited<ReturnType<typeof planFor>>, kind: string) =>
	new Set(plan.changes.filter((change) => change.kind === kind).map((change) => change.outcome))

const ALL: MergeOutcome[] = [
	"added",
	"updated",
	"deleted",
	"keptNewer",
	"inUse",
	"keptDeleted",
	"onlyHere",
	"unchanged",
]

test("every file is named, explained, and in order", () => {
	expect(mocks.map((mock) => mock.file)).toEqual([
		"00-here.json",
		"01-every-outcome.json",
		"02-nothing-changes.json",
		"03-replace-loses-one.json",
		"04-and-more.json",
		"05-not-a-copy.json",
		"06-unknown-version.json",
	])
	for (const mock of mocks) expect(mock.about.length).toBeGreaterThan(0)
})

test("restoring 00-here.json changes nothing a merge of it would see", async () => {
	const plan = await planFor("00-here.json")
	expect(new Set(plan.changes.map((change) => change.outcome))).toEqual(new Set(["unchanged"]))
})

test("01 shows every outcome on cards, and the other kinds each meet several", async () => {
	const plan = await planFor("01-every-outcome.json")
	expect(outcomesOf(plan, "card")).toEqual(new Set(ALL))
	expect(outcomesOf(plan, "purchase")).toEqual(
		new Set(["added", "updated", "deleted", "keptNewer", "keptDeleted", "onlyHere", "unchanged"]),
	)
	expect(outcomesOf(plan, "payment")).toEqual(new Set(["updated", "added"]))
	expect(outcomesOf(plan, "list")).toEqual(new Set(["updated"]))
	expect(outcomesOf(plan, "statementDates")).toEqual(new Set(["unchanged"]))
	expect(outcomesOf(plan, "limitGroup")).toEqual(new Set(["inUse", "unchanged", "updated"]))
	expect(outcomesOf(plan, "location")).toEqual(new Set(["added", "keptNewer", "unchanged"]))
	expect(outcomesOf(plan, "owner")).toEqual(new Set(["added", "deleted", "unchanged"]))
	expect(mergePreview(plan).replaceLoses).toBeGreaterThan(1)
})

test("02 is the same as here: Merge changes nothing and Replace loses nothing", async () => {
	const preview = mergePreview(await planFor("02-nothing-changes.json"))
	expect(preview.nothing).toBe(true)
	expect(preview.replaceLoses).toBe(0)
})

test("03 lacks one purchase here, so Replace would lose exactly one record", async () => {
	const preview = mergePreview(await planFor("03-replace-loses-one.json"))
	expect(preview.replaceLoses).toBe(1)
})

test("04 adds more purchases than a group lists, so the preview says and N more", async () => {
	const preview = mergePreview(await planFor("04-and-more.json"))
	const added = preview.kinds.find((kind) => kind.kind === "purchase")?.groups.find((g) => g.outcome === "added")
	expect(added?.more).toBeGreaterThan(0)
})

test("05 is not a copy and 06 a version the app does not read", () => {
	expect(() => parseAnyBackup(file("05-not-a-copy.json").text)).toThrow(
		expect.objectContaining({ key: "backup.unreadable" }),
	)
	expect(() => parseAnyBackup(file("06-unknown-version.json").text)).toThrow(
		expect.objectContaining({ key: "backup.version" }),
	)
})
