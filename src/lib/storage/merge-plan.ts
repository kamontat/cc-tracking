import type { RecordKind, Tombstone } from "#lib/domain/types"
import type { Repository, WriteOptions } from "#lib/storage/repository"
import type { Backup } from "#lib/storage/transfer-backup"

import { toGroupColor } from "#lib/domain/group-color"
import { canDeleteOwner } from "#lib/domain/owner"
import { ownerCardId, RECORD_KINDS, type RecordOf, recordKey } from "#lib/domain/record-key"

/** Every record and tombstone on one side of a merge: what is stored here, or what a file holds. */
export type MergeSnapshot = Omit<Backup, "version" | "exportedAt">

/** Where each kind's records sit in a snapshot. */
export const SNAPSHOT_FIELD = {
	owner: "owners",
	location: "locations",
	limitGroup: "limitGroups",
	card: "cards",
	purchase: "purchases",
	payment: "payments",
	statementDates: "statementDates",
	list: "lists",
} as const satisfies Record<RecordKind, keyof MergeSnapshot>

/**
 * What a merge does with one record (DD-235, DD-236):
 * - `added`: only in the file, or the file's copy is newer than its delete here; written.
 * - `updated`: on both sides, differing, the file's copy newer; written over this one.
 * - `deleted`: only here, and the file deleted it after its last change here; deleted.
 * - `keptNewer`: on both sides, differing, this one newer; kept.
 * - `inUse`: the file deleted it, but a record that stays still names it; kept.
 * - `keptDeleted`: deleted here after the file's last change to it; stays deleted.
 * - `onlyHere`: only here, with nothing in the file to delete it; kept.
 * - `unchanged`: the same on both sides, stamps aside.
 */
export type MergeOutcome =
	"added" | "updated" | "deleted" | "keptNewer" | "inUse" | "keptDeleted" | "onlyHere" | "unchanged"

type AnyRecord = RecordOf[RecordKind]

export type MergeChange = {
	kind: RecordKind
	key: string
	outcome: MergeOutcome
	/** The record stored here, when there is one. */
	here?: AnyRecord | undefined
	/** The file's record, when it has one. */
	file?: AnyRecord | undefined
	/** On both sides and differing: the fields that differ, `updatedAt` aside. */
	fields: string[]
}

export type MergePlan = {
	/** One per record on either side, kinds in `RECORD_KINDS` order, then by key. */
	changes: MergeChange[]
	/** The file's tombstones for records that end up gone, kept so a delete travels on. */
	tombstones: Tombstone[]
}

export type MergeOptions = {
	/**
	 * The stored locations are only the untouched starting places (`onlySeededDefaults`) and the
	 * file has some: the file's locations win even with no stamps on either side.
	 */
	overSeededLocations?: boolean
	/** Likewise for the owners (`onlySeededOwners`). */
	overSeededOwners?: boolean
}

/** Every record and tombstone stored now, locations and owners as stored. */
export async function snapshotOf(repo: Repository): Promise<MergeSnapshot> {
	const cards = await repo.listCards()
	const snapshot: MergeSnapshot = {
		limitGroups: await repo.listLimitGroups(),
		cards,
		purchases: [],
		payments: [],
		statementDates: [],
		lists: await repo.listPurchaseLists(),
		locations: await repo.listLocations(),
		owners: await repo.listOwners(),
		deleted: await repo.listDeleted(),
	}
	for (const card of cards) {
		snapshot.purchases.push(...(await repo.listPurchases(card.id)))
		snapshot.payments.push(...(await repo.listCardPayments(card.id)))
		snapshot.statementDates.push(...(await repo.listStatementDates(card.id)))
	}
	return snapshot
}

/** A value as JSON with its keys sorted, so two records compare by content alone. */
const canonical = (value: unknown): string =>
	JSON.stringify(value, (_key, inner: unknown) =>
		inner && typeof inner === "object" && !Array.isArray(inner)
			? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: inner,
	)

/** The fields `here` and `there` differ in, `updatedAt` aside, in the file's field order. */
function differingFields(here: AnyRecord, there: AnyRecord): string[] {
	const a = here as Record<string, unknown>
	const b = there as Record<string, unknown>
	const names = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((name) => name !== "updatedAt")
	return names.filter((name) => canonical(a[name]) !== canonical(b[name]))
}

const time = (stamp: string | undefined): number | undefined => (stamp === undefined ? undefined : Date.parse(stamp))

