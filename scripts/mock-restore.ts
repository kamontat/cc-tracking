import type {
	Card,
	CardPayment,
	LimitGroup,
	LocationRecord,
	OwnerRecord,
	Purchase,
	PurchaseList,
	RecordKind,
	StatementDates,
	Tombstone,
} from "#lib/domain/types"
import type { Backup } from "#lib/storage/transfer-backup"

import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { type RecordOf, recordKey } from "#lib/domain/record-key"
import { BACKUP_VERSION } from "#lib/storage/transfer-backup"

/**
 * Backups for trying every state of the restore question (FR-30, DD-241, DD-248) by hand.
 * `00-here.json` goes into a new browser first (it restores at once); each other file, restored
 * over it, shows one thing: every Merge outcome, nothing to merge, Replace losing one record,
 * a group long enough to end in _and N more_, and the two files the app turns away.
 * `tests/scripts/mock-restore.test.ts` restores each one to hold it to what its name says.
 */
export type RestoreMock = { file: string; about: string; text: string }

/** The older and the newer of two edits: whichever side carries `NEW` wins a merge. */
const OLD = "2026-12-01T09:00:00.000Z"
const NEW = "2026-12-20T09:00:00.000Z"
const EXPORTED = "2026-12-21T09:00:00.000Z"

const owners: OwnerRecord[] = [
	{ id: "KC", name: "Kamontat" },
	{ id: "NT", name: "Nattaya" },
]

const locations: LocationRecord[] = [
	{ id: "bangkok", name: "Bangkok", takesPurchases: false },
	{ id: "krabi", name: "Krabi", takesPurchases: true },
]

const groups: LimitGroup[] = [
	{ id: "g1", name: "KBank account", limit: 150_000_00, owner: "KC", color: "green" },
	{ id: "g2", name: "SCB account", limit: 80_000_00, owner: "KC", color: "purple", updatedAt: OLD },
	{ id: "g3", name: "UOB account", limit: 60_000_00, owner: "KC", color: "orange", updatedAt: OLD },
]

const card = (id: string, name: string, last4: string, limitGroupId: string, more: Partial<Card> = {}): Card => ({
	id,
	name,
	last4,
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	comment: "",
	archived: false,
	limitGroupId,
	...more,
})

/** One card per Merge outcome, each named for what happens to it. */
const cards: Card[] = [
	card("1", "Unchanged KBank Visa", "1111", "g1"),
	card("2", "Updated SCB M", "2222", "g2", { updatedAt: OLD }),
	card("3", "Newer here UOB One", "3333", "g3", { comment: "Edited here last", updatedAt: NEW }),
	card("4", "Only here Citi", "4444", "g1"),
	card("5", "Deleted KTC X", "5555", "g1", { updatedAt: OLD }),
	card("6", "Still in use TTB", "6666", "g1", { updatedAt: OLD }),
]

const purchase = (
	id: string,
	cardId: string,
	date: string,
	amount: number,
	more: Partial<Purchase> = {},
): Purchase => ({
	id,
	cardId,
	date,
	amount,
	note: "",
	...more,
})

const purchases: Purchase[] = [
	purchase("pa", "1", "2026-12-02", 450_00, { note: "Unchanged: Big C" }),
	purchase("pb", "2", "2026-12-03", 1_000_00, { note: "Updated: fuel", updatedAt: OLD }),
	purchase("pc", "1", "2026-12-04", 320_00, { note: "Newer here: Grab", updatedAt: NEW }),
	purchase("pd", "1", "2026-12-05", 99_00, { note: "Deleted: 7-Eleven", updatedAt: OLD }),
	purchase("pf", "4", "2026-12-06", 2_500_00, { note: "Only here: Lazada" }),
	// Keeps card 6 in use when the copy deletes it.
	purchase("p6", "6", "2026-12-07", 780_00, { note: "Only here: keeps card 6" }),
]

const payments: CardPayment[] = [
	{ id: "pay1", cardId: "1", date: "2026-12-28", amount: 5_000_00, status: "planned", updatedAt: OLD },
]

const statementDates: StatementDates[] = [
	{ cardId: "1", period: "2026-11", closeDate: "2026-11-18", dueDate: "2026-12-03" },
]

const lists: PurchaseList[] = [
	{ id: "l1", date: "2026-12-10", status: "draft", lines: [{ cardId: "1", amount: 1_200_00 }], updatedAt: OLD },
]

const tomb = <K extends RecordKind>(kind: K, record: RecordOf[K], deletedAt: string): Tombstone => ({
	kind,
	key: recordKey(kind, record),
	deletedAt,
})

const card7 = card("7", "Stays deleted Krungsri", "7777", "g1", { updatedAt: OLD })
const pg = purchase("pg", "1", "2026-12-08", 150_00, { note: "Stays deleted: coffee", updatedAt: OLD })

/** What the browser holds: card 7 and purchase pg deleted here after the copy last changed them. */
const here: Backup = {
	version: BACKUP_VERSION,
	exportedAt: EXPORTED,
	limitGroups: groups,
	cards,
	purchases,
	payments,
	statementDates,
	lists,
	locations,
	owners,
	deleted: [tomb("card", card7, NEW), tomb("purchase", pg, NEW)],
}

const byId = <T extends { id: string }>(records: T[], id: string): T => {
	const found = records.find((record) => record.id === id)
	if (!found) throw new Error(`no ${id}`)
	return found
}

