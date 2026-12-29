import type { DataScope } from "#lib/domain/data-scope"
import type { RecordKind, Tombstone } from "#lib/domain/types"
import type { Repository, WriteOptions } from "#lib/storage/repository"
import type { Backup } from "#lib/storage/transfer-backup"

import { inScope } from "#lib/domain/data-scope"
import { toGroupColor, toGroupPattern } from "#lib/domain/group-color"
import { isBuiltInLocation } from "#lib/domain/locations"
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
 * What a merge does with one record (DD-239, DD-240):
 * - `added`: only in the file, or the file's copy is newer than its delete here; written.
 * - `updated`: on both sides, differing, the file's copy newer; written over this one.
 * - `deleted`: only here, and the file deleted it after its last change here; deleted.
 * - `keptNewer`: on both sides, differing, this one newer; kept.
 * - `inUse`: the file deleted it, but a record that stays still names it; kept.
 * - `archived`: a card the file deleted (or, on Replace, lacks) that a record staying here still
 *   sits on; kept, archived (DD-253).
 * - `keptDeleted`: deleted here after the file's last change to it; stays deleted.
 * - `onlyHere`: only here, with nothing in the file to delete it; kept.
 * - `unchanged`: the same on both sides, stamps aside.
 */
export type MergeOutcome =
	"added" | "updated" | "deleted" | "keptNewer" | "inUse" | "archived" | "keptDeleted" | "onlyHere" | "unchanged"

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
	/** Replace deletes it because the copy lacks it, not because the copy deleted it. */
	onlyHere?: true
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
 * the file on a tie; no stamp on either side, the file unless `keepLocal` (DD-239).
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

/**
 * A file's group takes the colour and the pattern stored here when its own is not a valid one; a
 * file written before patterns has none, so it keeps the pattern picked here (DD-254).
 */
