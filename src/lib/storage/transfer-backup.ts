import type { DataKind, DataScope } from "#lib/domain/data-scope"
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
import type { MessageKey } from "#lib/i18n/catalog"
import type { Repository } from "#lib/storage/repository"

import { isCardId } from "#lib/domain/card"
import { DATA_KINDS, dataKindOf, inScope, isEverything, scopeOf } from "#lib/domain/data-scope"
import { defaultLocations, isBuiltInLocation } from "#lib/domain/locations"
import { canDeleteOwner, DEFAULT_OWNERS } from "#lib/domain/owner"
import { RECORD_KINDS, type RecordOf } from "#lib/domain/record-key"
import { adoptShopNames } from "#lib/domain/shop-ids"
import { MessageError } from "#lib/i18n/error"
import { assignGroupColors } from "#lib/storage/assign-group-colors"
import { applyMergePlan, type MergePlan, planMerge, snapshotOf } from "#lib/storage/merge-plan"
import {
	cardProblem,
	isInteger,
	isList,
	isNonEmptyString,
	isPlainDate,
	isPlainObject,
	limitGroupProblem,
	prop,
	purchaseProblem,
} from "#lib/storage/transfer"

/**
 * The version export writes: 5 added a purchase's `listId` and a saved line's `purchaseId`
 * (DD-225); 6 added a card's `annualFee` and a purchase's and line's `merchant` (DD-237,
 * DD-238); 7 added each record's `updatedAt` and the tombstones (DD-239, DD-240); 8 gives
 * shops ids: a card's `shops`, a rule's, purchase's and line's `shopId`, and a purchase's
 * `annualFee` mark (DD-238, DD-243); 9 may carry a `scope`, the kinds and period a partial
 * copy holds (DD-253).
 */
export const BACKUP_VERSION = 9
/** The version before a copy could hold only some kinds or a period. */
const BACKUP_SHOPS = 8
/** The version before shop ids, read with its shop names moved onto ids (`adoptShopNames`). */
const BACKUP_STAMPS = 7
/** The version before the stamps and tombstones, still read as it is. */
const BACKUP_FEES = 6
/** The version before the annual fee, still read as it is. */
const BACKUP_LINKS = 5
/** The version that first carried the owners (RD-30). */
const BACKUP_OWNERS = 4
/** The oldest version restore still reads (DD-202). */
const BACKUP_OLDEST = 3

/** The starting owners, fresh each time, so a caller's edit can't reach the constant. */
const startingOwners = (): OwnerRecord[] => DEFAULT_OWNERS.map((owner) => ({ ...owner }))

export type Backup = {
	version: 9
	exportedAt: string
	limitGroups: LimitGroup[]
	cards: Card[]
	purchases: Purchase[]
	payments: CardPayment[]
	statementDates: StatementDates[]
	lists: PurchaseList[]
	locations: LocationRecord[]
	/** Version 4 on (RD-30); a version 3 file carries the starting three, its closed set. */
	owners: OwnerRecord[]
	/** Version 7 on (DD-240): what was deleted, and when. An older file has none. */
	deleted: Tombstone[]
	/**
	 * Version 9 on (DD-253): what a partial copy holds, its kinds and period. Absent on a full copy,
	 * and on every older file.
	 */
	scope?: DataScope
}

/** The kinds and period a copy holds: everything for a file with no scope. */
export const backupScope = (backup: Pick<Backup, "scope">): DataScope => backup.scope ?? scopeOf(DATA_KINDS)

/**
 * What is stored now, as a backup. With a `scope` short of everything (DD-253), only the
 * records it keeps, the tombstones of its kinds, and the scope itself so restore knows what the
 * copy holds; a record a card owns needs its card, so pass cards along with them.
 */
export async function exportBackup(repo: Repository, now: Date, scope?: DataScope): Promise<Backup> {
	return scopeBackup(await exportEverything(repo, now), scope)
}

/**
 * A full backup cut down to `scope` (DD-253): its records in the scope, the tombstones of its
 * kinds, and the scope itself. A full backup comes back as it is for no scope or everything.
 */