/**
 * Whether the file's side wins: a stamped side beats an unstamped one; two stamps, the later,
 * the file on a tie; no stamp on either side, the file unless `keepLocal` (DD-235).
 */
function fileWins(here: string | undefined, there: string | undefined, keepLocal = false): boolean {
	const a = time(here)
	const b = time(there)
	if (a === undefined && b === undefined) return !keepLocal
	if (a === undefined) return true
	if (b === undefined) return false
	return b >= a
}

const byKey = <T>(records: T[], kind: RecordKind): Map<string, T> =>
	new Map(records.map((record) => [recordKey(kind, record as RecordOf[typeof kind]), record]))

const tombstonesOf = (tombstones: Tombstone[], kind: RecordKind): Map<string, string> => {
	const times = new Map<string, string>()
	for (const tombstone of tombstones) {
		if (tombstone.kind !== kind) continue
		const known = times.get(tombstone.key)
		if (!known || Date.parse(tombstone.deletedAt) > Date.parse(known)) times.set(tombstone.key, tombstone.deletedAt)
	}
	return times
}

/** A file's group takes the colour stored here when its own is not a valid one. */
function withColour(kind: RecordKind, there: AnyRecord, here: AnyRecord | undefined): AnyRecord {
	if (kind !== "limitGroup") return there
	const group = there as RecordOf["limitGroup"]
	const color = toGroupColor(group.color) ?? (here as RecordOf["limitGroup"] | undefined)?.color
	const { color: _, ...rest } = group
	return color ? { ...rest, color } : rest
}

/** Each kind's outcomes before references are checked. */
function planKind(
	kind: RecordKind,
	here: MergeSnapshot,
	there: MergeSnapshot,
	keepLocal: boolean,
): Map<string, MergeChange> {
	const field = SNAPSHOT_FIELD[kind]
	const ours = byKey(here[field] as AnyRecord[], kind)
	const theirs = byKey(there[field] as AnyRecord[], kind)
	const ourDeletes = tombstonesOf(here.deleted, kind)
	const theirDeletes = tombstonesOf(there.deleted, kind)
	const changes = new Map<string, MergeChange>()
	const keys = [...new Set([...ours.keys(), ...theirs.keys()])].sort()
	for (const key of keys) {
		const mine = ours.get(key)
		const raw = theirs.get(key)
		const file = raw ? withColour(kind, raw, mine) : undefined
		let outcome: MergeOutcome
		let fields: string[] = []
		if (mine && file) {
			fields = differingFields(mine, file)
			outcome =
				fields.length === 0
					? "unchanged"
					: fileWins(mine.updatedAt, file.updatedAt, keepLocal)
						? "updated"
						: "keptNewer"
		} else if (file) {
			const deletedHere = ourDeletes.get(key)
			outcome = deletedHere && !fileWins(deletedHere, file.updatedAt) ? "keptDeleted" : "added"
		} else {
			const deletedThere = theirDeletes.get(key)
			outcome = deletedThere && fileWins(mine?.updatedAt, deletedThere) ? "deleted" : "onlyHere"
		}
		changes.set(key, { kind, key, outcome, here: mine, file, fields })
	}
	return changes
}

/** Whether a change leaves its record stored, and which copy. */
const finalRecord = (change: MergeChange): AnyRecord | undefined => {
	switch (change.outcome) {
		case "added":
		case "updated":
			return change.file
		case "deleted":
		case "keptDeleted":
			return undefined
		default:
			return change.here
	}
}

/**
 * Settles a kind whose records others name: a record the file deleted but something kept still
 * names stays (`inUse`), and one deleted here comes back (`added`) when the file brings in
 * something that names it. So a merge never leaves a reference to nothing.
 */
function settle(changes: Map<string, MergeChange>, inUse: (change: MergeChange) => boolean): void {
	for (const change of changes.values()) {
		if (change.outcome === "deleted" && inUse(change)) change.outcome = "inUse"
		else if (change.outcome === "keptDeleted" && inUse(change)) change.outcome = "added"
	}
}

/**
 * Works out, before anything is written, what merging `there` (a file) into `here` (what is
 * stored) does with every record: the newer side wins (DD-235), deletes travel by tombstone
 * (DD-236), and no delete leaves a reference to nothing. The same plan is shown and written.
 */
