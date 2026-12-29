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
import { type Settings, toSettings } from "#lib/domain/settings"
import { MessageError } from "#lib/i18n/error"
import {
	leavesTombstone,
	type Repository,
	type RepositoryOptions,
	StorageError,
	stamped,
	tombstoneOrder,
	type WriteOptions,
} from "#lib/storage/repository"

const PREFIX = "cc:"
const CARD = `${PREFIX}card:`
const PURCHASE = `${PREFIX}purchase:`
const LIMIT_GROUP = `${PREFIX}limitgroup:`
const CARD_PAYMENT = `${PREFIX}cardpayment:`
const STATEMENT_DATES = `${PREFIX}statementdates:`
const LIST = `${PREFIX}list:`
const LOCATION = `${PREFIX}location:`
const OWNER = `${PREFIX}owner:`
const SETTINGS = `${PREFIX}settings`
/** Leftover per-statement payments: nothing reads or writes them (DD-202); a reset clears them. */
const OLD_PAYMENT = `${PREFIX}payment:`
/** A leftover dashboard batch start: nothing reads or writes it (DD-14); a reset clears it. */
const BATCH_START = `${PREFIX}batch-start`
/** One-off notices a data migration leaves for the next page load; see `migrate-locations`. */
const MIGRATION = `${PREFIX}migration:`
/** What a delete leaves (DD-240): `cc:deleted:<kind>:<record key>`. */
const DELETED = `${PREFIX}deleted:`

export const cardKey = (cardId: string): string => `${CARD}${encodeURIComponent(cardId)}`
export const purchaseKey = (p: Purchase): string =>
	`${PURCHASE}${encodeURIComponent(p.cardId)}:${encodeURIComponent(p.date)}:${encodeURIComponent(p.id)}`
export const limitGroupKey = (id: string): string => `${LIMIT_GROUP}${encodeURIComponent(id)}`

export const cardPaymentKey = (cardId: string, id: string): string =>
	`${CARD_PAYMENT}${encodeURIComponent(cardId)}:${encodeURIComponent(id)}`
export const statementDatesKey = (cardId: string, period: string): string =>
	`${STATEMENT_DATES}${encodeURIComponent(cardId)}:${encodeURIComponent(period)}`
export const listKey = (id: string): string => `${LIST}${encodeURIComponent(id)}`
export const locationKey = (id: string): string => `${LOCATION}${encodeURIComponent(id)}`
export const ownerKey = (id: string): string => `${OWNER}${encodeURIComponent(id)}`
export const deletedKey = (kind: RecordKind, key: string): string => `${DELETED}${kind}:${key}`

/** The store, in the browser's `localStorage` (DD-03). */
export class LocalStorageRepository implements Repository {
	private readonly storage: Storage
	private readonly now: (() => Date) | undefined

	constructor(storage: Storage, options: RepositoryOptions = {}) {
		this.storage = storage
		this.now = options.now
	}

	/** Writes a record at `storageKey`, stamped, and forgets its tombstone. */
	private put<T extends { updatedAt?: string }>(
		storageKey: string,
		kind: RecordKind,
		key: string,
		record: T,
		options?: WriteOptions,
	): void {
		this.write(storageKey, stamped(record, this.now, options))
		this.storage.removeItem(deletedKey(kind, key))
	}

	/** Removes `storageKey`, leaving a tombstone when it was stored and the write is not raw. */
	private remove(storageKey: string, kind: RecordKind, key: string, options?: WriteOptions): void {
		if (this.storage.getItem(storageKey) === null) return
		this.storage.removeItem(storageKey)
		if (leavesTombstone(this.now, options)) {
			const tombstone: Tombstone = { kind, key, deletedAt: this.now().toISOString() }
			this.write(deletedKey(kind, key), tombstone)
		}
	}

	private read<T>(key: string): T | null {
		const raw = this.storage.getItem(key)
		if (raw === null) return null
		try {
			return JSON.parse(raw) as T
		} catch (cause) {
			throw new StorageError(`Stored value at ${key} is not readable`, {
				cause,
			})
		}
	}

	private write(key: string, value: unknown): void {
		try {
			this.storage.setItem(key, JSON.stringify(value))
		} catch (cause) {
			throw new StorageError(`Could not save ${key}. Storage may be full or blocked.`, { cause })
		}
	}

	/** Every key under `prefix`, sorted. */
	private keysWithPrefix(prefix: string): string[] {
		const keys: string[] = []
		for (let index = 0; index < this.storage.length; index += 1) {
			const key = this.storage.key(index)
			if (key?.startsWith(prefix)) keys.push(key)
		}
		return keys.sort()
	}