export function scopeBackup(full: Backup, scope?: DataScope): Backup {
	if (!scope || isEverything(scope)) return full
	const keep = <K extends RecordKind>(kind: K, records: RecordOf[K][]): RecordOf[K][] =>
		records.filter((record) => inScope(kind, record, scope))
	return {
		...full,
		limitGroups: keep("limitGroup", full.limitGroups),
		cards: keep("card", full.cards),
		purchases: keep("purchase", full.purchases),
		payments: keep("payment", full.payments),
		statementDates: keep("statementDates", full.statementDates),
		lists: keep("list", full.lists),
		locations: keep("location", full.locations),
		owners: keep("owner", full.owners),
		deleted: full.deleted.filter((tombstone) => scope.kinds.includes(dataKindOf(tombstone.kind))),
		scope: scopeOf(scope.kinds, scope),
	}
}

async function exportEverything(repo: Repository, now: Date): Promise<Backup> {
	const limitGroups = await repo.listLimitGroups()
	const cards = await repo.listCards()
	// Never a file its own parser refuses: with no records stored yet (before the seed ran),
	// the cards still name one of the starting places, so those travel instead.
	const stored = await repo.listLocations()
	const locations = stored.length > 0 ? stored : defaultLocations(await repo.getSettings())
	const owners = await repo.listOwners()
	const purchases: Purchase[] = []
	const payments: CardPayment[] = []
	const statementDates: StatementDates[] = []
	for (const card of cards) {
		purchases.push(...(await repo.listPurchases(card.id)))
		payments.push(...(await repo.listCardPayments(card.id)))
		statementDates.push(...(await repo.listStatementDates(card.id)))
	}
	return {
		version: BACKUP_VERSION,
		exportedAt: now.toISOString(),
		limitGroups,
		cards,
		purchases,
		payments,
		statementDates,
		lists: await repo.listPurchaseLists(),
		locations,
		owners: owners.length > 0 ? owners : startingOwners(),
		deleted: await repo.listDeleted(),
	}
}

/** How many of each record a backup holds, or a repository holds now. */
export type BackupCounts = {
	cards: number
	purchases: number
	payments: number
	limitGroups: number
	lists: number
}

export const backupCounts = (backup: Backup): BackupCounts => ({
	cards: backup.cards.length,
	purchases: backup.purchases.length,
	payments: backup.payments.length,
	limitGroups: backup.limitGroups.length,
	lists: backup.lists.length,
})

export async function countRecords(repo: Repository): Promise<BackupCounts> {
	return backupCounts(await exportBackup(repo, new Date()))
}

/** A positive whole number of satang (DR-01). */
const isPositiveAmount = (value: unknown): boolean => isInteger(value) && value > 0

const inRange = (value: unknown, low: number, high: number): boolean =>
	isInteger(value) && value >= low && value <= high

/** A shop name: text with something in it besides spaces (DD-238). */
const isShopName = (value: unknown): boolean => typeof value === "string" && value.trim() !== ""

/**
 * Where a record says which shop (DD-238): `shopId` (version 8) or, from versions 6 and 7, the
 * shop's name as `merchant`; either one, when present, must have something in it.
 */
function shopFieldProblem(record: Record<string, unknown>): MessageKey | null {
	const shopId = prop(record, "shopId")
	if (shopId !== undefined && !isNonEmptyString(shopId)) return "backup.problem.badShop"
	const merchant = prop(record, "merchant")
	if (merchant !== undefined && !isShopName(merchant)) return "backup.problem.badShop"
	return null
}

/** Whether a card's `shops`, when present, each have an id of their own and a name (DD-238). */
function shopsProblem(shops: unknown): MessageKey | null {
	if (shops === undefined) return null
	if (!isList(shops)) return "backup.problem.badShop"
	const ids = new Set<string>()
	for (const shop of shops) {
		if (!isPlainObject(shop)) return "backup.problem.badShop"
		const id = prop(shop, "id")
		if (!isNonEmptyString(id) || ids.has(id) || !isShopName(prop(shop, "name"))) return "backup.problem.badShop"
		ids.add(id)
	}
	return null
}

