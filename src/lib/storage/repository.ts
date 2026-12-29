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

import { isBuiltInLocation } from "#lib/domain/locations"
import { canDeleteOwner } from "#lib/domain/owner"
import { pairKey, recordKey } from "#lib/domain/record-key"
import { defaultSettings, type Settings } from "#lib/domain/settings"
import { MessageError } from "#lib/i18n/error"

/** Thrown when the underlying store refuses a read or a write. */
export class StorageError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options)
		this.name = "StorageError"
	}
}

export interface Repository {
	listCards(): Promise<Card[]>
	getCard(id: string): Promise<Card | null>
	saveCard(card: Card, options?: WriteOptions): Promise<void>
	/** Removes the card with its card payments and statement dates. Throws `guard.cardHasPurchases` while it has purchases, `guard.cardOnList` while a draft or sent list has a line on it. */
	deleteCard(id: string, options?: WriteOptions): Promise<void>

	/** Purchases for one card, sorted by date ascending, optionally limited to `[from, to]`. */
	listPurchases(cardId: string, from?: string, to?: string): Promise<Purchase[]>
	savePurchase(purchase: Purchase, options?: WriteOptions): Promise<void>
	deletePurchase(cardId: string, id: string, options?: WriteOptions): Promise<void>

	listLimitGroups(): Promise<LimitGroup[]>
	saveLimitGroup(group: LimitGroup, options?: WriteOptions): Promise<void>
	/** Throws `guard.groupInUse` while a card has this `limitGroupId`. */
	deleteLimitGroup(id: string, options?: WriteOptions): Promise<void>

	/** By date, then id. */
	listCardPayments(cardId: string): Promise<CardPayment[]>
	saveCardPayment(payment: CardPayment, options?: WriteOptions): Promise<void>
	deleteCardPayment(cardId: string, id: string, options?: WriteOptions): Promise<void>

	/** By period. */
	listStatementDates(cardId: string): Promise<StatementDates[]>
	saveStatementDates(dates: StatementDates, options?: WriteOptions): Promise<void>
	deleteStatementDates(cardId: string, period: string, options?: WriteOptions): Promise<void>

	/** By date, then id. */
	listPurchaseLists(): Promise<PurchaseList[]>
	savePurchaseList(list: PurchaseList, options?: WriteOptions): Promise<void>
	deletePurchaseList(id: string, options?: WriteOptions): Promise<void>

	/** In stored order, by id. */
	listLocations(): Promise<LocationRecord[]>
	saveLocation(location: LocationRecord, options?: WriteOptions): Promise<void>
	/**
	 * Throws `guard.locationInUse` while a card is kept there. Saving or deleting the built-in
	 * Unknown place throws `guard.locationBuiltIn` unless raw (the startup repair, a restore).
	 */
	deleteLocation(id: string, options?: WriteOptions): Promise<void>

	/** In stored order, by id. */
	listOwners(): Promise<OwnerRecord[]>
	saveOwner(owner: OwnerRecord, options?: WriteOptions): Promise<void>
	/** Throws `guard.ownerInUse` while a limit group (by `ownerOf`) or a supplementary card names it. */
	deleteOwner(id: string, options?: WriteOptions): Promise<void>

	/** The stored settings, or `DEFAULT_SETTINGS` when nothing has been saved yet. */
	getSettings(): Promise<Settings>
	saveSettings(settings: Settings): Promise<void>

	/** Every tombstone a delete left (DD-240), by kind then key. */
	listDeleted(): Promise<Tombstone[]>
	/** Stores a tombstone, keeping the later time when its key already has one. */
	saveDeleted(tombstone: Tombstone): Promise<void>
	/** Forgets the tombstones from before `before`, an ISO 8601 instant. */
	pruneDeleted(before: string): Promise<void>

	/** Forgets every card, purchase, payment, limit group, setting and tombstone. Cannot be undone. */
	clearAll(): Promise<void>
}

/**
 * How a save or delete is written. A repository built with a clock (`RepositoryOptions.now`)
 * stamps every save's `updatedAt` (DD-239) and leaves a tombstone for every delete of a stored
 * record (DD-240); `raw` writes the record as given and leaves no tombstone. Restore, the
 * starting seeds and the startup repairs write raw, so only the reader's own edits count as
 * newer. Any save, raw or not, forgets the record's tombstone.
 */
export type WriteOptions = { raw?: boolean }

/** How a repository is built: `now` turns on stamps and tombstones. */
export type RepositoryOptions = { now?: () => Date }

/** The record as a save writes it: stamped with `now`, unless raw or there is no clock. */
export const stamped = <T extends { updatedAt?: string }>(
	record: T,
	now: (() => Date) | undefined,
	options?: WriteOptions,
): T => (now && !options?.raw ? { ...record, updatedAt: now().toISOString() } : record)