export function planMerge(here: MergeSnapshot, there: MergeSnapshot, options: MergeOptions = {}): MergePlan {
	const plans = new Map<RecordKind, Map<string, MergeChange>>()
	for (const kind of RECORD_KINDS) {
		// An old backup must not undo a rename (FR-30): with no stamps, a location or owner here stays.
		const keepLocal =
			(kind === "location" && options.overSeededLocations !== true) ||
			(kind === "owner" && options.overSeededOwners !== true)
		plans.set(kind, planKind(kind, here, there, keepLocal))
	}
	const kept = <K extends RecordKind>(kind: K): RecordOf[K][] =>
		[...(plans.get(kind)?.values() ?? [])].flatMap((change) => {
			const record = finalRecord(change)
			return record ? [record as RecordOf[K]] : []
		})
	const get = (kind: RecordKind) => plans.get(kind) ?? new Map<string, MergeChange>()

	// Cards first: what stays on a card holds it.
	const onCards = new Set<string>()
	for (const kind of ["purchase", "payment", "statementDates"] as const) {
		for (const record of kept(kind)) onCards.add(ownerCardId(kind, record) ?? "")
	}
	for (const list of kept("list")) {
		if (list.status !== "saved") for (const line of list.lines) onCards.add(line.cardId)
	}
	const idOf = (change: MergeChange) => ((change.here ?? change.file) as { id: string }).id
	settle(get("card"), (change) => onCards.has(idOf(change)))

	// Then what the cards that stay name.
	const cards = kept("card")
	settle(get("limitGroup"), (change) => cards.some((card) => card.limitGroupId === idOf(change)))
	settle(get("location"), (change) => cards.some((card) => card.location === idOf(change)))
	const groups = kept("limitGroup")
	settle(get("owner"), (change) => !canDeleteOwner(idOf(change), groups, cards))

	const changes = RECORD_KINDS.flatMap((kind) => [...get(kind).values()])
	const remaining = new Set(changes.filter((change) => finalRecord(change)).map((c) => `${c.kind}|${c.key}`))
	const tombstones = there.deleted.filter((tombstone) => !remaining.has(`${tombstone.kind}|${tombstone.key}`))
	return { changes, tombstones }
}

const RAW: WriteOptions = { raw: true }

/** Writes one record as given. */
async function put(repo: Repository, kind: RecordKind, record: AnyRecord): Promise<void> {
	switch (kind) {
		case "owner":
			return repo.saveOwner(record as RecordOf["owner"], RAW)
		case "location":
			return repo.saveLocation(record as RecordOf["location"], RAW)
		case "limitGroup":
			return repo.saveLimitGroup(record as RecordOf["limitGroup"], RAW)
		case "card":
			return repo.saveCard(record as RecordOf["card"], RAW)
		case "purchase":
			return repo.savePurchase(record as RecordOf["purchase"], RAW)
		case "payment":
			return repo.saveCardPayment(record as RecordOf["payment"], RAW)
		case "statementDates":
			return repo.saveStatementDates(record as RecordOf["statementDates"], RAW)
		case "list":
			return repo.savePurchaseList(record as RecordOf["list"], RAW)
	}
}

/** Deletes one record, leaving no tombstone of this browser's own. */
async function remove(repo: Repository, kind: RecordKind, record: AnyRecord): Promise<void> {
	const owned = record as { id: string; cardId: string; period: string }
	switch (kind) {
		case "owner":
			return repo.deleteOwner(owned.id, RAW)
		case "location":
			return repo.deleteLocation(owned.id, RAW)
		case "limitGroup":
			return repo.deleteLimitGroup(owned.id, RAW)
		case "card":
			return repo.deleteCard(owned.id, RAW)
		case "purchase":
			return repo.deletePurchase(owned.cardId, owned.id, RAW)
		case "payment":
			return repo.deleteCardPayment(owned.cardId, owned.id, RAW)
		case "statementDates":
			return repo.deleteStatementDates(owned.cardId, owned.period, RAW)
		case "list":
			return repo.deletePurchaseList(owned.id, RAW)
	}
}

/**
 * Writes a plan: the added and updated records as the file has them, stamps and all, in the
 * order others name them; then the deletes, in reverse; then the file's tombstones. A failure
 * part-way leaves what was already written.
 */
export async function applyMergePlan(repo: Repository, plan: MergePlan): Promise<void> {
	for (const change of plan.changes) {
		if ((change.outcome === "added" || change.outcome === "updated") && change.file) {
			await put(repo, change.kind, change.file)
		}
	}
	for (const change of plan.changes.toReversed()) {
		if (change.outcome === "deleted" && change.here) await remove(repo, change.kind, change.here)
	}
	for (const tombstone of plan.tombstones) await repo.saveDeleted(tombstone)
}