/**
 * Whether a card's `annualFee`, when present, is one the card form could have saved (DD-237),
 * each rule's `shopId` naming one of `shopIds`.
 */
function feeProblem(fee: unknown, shopIds: ReadonlySet<string>): MessageKey | null {
	if (fee === undefined) return null
	if (!isPlainObject(fee)) return "backup.problem.badFee"
	if (!isPositiveAmount(prop(fee, "amount")) || !inRange(prop(fee, "month"), 1, 12)) return "backup.problem.badFee"
	const waive = prop(fee, "waive")
	if (waive === undefined) return null
	if (!isPlainObject(waive)) return "backup.problem.badFee"
	const match = prop(waive, "match")
	if (match !== "all" && match !== "any") return "backup.problem.badFee"
	const rules = prop(waive, "rules")
	if (!isList(rules) || rules.length === 0) return "backup.problem.badFee"
	for (const rule of rules) {
		if (!isPlainObject(rule)) return "backup.problem.badFee"
		const goal = prop(rule, "goal")
		if (goal !== "times" && goal !== "spend") return "backup.problem.badFee"
		if (!isPositiveAmount(prop(rule, "target"))) return "backup.problem.badFee"
		const shop = prop(rule, "shop")
		if (shop !== undefined && !isShopName(shop)) return "backup.problem.badFee"
		const shopId = prop(rule, "shopId")
		if (shopId !== undefined && !(typeof shopId === "string" && shopIds.has(shopId))) return "backup.problem.badFee"
		const minEach = prop(rule, "minEach")
		if (minEach !== undefined && !isPositiveAmount(minEach)) return "backup.problem.badFee"
	}
	return null
}

/** DR-25 and DR-26, checked once the card's shape is known to be sound. */
function cardRangeProblem(card: Record<string, unknown>): MessageKey | null {
	if (!/^\d{4}$/.test(String(prop(card, "last4")))) return "backup.problem.badLast4"
	const cycle = prop(card, "cycle")
	if (!isPlainObject(cycle)) return null
	if (!inRange(prop(cycle, "closeDay"), 1, 31)) return "backup.problem.badCloseDay"
	if (prop(cycle, "kind") === "fixed") {
		return inRange(prop(cycle, "dueDay"), 1, 31) ? null : "backup.problem.badDueDay"
	}
	return inRange(prop(cycle, "dueOffsetDays"), 1, 60) ? null : "backup.problem.badDueOffset"
}

/**
 * A card's problem, checking its location against `locationIds` and its owner against
 * `ownerIds` when given (version 4). In either version its id must be in the card id form
 * (RD-28) and it must name one of the file's `groupIds` (RD-27): a card without a limit group
 * is invalid data.
 */
const cardAllProblem =
	(groupIds: ReadonlySet<string>, locationIds: ReadonlySet<string>, ownerIds?: ReadonlySet<string>) =>
	(value: unknown): MessageKey | null => {
		const problem = cardProblem(value, locationIds, ownerIds)
		if (problem) return problem
		const card = value as Record<string, unknown>
		if (!isCardId(prop(card, "id") as string)) return "backup.problem.badCardId"
		const group = prop(card, "limitGroupId")
		if (group === undefined || group === "") return "backup.problem.missingLimitGroup"
		if (typeof group !== "string" || !groupIds.has(group)) return "backup.problem.unknownLimitGroup"
		const shops = prop(card, "shops")
		const shopProblem = shopsProblem(shops)
		if (shopProblem) return shopProblem
		const shopIds = new Set(((shops as { id: string }[] | undefined) ?? []).map((shop) => shop.id))
		return cardRangeProblem(card) ?? feeProblem(prop(card, "annualFee"), shopIds)
	}