/** Whether a delete leaves a tombstone. */
export const leavesTombstone = (now: (() => Date) | undefined, options?: WriteOptions): now is () => Date =>
	now !== undefined && !options?.raw

export const tombstoneOrder = (a: Tombstone, b: Tombstone): number =>
	a.kind === b.kind ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : a.kind < b.kind ? -1 : 1

/** The tombstone a stored record's delete leaves. */
const tombstoneFor = (kind: RecordKind, key: string, now: () => Date): Tombstone => ({
	kind,
	key,
	deletedAt: now().toISOString(),
})

const byDateThenId = <T extends { date: string; id: string }>(a: T, b: T) =>
	a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1

const clone = <T>(value: T): T => structuredClone(value)

/** Reference implementation. Used by tests and as the contract's baseline. */
export class InMemoryRepository implements Repository {
	private cards = new Map<string, Card>()
	private purchases = new Map<string, Purchase>()
	private limitGroups = new Map<string, LimitGroup>()
	private cardPayments = new Map<string, CardPayment>()
	private statementDates = new Map<string, StatementDates>()
	private purchaseLists = new Map<string, PurchaseList>()
	private locations = new Map<string, LocationRecord>()
	private owners = new Map<string, OwnerRecord>()
	private deleted = new Map<string, Tombstone>()
	private settings: Settings | null = null
	private readonly now: (() => Date) | undefined

	constructor(options: RepositoryOptions = {}) {
		this.now = options.now
	}

	/**
	 * Writes `record` into `map` under its kind's key, stamped, and forgets its tombstone. Every
	 * map is keyed by `recordKey`, the key a tombstone carries.
	 */
	private put<T extends { updatedAt?: string }>(
		map: Map<string, T>,
		kind: RecordKind,
		key: string,
		record: T,
		options?: WriteOptions,
	): void {
		map.set(key, clone(stamped(record, this.now, options)))
		this.deleted.delete(`${kind}|${key}`)
	}

	/** Removes `key` from `map`, leaving a tombstone when it was stored and the write is not raw. */
	private remove<T>(map: Map<string, T>, kind: RecordKind, key: string, options?: WriteOptions): void {
		if (!map.delete(key)) return
		if (leavesTombstone(this.now, options)) this.deleted.set(`${kind}|${key}`, tombstoneFor(kind, key, this.now))
	}

	async listCards(): Promise<Card[]> {
		return [...this.cards.values()].map(clone).sort((a, b) => (a.id < b.id ? -1 : 1))
	}

	async getCard(id: string): Promise<Card | null> {
		const card = this.cards.get(encodeURIComponent(id))
		return card ? clone(card) : null
	}

	async saveCard(card: Card, options?: WriteOptions): Promise<void> {
		this.put(this.cards, "card", encodeURIComponent(card.id), card, options)
	}

	async deleteCard(id: string, options?: WriteOptions): Promise<void> {
		for (const purchase of this.purchases.values()) {
			if (purchase.cardId === id) {
				throw new MessageError("guard.cardHasPurchases")
			}
		}
		for (const list of this.purchaseLists.values()) {
			if (list.status !== "saved" && list.lines.some((l) => l.cardId === id)) {
				throw new MessageError("guard.cardOnList")
			}
		}
		this.remove(this.cards, "card", encodeURIComponent(id), options)
		// Cascade: delete the card's card payments and statement dates
		for (const [key, payment] of [...this.cardPayments.entries()]) {
			if (payment.cardId === id) this.remove(this.cardPayments, "payment", key, options)
		}
		for (const [key, dates] of [...this.statementDates.entries()]) {
			if (dates.cardId === id) this.remove(this.statementDates, "statementDates", key, options)
		}
	}