	private readAll<T>(prefix: string): T[] {
		return this.keysWithPrefix(prefix)
			.map((key) => this.read<T>(key))
			.filter((value): value is T => value !== null)
	}

	async listCards(): Promise<Card[]> {
		return this.readAll<Card>(CARD)
	}

	async getCard(id: string): Promise<Card | null> {
		return this.read<Card>(cardKey(id))
	}

	async saveCard(card: Card, options?: WriteOptions): Promise<void> {
		this.put(cardKey(card.id), "card", recordKey("card", card), card, options)
	}

	async deleteCard(id: string, options?: WriteOptions): Promise<void> {
		const encodedCardId = encodeURIComponent(id)
		if (this.keysWithPrefix(`${PURCHASE}${encodedCardId}:`).length > 0) {
			throw new MessageError("guard.cardHasPurchases")
		}
		for (const list of await this.listPurchaseLists()) {
			if (list.status !== "saved" && list.lines.some((l) => l.cardId === id)) {
				throw new MessageError("guard.cardOnList")
			}
		}
		this.remove(cardKey(id), "card", encodedCardId, options)
		// Cascade: delete the card's card payments and statement dates.
		// The trailing colon keeps a card whose id merely starts the same untouched.
		for (const payment of await this.listCardPayments(id)) {
			this.remove(cardPaymentKey(id, payment.id), "payment", pairKey(id, payment.id), options)
		}
		for (const dates of await this.listStatementDates(id)) {
			this.remove(statementDatesKey(id, dates.period), "statementDates", pairKey(id, dates.period), options)
		}
	}

	async listPurchases(cardId: string, from?: string, to?: string): Promise<Purchase[]> {
		// Keys sort by date because the date sits before the id in the key.
		return this.readAll<Purchase>(`${PURCHASE}${encodeURIComponent(cardId)}:`)
			.filter((p) => (from ? p.date >= from : true))
			.filter((p) => (to ? p.date <= to : true))
	}

	async savePurchase(purchase: Purchase, options?: WriteOptions): Promise<void> {
		// Drop any existing entry with the same cardId:id, regardless of date: a move, not a delete.
		for (const key of this.purchaseKeys(purchase.cardId, purchase.id)) this.storage.removeItem(key)
		this.put(purchaseKey(purchase), "purchase", recordKey("purchase", purchase), purchase, options)
	}

	/** The stored keys of purchase `id` on `cardId`: one, or none. */
	private purchaseKeys(cardId: string, id: string): string[] {
		const encodedId = encodeURIComponent(id)
		return this.keysWithPrefix(`${PURCHASE}${encodeURIComponent(cardId)}:`).filter((key) => {
			const segments = key.split(":")
			return segments[segments.length - 1] === encodedId
		})
	}

	async deletePurchase(cardId: string, id: string, options?: WriteOptions): Promise<void> {
		for (const key of this.purchaseKeys(cardId, id)) this.remove(key, "purchase", pairKey(cardId, id), options)
	}

	async listLimitGroups(): Promise<LimitGroup[]> {
		return this.readAll<LimitGroup>(LIMIT_GROUP)
	}

	async saveLimitGroup(group: LimitGroup, options?: WriteOptions): Promise<void> {
		this.put(limitGroupKey(group.id), "limitGroup", recordKey("limitGroup", group), group, options)
	}

	async deleteLimitGroup(id: string, options?: WriteOptions): Promise<void> {
		if ((await this.listCards()).some((card) => card.limitGroupId === id)) {
			throw new MessageError("guard.groupInUse")
		}
		this.remove(limitGroupKey(id), "limitGroup", encodeURIComponent(id), options)
	}

	async listCardPayments(cardId: string): Promise<CardPayment[]> {
		return this.readAll<CardPayment>(`${CARD_PAYMENT}${encodeURIComponent(cardId)}:`).sort((a, b) =>
			a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1,
		)
	}

	async saveCardPayment(payment: CardPayment, options?: WriteOptions): Promise<void> {
		this.put(cardPaymentKey(payment.cardId, payment.id), "payment", recordKey("payment", payment), payment, options)
	}

	async deleteCardPayment(cardId: string, id: string, options?: WriteOptions): Promise<void> {
		this.remove(cardPaymentKey(cardId, id), "payment", pairKey(cardId, id), options)
	}

	async listStatementDates(cardId: string): Promise<StatementDates[]> {
		return this.readAll<StatementDates>(`${STATEMENT_DATES}${encodeURIComponent(cardId)}:`)
	}