function purchaseAllProblem(value: unknown): MessageKey | null {
	const problem = purchaseProblem(value)
	if (problem) return problem
	const listId = prop(value as Record<string, unknown>, "listId")
	if (listId !== undefined && !isNonEmptyString(listId)) return "backup.problem.badListId"
	const shop = shopFieldProblem(value as Record<string, unknown>)
	if (shop) return shop
	const annualFee = prop(value as Record<string, unknown>, "annualFee")
	if (annualFee !== undefined && annualFee !== true) return "backup.problem.badFeeMark"
	return isPositiveAmount(prop(value as Record<string, unknown>, "amount")) ? null : "backup.problem.badAmountRange"
}

/** A limit group's problem, checking its owner against `ownerIds` when given (version 4). */
const limitGroupAllProblem =
	(ownerIds?: ReadonlySet<string>) =>
	(value: unknown): MessageKey | null => {
		const problem = limitGroupProblem(value, ownerIds)
		if (problem) return problem
		return isPositiveAmount(prop(value as Record<string, unknown>, "limit")) ? null : "backup.problem.badLimitRange"
	}

function cardPaymentProblem(value: unknown): MessageKey | null {
	if (!isPlainObject(value)) return "backup.problem.notObject"
	if (!isNonEmptyString(prop(value, "id"))) return "backup.problem.missingId"
	if (!isNonEmptyString(prop(value, "cardId"))) return "backup.problem.missingCardId"
	if (!isPlainDate(prop(value, "date"))) return "backup.problem.badDate"
	if (!isPositiveAmount(prop(value, "amount"))) return "backup.problem.badAmountRange"
	const status = prop(value, "status")
	if (status !== "planned" && status !== "paid") return "backup.problem.badPaymentStatus"
	const period = prop(value, "period")
	if (period !== undefined && !isNonEmptyString(period)) return "backup.problem.missingPeriod"
	const note = prop(value, "note")
	if (note !== undefined && typeof note !== "string") return "backup.problem.badNote"
	return null
}

function statementDatesProblem(value: unknown): MessageKey | null {
	if (!isPlainObject(value)) return "backup.problem.notObject"
	if (!isNonEmptyString(prop(value, "cardId"))) return "backup.problem.missingCardId"
	if (!isNonEmptyString(prop(value, "period"))) return "backup.problem.missingPeriod"
	if (!isPlainDate(prop(value, "closeDate"))) return "backup.problem.badCloseDate"
	if (!isPlainDate(prop(value, "dueDate"))) return "backup.problem.badDueDate"
	return null
}

function listProblem(value: unknown): MessageKey | null {
	if (!isPlainObject(value)) return "backup.problem.notObject"
	if (!isNonEmptyString(prop(value, "id"))) return "backup.problem.missingId"
	if (!isPlainDate(prop(value, "date"))) return "backup.problem.badDate"
	const status = prop(value, "status")
	if (status !== "draft" && status !== "sent" && status !== "saved") return "backup.problem.badListStatus"
	const lines = prop(value, "lines")
	if (!isList(lines)) return "backup.problem.badLines"
	for (const line of lines) {
		if (!isPlainObject(line) || !isNonEmptyString(prop(line, "cardId"))) return "backup.problem.badLines"
		// A draft keeps a card with no amount yet as 0 (DD-187).
		const amount = prop(line, "amount")
		if (!isPositiveAmount(amount) && !(status === "draft" && amount === 0)) return "backup.problem.badLineAmount"
		const made = prop(line, "made")
		if (made !== undefined && typeof made !== "boolean") return "backup.problem.badLineMade"
		const actual = prop(line, "actual")
		if (actual !== undefined && !isPositiveAmount(actual)) return "backup.problem.badLineActual"
		const note = prop(line, "note")
		if (note !== undefined && typeof note !== "string") return "backup.problem.badNote"
		const purchaseId = prop(line, "purchaseId")
		if (purchaseId !== undefined && !isNonEmptyString(purchaseId)) return "backup.problem.badPurchaseId"
		const shop = shopFieldProblem(line)
		if (shop) return shop
	}
	return null
}

function locationProblem(value: unknown): MessageKey | null {
	if (!isPlainObject(value)) return "backup.problem.notObject"
	if (!isNonEmptyString(prop(value, "id"))) return "backup.problem.missingId"
	if (!isNonEmptyString(prop(value, "name"))) return "backup.problem.missingName"
	if (typeof prop(value, "takesPurchases") !== "boolean") return "backup.problem.badTakesPurchases"
	return null
}