function withColour(kind: RecordKind, there: AnyRecord, here: AnyRecord | undefined): AnyRecord {
	if (kind !== "limitGroup") return there
	const group = there as RecordOf["limitGroup"]
	const mine = here as RecordOf["limitGroup"] | undefined
	const color = toGroupColor(group.color) ?? mine?.color
	const pattern = toGroupPattern(group.pattern) ?? mine?.pattern
	const { color: _, pattern: __, ...rest } = group
	return { ...rest, ...(color ? { color } : {}), ...(pattern ? { pattern } : {}) }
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

/** A card the file would delete that something here still sits on is archived, unless it already is. */
function archiveCards(changes: Map<string, MergeChange>): void {
	for (const change of changes.values()) {
		if (change.outcome === "inUse" && change.here && !(change.here as RecordOf["card"]).archived) {
			change.outcome = "archived"
		}
	}
}

/**
 * Works out, before anything is written, what merging `there` (a file) into `here` (what is
 * stored) does with every record: the newer side wins (DD-239), deletes travel by tombstone
 * (DD-240), and no delete leaves a reference to nothing. The same plan is shown and written.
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
	archiveCards(get("card"))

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
 * order others name them; then the cards it archives, stamped now; then the deletes, in reverse;
 * then the file's tombstones. A failure
 * part-way leaves what was already written.
 */
export async function applyMergePlan(repo: Repository, plan: MergePlan): Promise<void> {
	for (const change of plan.changes) {
		if ((change.outcome === "added" || change.outcome === "updated") && change.file) {
			await put(repo, change.kind, change.file)
		}
	}
	for (const change of plan.changes) {
		// Archived here and now, so the reader's browser holds the newer change (DD-253).
		if (change.outcome === "archived" && change.here) {
			await repo.saveCard({ ...(change.here as RecordOf["card"]), archived: true })
		}
	}
	for (const change of plan.changes.toReversed()) {
		if (change.outcome === "deleted" && change.here) await remove(repo, change.kind, change.here)
	}
	for (const tombstone of plan.tombstones) await repo.saveDeleted(tombstone)
}

/** How a restore goes in (DD-249): the newer side wins, or the copy wins. */
export type RestoreWay = "merge" | "replace"

export type RestoreOptions = MergeOptions & {
	/** What the reader picked (DD-253): only these kinds and this period are touched. */
	scope: DataScope
	strategy: RestoreWay
}

const recordOf = (change: MergeChange): AnyRecord => (change.here ?? change.file) as AnyRecord

/** Whether a change's record is one the scope picks. */
const changeInScope = (change: MergeChange, scope: DataScope): boolean =>
	inScope(change.kind, recordOf(change) as RecordOf[typeof change.kind], scope)

/**
 * The file as far as the scope reaches: its records in the scope, the cards (with their group,
 * place and owner) those records sit on that this browser lacks, so nothing lands on a card that
 * is not there, and its tombstones of the scope's kinds for records here in the scope.
 */
function scopeFile(here: MergeSnapshot, there: MergeSnapshot, scope: DataScope): MergeSnapshot {
	const pick = <K extends RecordKind>(kind: K): RecordOf[K][] =>
		(there[SNAPSHOT_FIELD[kind]] as RecordOf[K][]).filter((record) => inScope(kind, record, scope))
	const scoped: MergeSnapshot = {
		owners: pick("owner"),
		locations: pick("location"),
		limitGroups: pick("limitGroup"),
		cards: pick("card"),
		purchases: pick("purchase"),
		payments: pick("payment"),
		statementDates: pick("statementDates"),
		lists: pick("list"),
		deleted: [],
	}
	// A record needs its card: bring in the ones missing here, and what they name.
	const needed = new Set<string>()
	for (const kind of ["purchase", "payment", "statementDates"] as const) {
		for (const record of scoped[SNAPSHOT_FIELD[kind]]) needed.add(ownerCardId(kind, record) ?? "")
	}
	for (const list of scoped.lists) for (const line of list.lines) needed.add(line.cardId)
	const has = <T extends { id: string }>(records: T[], id: string) => records.some((record) => record.id === id)
	for (const id of needed) {
		if (has(here.cards, id) || has(scoped.cards, id)) continue
		const card = there.cards.find((record) => record.id === id)
		if (!card) continue
		scoped.cards.push(card)
		const group = there.limitGroups.find((record) => record.id === card.limitGroupId)
		if (group && !has(here.limitGroups, group.id) && !has(scoped.limitGroups, group.id)) scoped.limitGroups.push(group)
		const place = there.locations.find((record) => record.id === card.location)
		if (place && !has(here.locations, place.id) && !has(scoped.locations, place.id)) scoped.locations.push(place)
		const ownerIds = [group?.owner, card.owner].filter((id): id is string => typeof id === "string")
		for (const ownerId of ownerIds) {
			const owner = there.owners.find((record) => record.id === ownerId)
			if (owner && !has(here.owners, owner.id) && !has(scoped.owners, owner.id)) scoped.owners.push(owner)
		}
	}
	// A tombstone acts only on a record here, so one counts when that record is in the scope.
	scoped.deleted = there.deleted.filter((tombstone) => {
		const record = byKey(here[SNAPSHOT_FIELD[tombstone.kind]] as AnyRecord[], tombstone.kind).get(tombstone.key)
		return record !== undefined && inScope(tombstone.kind, record as RecordOf[typeof tombstone.kind], scope)
	})
	return scoped
}

/**
 * Replace over a scope (DD-253): for every record the scope picks, the copy wins. On both sides
 * the file's copy is written when it differs; only in the file, added; only here, deleted. A card
 * that would go but that a record staying here sits on is archived instead, and a group, place or
 * owner a card that stays names is kept. Nothing out of the scope is touched, and the built-in
 * Unknown place never goes.
 */
function planReplace(here: MergeSnapshot, there: MergeSnapshot, scope: DataScope): MergePlan {
	const plans = new Map<RecordKind, Map<string, MergeChange>>()
	for (const kind of RECORD_KINDS) {
		const field = SNAPSHOT_FIELD[kind]
		const ours = byKey(
			(here[field] as AnyRecord[]).filter(
				(record) =>
					inScope(kind, record as RecordOf[typeof kind], scope) &&
					!(kind === "location" && isBuiltInLocation((record as { id: string }).id)),
			),
			kind,
		)
		const theirs = byKey(there[field] as AnyRecord[], kind)
		const changes = new Map<string, MergeChange>()
		for (const key of [...new Set([...ours.keys(), ...theirs.keys()])].sort()) {
			const mine = ours.get(key)
			const raw = theirs.get(key)
			const file = raw ? withColour(kind, raw, mine) : undefined
			const fields = mine && file ? differingFields(mine, file) : []
			const outcome: MergeOutcome =
				mine && file ? (fields.length ? "updated" : "unchanged") : file ? "added" : "deleted"
			const change: MergeChange = { kind, key, outcome, here: mine, file, fields }
			if (!file) change.onlyHere = true
			changes.set(key, change)
		}
		plans.set(kind, changes)
	}
	const get = (kind: RecordKind) => plans.get(kind) ?? new Map<string, MergeChange>()
	// What stays: the plan's records, and every record here the scope does not reach.
	const staying = <K extends RecordKind>(kind: K): RecordOf[K][] => {
		const planned = get(kind)
		const out = (here[SNAPSHOT_FIELD[kind]] as RecordOf[K][]).filter((record) => !planned.has(recordKey(kind, record)))
		for (const change of planned.values()) {
			const record = finalRecord(change)
			if (record) out.push(record as RecordOf[K])
		}
		return out
	}
	const onCards = new Set<string>()
	for (const kind of ["purchase", "payment", "statementDates"] as const) {
		for (const record of staying(kind)) onCards.add(ownerCardId(kind, record) ?? "")
	}
	for (const list of staying("list")) {
		if (list.status !== "saved") for (const line of list.lines) onCards.add(line.cardId)
	}
	const idOf = (change: MergeChange) => (recordOf(change) as { id: string }).id
	settle(get("card"), (change) => onCards.has(idOf(change)))
	archiveCards(get("card"))
	const cards = staying("card")
	settle(get("limitGroup"), (change) => cards.some((card) => card.limitGroupId === idOf(change)))
	settle(get("location"), (change) => cards.some((card) => card.location === idOf(change)))
	const groups = staying("limitGroup")
	settle(get("owner"), (change) => !canDeleteOwner(idOf(change), groups, cards))

	const changes = RECORD_KINDS.flatMap((kind) => [...get(kind).values()])
	const remaining = new Set(changes.filter((change) => finalRecord(change)).map((c) => `${c.kind}|${c.key}`))
	const tombstones = there.deleted.filter((tombstone) => !remaining.has(`${tombstone.kind}|${tombstone.key}`))
	return { changes, tombstones }
}

/**
 * What restoring `there` into `here` does, for the reader's scope and strategy (DD-253): Merge
 * plans as `planMerge` over the file as far as the scope reaches, and shows only the records the
 * scope picks (or that it writes); Replace makes the copy win for everything picked.
 */
export function planRestore(here: MergeSnapshot, there: MergeSnapshot, options: RestoreOptions): MergePlan {
	const file = scopeFile(here, there, options.scope)
	if (options.strategy === "replace") return planReplace(here, file, options.scope)
	const plan = planMerge(here, file, options)
	const writes = new Set<MergeOutcome>(["added", "updated", "deleted", "archived"])
	return {
		changes: plan.changes.filter((change) => writes.has(change.outcome) || changeInScope(change, options.scope)),
		tombstones: plan.tombstones,
	}
}