	async listPurchases(cardId: string, from?: string, to?: string): Promise<Purchase[]> {
		return [...this.purchases.values()]
			.filter((p) => p.cardId === cardId)
			.filter((p) => (from ? p.date >= from : true))
			.filter((p) => (to ? p.date <= to : true))
			.map(clone)
			.sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1))
	}

	async savePurchase(purchase: Purchase, options?: WriteOptions): Promise<void> {
		this.put(this.purchases, "purchase", recordKey("purchase", purchase), purchase, options)
	}

	async deletePurchase(cardId: string, id: string, options?: WriteOptions): Promise<void> {
		this.remove(this.purchases, "purchase", pairKey(cardId, id), options)
	}

	async listLimitGroups(): Promise<LimitGroup[]> {
		return [...this.limitGroups.values()].map(clone).sort((a, b) => (a.id < b.id ? -1 : 1))
	}

	async saveLimitGroup(group: LimitGroup, options?: WriteOptions): Promise<void> {
		this.put(this.limitGroups, "limitGroup", encodeURIComponent(group.id), group, options)
	}

	async deleteLimitGroup(id: string, options?: WriteOptions): Promise<void> {
		for (const card of this.cards.values()) {
			if (card.limitGroupId === id) throw new MessageError("guard.groupInUse")
		}
		this.remove(this.limitGroups, "limitGroup", encodeURIComponent(id), options)
	}

	async listCardPayments(cardId: string): Promise<CardPayment[]> {
		return [...this.cardPayments.values()]
			.filter((p) => p.cardId === cardId)
			.map(clone)
			.sort(byDateThenId)
	}

	async saveCardPayment(payment: CardPayment, options?: WriteOptions): Promise<void> {
		this.put(this.cardPayments, "payment", recordKey("payment", payment), payment, options)
	}

	async deleteCardPayment(cardId: string, id: string, options?: WriteOptions): Promise<void> {
		this.remove(this.cardPayments, "payment", pairKey(cardId, id), options)
	}

	async listStatementDates(cardId: string): Promise<StatementDates[]> {
		return [...this.statementDates.values()]
			.filter((d) => d.cardId === cardId)
			.map(clone)
			.sort((a, b) => (a.period < b.period ? -1 : 1))
	}

	async saveStatementDates(dates: StatementDates, options?: WriteOptions): Promise<void> {
		this.put(this.statementDates, "statementDates", recordKey("statementDates", dates), dates, options)
	}

	async deleteStatementDates(cardId: string, period: string, options?: WriteOptions): Promise<void> {
		this.remove(this.statementDates, "statementDates", pairKey(cardId, period), options)
	}

	async listPurchaseLists(): Promise<PurchaseList[]> {
		return [...this.purchaseLists.values()].map(clone).sort(byDateThenId)
	}

	async savePurchaseList(list: PurchaseList, options?: WriteOptions): Promise<void> {
		this.put(this.purchaseLists, "list", encodeURIComponent(list.id), list, options)
	}

	async deletePurchaseList(id: string, options?: WriteOptions): Promise<void> {
		this.remove(this.purchaseLists, "list", encodeURIComponent(id), options)
	}

	async listLocations(): Promise<LocationRecord[]> {
		return [...this.locations.values()].map(clone).sort((a, b) => (a.id < b.id ? -1 : 1))
	}

	async saveLocation(location: LocationRecord, options?: WriteOptions): Promise<void> {
		if (isBuiltInLocation(location.id) && !options?.raw) throw new MessageError("guard.locationBuiltIn")
		this.put(this.locations, "location", encodeURIComponent(location.id), location, options)
	}

	async deleteLocation(id: string, options?: WriteOptions): Promise<void> {
		if (isBuiltInLocation(id) && !options?.raw) throw new MessageError("guard.locationBuiltIn")
		for (const card of this.cards.values()) {
			if (card.location === id) {
				throw new MessageError("guard.locationInUse")
			}
		}
		this.remove(this.locations, "location", encodeURIComponent(id), options)
	}

	async listOwners(): Promise<OwnerRecord[]> {
		return [...this.owners.values()].map(clone).sort((a, b) => (a.id < b.id ? -1 : 1))
	}

	async saveOwner(owner: OwnerRecord, options?: WriteOptions): Promise<void> {
		this.put(this.owners, "owner", encodeURIComponent(owner.id), owner, options)
	}

	async deleteOwner(id: string, options?: WriteOptions): Promise<void> {
		if (!canDeleteOwner(id, [...this.limitGroups.values()], [...this.cards.values()])) {
			throw new MessageError("guard.ownerInUse")
		}
		this.remove(this.owners, "owner", encodeURIComponent(id), options)
	}

	async listDeleted(): Promise<Tombstone[]> {
		return [...this.deleted.values()].map(clone).sort(tombstoneOrder)
	}

	async saveDeleted(tombstone: Tombstone): Promise<void> {
		const id = `${tombstone.kind}|${tombstone.key}`
		const stored = this.deleted.get(id)
		if (stored && Date.parse(stored.deletedAt) >= Date.parse(tombstone.deletedAt)) return
		this.deleted.set(id, clone(tombstone))
	}

	async pruneDeleted(before: string): Promise<void> {
		const cutoff = Date.parse(before)
		for (const [id, tombstone] of [...this.deleted.entries()]) {
			if (Date.parse(tombstone.deletedAt) < cutoff) this.deleted.delete(id)
		}
	}

	async getSettings(): Promise<Settings> {
		return this.settings ? clone(this.settings) : defaultSettings()
	}

	async saveSettings(settings: Settings): Promise<void> {
		this.settings = clone(settings)
	}

	async clearAll(): Promise<void> {
		this.cards.clear()
		this.purchases.clear()
		this.limitGroups.clear()
		this.cardPayments.clear()
		this.statementDates.clear()
		this.purchaseLists.clear()
		this.locations.clear()
		this.owners.clear()
		this.deleted.clear()
		this.settings = null
	}
}