function ownerRecordProblem(value: unknown): MessageKey | null {
	if (!isPlainObject(value)) return "backup.problem.notObject"
	if (!isNonEmptyString(prop(value, "id"))) return "backup.problem.missingId"
	if (!isNonEmptyString(prop(value, "name"))) return "backup.problem.missingName"
	return null
}

/** An ISO 8601 instant, as `updatedAt` and `deletedAt` are written. */
const isInstant = (value: unknown): boolean => isNonEmptyString(value) && !Number.isNaN(Date.parse(value))

function tombstoneProblem(value: unknown): MessageKey | null {
	if (!isPlainObject(value)) return "backup.problem.notObject"
	if (!RECORD_KINDS.includes(prop(value, "kind") as RecordKind)) return "backup.problem.badKind"
	if (!isNonEmptyString(prop(value, "key"))) return "backup.problem.missingKey"
	if (!isInstant(prop(value, "deletedAt"))) return "backup.problem.badDeletedAt"
	return null
}

/**
 * Checks each record with `problemOf`, then its `updatedAt`, which any kind may carry and must
 * be a date and time when it does (DD-239).
 */
function check(records: unknown[], key: MessageKey, problemOf: (value: unknown) => MessageKey | null): void {
	for (const [index, record] of records.entries()) {
		const updatedAt = isPlainObject(record) ? prop(record, "updatedAt") : undefined
		const problem =
			problemOf(record) ?? (updatedAt === undefined || isInstant(updatedAt) ? null : "backup.problem.badUpdatedAt")
		if (problem) throw new MessageError(key, { index: index + 1, problem })
	}
}

/** A record whose note is trimmed, and absent when blank (DC-07), as the app saves it. */
function trimmedNote<T extends { note?: string }>(record: T): T {
	if (record.note === undefined) return record
	const { note, ...rest } = record
	const trimmed = note.trim()
	return (trimmed ? { ...rest, note: trimmed } : rest) as T
}

/**
 * Reads a version 3 to 9 file as version 9, rejecting the whole file before anything is
 * written when any record breaks a shape or range rule (RD-06). Any other version, the
 * retired versions 1 and 2 included, is rejected as one this app does not read. A file's cards
 * must each name one of its own locations. A version 4 to 9 file's groups and supplementary cards
 * must each name one of its own owners; a version 3 file keeps the closed set of owners and
 * carries the starting three (DC-06).
 */