	async saveStatementDates(dates: StatementDates, options?: WriteOptions): Promise<void> {
		const key = statementDatesKey(dates.cardId, dates.period)
		this.put(key, "statementDates", recordKey("statementDates", dates), dates, options)
	}

	async deleteStatementDates(cardId: string, period: string, options?: WriteOptions): Promise<void> {
		this.remove(statementDatesKey(cardId, period), "statementDates", pairKey(cardId, period), options)
	}

	async listPurchaseLists(): Promise<PurchaseList[]> {
		return this.readAll<PurchaseList>(LIST).sort((a, b) =>
			a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1,
		)
	}

	async savePurchaseList(list: PurchaseList, options?: WriteOptions): Promise<void> {
		this.put(listKey(list.id), "list", recordKey("list", list), list, options)
	}

	async deletePurchaseList(id: string, options?: WriteOptions): Promise<void> {
		this.remove(listKey(id), "list", encodeURIComponent(id), options)
	}

	async listLocations(): Promise<LocationRecord[]> {
		return this.readAll<LocationRecord>(LOCATION)
	}

	async saveLocation(location: LocationRecord, options?: WriteOptions): Promise<void> {
		if (isBuiltInLocation(location.id) && !options?.raw) throw new MessageError("guard.locationBuiltIn")
		this.put(locationKey(location.id), "location", recordKey("location", location), location, options)
	}

	async deleteLocation(id: string, options?: WriteOptions): Promise<void> {
		if (isBuiltInLocation(id) && !options?.raw) throw new MessageError("guard.locationBuiltIn")
		if ((await this.listCards()).some((card) => card.location === id)) {
			throw new MessageError("guard.locationInUse")
		}
		this.remove(locationKey(id), "location", encodeURIComponent(id), options)
	}

	async listOwners(): Promise<OwnerRecord[]> {
		return this.readAll<OwnerRecord>(OWNER)
	}

	async saveOwner(owner: OwnerRecord, options?: WriteOptions): Promise<void> {
		this.put(ownerKey(owner.id), "owner", recordKey("owner", owner), owner, options)
	}

	async deleteOwner(id: string, options?: WriteOptions): Promise<void> {
		if (!canDeleteOwner(id, await this.listLimitGroups(), await this.listCards())) {
			throw new MessageError("guard.ownerInUse")
		}
		this.remove(ownerKey(id), "owner", encodeURIComponent(id), options)
	}

	async listDeleted(): Promise<Tombstone[]> {
		return this.readAll<Tombstone>(DELETED).sort(tombstoneOrder)
	}

	async saveDeleted(tombstone: Tombstone): Promise<void> {
		const key = deletedKey(tombstone.kind, tombstone.key)
		const stored = this.read<Tombstone>(key)
		if (stored && Date.parse(stored.deletedAt) >= Date.parse(tombstone.deletedAt)) return
		this.write(key, tombstone)
	}

	async pruneDeleted(before: string): Promise<void> {
		const cutoff = Date.parse(before)
		for (const key of this.keysWithPrefix(DELETED)) {
			const tombstone = this.read<Tombstone>(key)
			if (tombstone && Date.parse(tombstone.deletedAt) < cutoff) this.storage.removeItem(key)
		}
	}

	async getSettings(): Promise<Settings> {
		// Narrowed rather than trusted: this key can hold anything a past version wrote, and
		// an unrecognised location in it must not reach the rest of the app as a `Location`.
		return toSettings(this.read<unknown>(SETTINGS))
	}

	async saveSettings(settings: Settings): Promise<void> {
		this.write(SETTINGS, settings)
	}

	/**
	 * Names each kind of record rather than sweeping every `cc:` key: the language choice
	 * (`cc:lang`) is the reader's, not the data's, and a reset must not flip the page they are
	 * reading into another language. A pending migration notice goes too -- it names cards that
	 * no longer exist -- and so do the leftovers nothing reads (DD-14): per-statement payments and
	 * the dashboard batch start.
	 */
	async clearAll(): Promise<void> {
		for (const prefix of [
			CARD,
			PURCHASE,
			OLD_PAYMENT,
			LIMIT_GROUP,
			CARD_PAYMENT,
			STATEMENT_DATES,
			LIST,
			LOCATION,
			OWNER,
			MIGRATION,
			DELETED,
		]) {
			for (const key of this.keysWithPrefix(prefix)) {
				this.storage.removeItem(key)
			}
		}
		this.storage.removeItem(SETTINGS)
		this.storage.removeItem(BATCH_START)
	}
}