/** A copy that meets every outcome: one record each, named for it. */
const everyOutcome: Backup = {
	...here,
	owners: [byId(owners, "KC"), { id: "PL", name: "Ploy" }],
	locations: [
		byId(locations, "bangkok"),
		// No stamp on either side: a location here is kept, so an old copy cannot undo a rename.
		{ id: "krabi", name: "Ao Nang", takesPurchases: true },
		{ id: "phichit", name: "Phichit", takesPurchases: true },
	],
	limitGroups: [
		byId(groups, "g1"),
		{ ...byId(groups, "g2"), name: "SCB family account", limit: 90_000_00, updatedAt: NEW },
	],
	cards: [
		byId(cards, "1"),
		{ ...byId(cards, "2"), name: "Updated SCB M Prestige", last4: "2299", location: "bangkok", updatedAt: NEW },
		// The copy moved card 3 off the group it deleted; the newer card here still names g3, so g3 stays.
		{ ...byId(cards, "3"), comment: "Edited in the copy first", limitGroupId: "g1", updatedAt: OLD },
		card7,
		card("8", "Added Aeon Gold", "8888", "g2", { owner: "PL" }),
	],
	purchases: [
		byId(purchases, "pa"),
		{ ...byId(purchases, "pb"), amount: 1_250_00, date: "2026-12-04", updatedAt: NEW },
		{ ...byId(purchases, "pc"), note: "Copy's note: Grab", updatedAt: OLD },
		pg,
		purchase("pe", "8", "2026-12-09", 3_400_00, { note: "Added: HomePro" }),
	],
	payments: [
		{ ...byId(payments, "pay1"), status: "paid", amount: 5_500_00, updatedAt: NEW },
		{ id: "pay2", cardId: "8", date: "2026-12-30", amount: 3_400_00, status: "planned", note: "Added: payday" },
	],
	lists: [{ ...byId(lists, "l1"), lines: [{ cardId: "1", amount: 1_500_00, note: "More this time" }], updatedAt: NEW }],
	deleted: [
		tomb("card", byId(cards, "5"), NEW),
		tomb("card", byId(cards, "6"), NEW),
		tomb("limitGroup", byId(groups, "g3"), NEW),
		tomb("purchase", byId(purchases, "pd"), NEW),
		tomb("owner", byId(owners, "NT"), NEW),
	],
}

/** The copy lacks purchase pf, the only record Replace would lose. */
const losesOne: Backup = { ...here, purchases: purchases.filter((record) => record.id !== "pf") }

/** Sixty new purchases on card 1: more than a group lists. */
const andMore: Backup = {
	...here,
	purchases: [
		...purchases,
		...Array.from({ length: 60 }, (_, i) =>
			purchase(`many${i + 1}`, "1", `2026-11-${String((i % 28) + 1).padStart(2, "0")}`, (i + 1) * 10_00, {
				note: `Bulk purchase ${i + 1}`,
			}),
		),
	],
}

const json = (value: unknown) => `${JSON.stringify(value, null, "\t")}\n`

export function buildRestoreMocks(): RestoreMock[] {
	return [
		{
			file: "00-here.json",
			about: "Restore first, into a new browser (or after Delete all data): it goes in at once, no question.",
			text: json(here),
		},
		{
			file: "01-every-outcome.json",
			about:
				"Every Merge outcome: Cards shows all eight groups (each card named for its outcome); purchases, payments, lists, limit groups, locations and owners show several. Replace loses the only-here, newer-here and in-use records.",
			text: json(everyOutcome),
		},
		{
			file: "02-nothing-changes.json",
			about: "The same as 00: Merge says Nothing changes; Replace shows no loss line.",
			text: json(here),
		},
		{
			file: "03-replace-loses-one.json",
			about: "Lacks one purchase here: Replace says 1 record (the singular line) will be lost.",
			text: json(losesOne),
		},
		{
			file: "04-and-more.json",
			about: "Adds 60 purchases: the Purchases row lists 50 under Added and ends with and 10 more.",
			text: json(andMore),
		},
		{
			file: "05-not-a-copy.json",
			about: "Not JSON: the sheet says it could not restore that copy.",
			text: "{ this is not a backup\n",
		},
		{
			file: "06-unknown-version.json",
			about: "A version the app does not read: the sheet names the versions it reads.",
			text: json({ ...here, version: 99 }),
		},
	]
}

if (import.meta.main) {
	const index = process.argv.indexOf("--out")
	const out = index >= 0 ? (process.argv[index + 1] ?? "") : "cc-tracking-restore-mocks"
	await mkdir(out, { recursive: true })
	const mocks = buildRestoreMocks()
	for (const mock of mocks) await writeFile(join(out, mock.file), mock.text)
	const readme = [
		"# Restore mocks",
		"",
		"Restore 00-here.json into a new browser first (Settings > Delete all data, then Restore), then restore any other file over it and look at the question. Cancel leaves 00 in place for the next file; after a Merge or Replace, delete all data and restore 00 again.",
		"",
		...mocks.map((mock) => `- **${mock.file}**: ${mock.about}`),
		"",
	].join("\n")
	await writeFile(join(out, "README.md"), readme)
	console.log(`${out}/: ${mocks.length} files and README.md`)
}