export function parseAnyBackup(text: string): Backup {
	let value: unknown
	try {
		value = JSON.parse(text)
	} catch (cause) {
		const failure = new MessageError("backup.unreadable")
		failure.cause = cause
		throw failure
	}
	if (!isPlainObject(value)) throw new MessageError("backup.unreadable")

	const version = prop(value, "version")
	// With no version at all it is some other JSON, not a backup of a version this app skips.
	if (version === undefined) throw new MessageError("backup.unreadable")
	if (
		version !== BACKUP_OLDEST &&
		version !== BACKUP_OWNERS &&
		version !== BACKUP_LINKS &&
		version !== BACKUP_FEES &&
		version !== BACKUP_STAMPS &&
		version !== BACKUP_SHOPS &&
		version !== BACKUP_VERSION
	) {
		throw new MessageError("backup.version", {
			found: JSON.stringify(version),
			oldest: BACKUP_OLDEST,
			newest: BACKUP_VERSION,
		})
	}

	const limitGroups = prop(value, "limitGroups")
	const cards = prop(value, "cards")
	const purchases = prop(value, "purchases")
	const payments = prop(value, "payments")
	if (!isList(limitGroups) || !isList(cards) || !isList(purchases) || !isList(payments)) {
		throw new MessageError("backup.unreadable")
	}
	const stamp = prop(value, "exportedAt")
	const exportedAt = isNonEmptyString(stamp) ? stamp : new Date(0).toISOString()

	// Owners first: from version 4 on, each group and supplementary card names one of them.
	let owners = startingOwners()
	let ownerIds: ReadonlySet<string> | undefined
	if (version !== BACKUP_OLDEST) {
		const listed = prop(value, "owners")
		if (!isList(listed)) throw new MessageError("backup.unreadable")
		check(listed, "backup.owner", ownerRecordProblem)
		owners = listed as OwnerRecord[]
		ownerIds = new Set(owners.map((owner) => owner.id))
	}

	check(limitGroups, "backup.limitGroup", limitGroupAllProblem(ownerIds))
	const groupIds = new Set((limitGroups as LimitGroup[]).map((group) => group.id))

	const statementDates = prop(value, "statementDates")
	const lists = prop(value, "lists")
	const locations = prop(value, "locations")
	if (!isList(statementDates) || !isList(lists) || !isList(locations)) {
		throw new MessageError("backup.unreadable")
	}
	// Locations first: each card must name one of the file's own locations.
	check(locations, "backup.location", locationProblem)
	const locationIds = new Set((locations as LocationRecord[]).map((location) => location.id))
	check(cards, "backup.card", cardAllProblem(groupIds, locationIds, ownerIds))
	check(purchases, "backup.purchase", purchaseAllProblem)
	check(payments, "backup.cardPayment", cardPaymentProblem)
	check(statementDates, "backup.statementDates", statementDatesProblem)
	check(lists, "backup.list", listProblem)
	let deleted: Tombstone[] = []
	if (version === BACKUP_STAMPS || version === BACKUP_SHOPS || version === BACKUP_VERSION) {
		const listed = prop(value, "deleted")
		if (!isList(listed)) throw new MessageError("backup.unreadable")
		for (const [index, tombstone] of listed.entries()) {
			const problem = tombstoneProblem(tombstone)
			if (problem) throw new MessageError("backup.deleted", { index: index + 1, problem })
		}
		deleted = listed as Tombstone[]
	}

	// Versions 6 and 7 name shops; this moves them onto the cards' shop ids (DD-238).
	const shopped = adoptShopNames(cards as Card[], purchases as Purchase[], lists as PurchaseList[])

	const scope = version === BACKUP_VERSION ? readScope(prop(value, "scope")) : undefined

	const backup: Backup = {
		version: BACKUP_VERSION,
		exportedAt,
		limitGroups: limitGroups as LimitGroup[],
		cards: shopped.cards,
		purchases: shopped.purchases,
		payments: (payments as CardPayment[]).map(trimmedNote),
		statementDates: statementDates as StatementDates[],
		lists: shopped.lists.map((list) => ({
			...list,
			lines: list.lines.map(trimmedNote),
		})),
		locations: locations as LocationRecord[],
		owners,
		deleted,
	}
	if (scope) backup.scope = scope
	return backup
}

/**
 * A version 9 file's `scope` (DD-253): absent for a full copy; else at least one known kind, and a
 * start and end that are dates when given. Anything else is not a copy this app wrote.
 */
function readScope(value: unknown): DataScope | undefined {
	if (value === undefined) return undefined
	if (!isPlainObject(value)) throw new MessageError("backup.unreadable")
	const kinds = prop(value, "kinds")
	if (!isList(kinds) || kinds.length === 0 || !kinds.every((kind) => DATA_KINDS.includes(kind as DataKind))) {
		throw new MessageError("backup.unreadable")
	}
	const from = prop(value, "from")
	const to = prop(value, "to")
	if ((from !== undefined && !isPlainDate(from)) || (to !== undefined && !isPlainDate(to))) {
		throw new MessageError("backup.unreadable")
	}
	return scopeOf(kinds as DataKind[], { from: from as string | undefined, to: to as string | undefined })
}

/**
 * True when every stored location is one of the three starting places, under its id and its
 * English starting name (ticks aside): what a new or reset browser holds once seeded, before
 * the reader renamed a place or added one. An empty list counts too.
 */
export function onlySeededDefaults(records: LocationRecord[]): boolean {
	const defaults = defaultLocations({ purchaseLocations: [] })
	// The built-in Unknown place is always stored, so it says nothing about the reader's use.
	return records.every(
		(record) =>
			isBuiltInLocation(record.id) || defaults.some((seed) => seed.id === record.id && seed.name === record.name),
	)
}

/**
 * True when every stored owner is one of the three starting owners under its own initials:
 * what a new or reset browser holds once seeded, before the reader renamed or added one. An
 * empty list counts too.
 */
export function onlySeededOwners(records: OwnerRecord[]): boolean {
	return records.every((record) => DEFAULT_OWNERS.some((seed) => seed.id === record.id && seed.name === record.name))
}

/** How `importBackup` treats the stored locations and owners. */
export type ImportOptions = {
	/**
	 * Restoring into a browser with nothing in it yet: when the stored locations are only
	 * untouched starting places (`onlySeededDefaults`), the file's locations are written over
	 * them, and a starting place the file lacks that no card uses goes. A file with no locations
	 * leaves them alone. Over any other stored location the
	 * keep-local rule holds as without this option. Owners follow the same rule
	 * (`onlySeededOwners`): a starting owner the file lacks goes while nothing names it.
	 */
	overSeeded?: boolean
}

/**
 * Merges a file into what is stored (FR-30): the newer side of each record wins, a delete in the
 * file goes through when it is newer than the record's last change here, and nothing a kept
 * record names is deleted (`planMerge`, DD-239, DD-240). With no stamps on either side the file
 * wins, except for a location or owner, kept here so an old backup cannot undo a rename or a
 * *Takes purchases* tick (see `ImportOptions.overSeeded` for the one exception). Settings are
 * never touched.
 */
export async function importBackup(repo: Repository, backup: Backup, options: ImportOptions = {}): Promise<void> {
	const stored = await repo.listLocations()
	const storedOwners = await repo.listOwners()
	const overwrite = options.overSeeded === true && backup.locations.length > 0 && onlySeededDefaults(stored)
	const overwriteOwners = options.overSeeded === true && backup.owners.length > 0 && onlySeededOwners(storedOwners)
	const plan = planMerge(await snapshotOf(repo), backup, {
		overSeededLocations: overwrite,
		overSeededOwners: overwriteOwners,
	})
	await applyMergePlan(repo, plan)
	if (overwrite) {
		// The starting places the file does without go too, unless a card still sits there.
		const kept = new Set(backup.locations.map((location) => location.id))
		const cards = await repo.listCards()
		for (const seed of stored) {
			if (kept.has(seed.id) || isBuiltInLocation(seed.id)) continue
			if (cards.some((card) => card.location === seed.id)) continue
			await repo.deleteLocation(seed.id, { raw: true })
		}
	}
	if (overwriteOwners) {
		// Likewise a starting owner the file does without, unless a group or card still names it.
		const kept = new Set(backup.owners.map((owner) => owner.id))
		const [groups, cards] = await Promise.all([repo.listLimitGroups(), repo.listCards()])
		for (const seed of storedOwners) {
			if (!kept.has(seed.id) && canDeleteOwner(seed.id, groups, cards)) await repo.deleteOwner(seed.id, { raw: true })
		}
	}
	// The data has landed; a colour that cannot be stored must not report the restore as failed.
	try {
		await assignGroupColors(repo)
	} catch (failure) {
		console.error(failure)
	}
}

/**
 * Destructive: forgets everything stored, then writes the backup, so the file's location and
 * owner records are the ones kept. Every group leaves with a colour (`importBackup` assigns
 * them), so the colours marker is not needed and `clearAll` having removed it is harmless.
 */
export async function replaceWithBackup(repo: Repository, backup: Backup): Promise<void> {
	await repo.clearAll()
	await importBackup(repo, backup)
}

/**
 * Writes a restore's plan (`planRestore`, DD-253), then gives any group without a colour one.
 * A colour that cannot be stored does not report the restore as failed.
 */
export async function applyRestore(repo: Repository, plan: MergePlan): Promise<void> {
	await applyMergePlan(repo, plan)
	try {
		await assignGroupColors(repo)
	} catch (failure) {
		console.error(failure)
	}
}
