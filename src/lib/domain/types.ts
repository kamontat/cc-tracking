import type { GroupColor, GroupPattern } from "#lib/domain/group-color"
import type { Owner } from "#lib/domain/owner"

/** A calendar date in Asia/Bangkok, formatted `YYYY-MM-DD`. */
export type PlainDate = string

/** A statement period, formatted `YYYY-MM`, named after the month its close date falls in. */
export type Period = string

export type DateParts = { year: number; month: number; day: number }

export type CycleRule =
	{ kind: "offset"; closeDay: number; dueOffsetDays: number } | { kind: "fixed"; closeDay: number; dueDay: number }

export type Card = {
	id: string
	name: string
	last4: string
	/** The id of the location record the card is kept at. */
	location: string
	/**
	 * A บัตรเสริม — a supplementary card issued against someone else's account. Absent on
	 * cards saved before the field existed, which reads the same as not being one.
	 */
	supplementary?: boolean
	/**
	 * Who holds a supplementary card, which is not whoever owns the account it draws on. Only
	 * read while `supplementary` is set; see `cardOwnerOf` in `#lib/domain/owner`.
	 */
	owner?: Owner
	cycle: CycleRule
	comment?: string
	archived: boolean
	/** Absent only on cards stored before limits existed; the card form requires one. */
	limitGroupId?: string
	/** The card's yearly fee and how the bank waives it; absent when the card has none. */
	annualFee?: AnnualFee
	/**
	 * The shops the card's waiver can name (DD-238), each under an id that never changes, so a
	 * rename reaches every rule, purchase and list line that points at it. Kept when the fee is
	 * turned off, so the shops already on purchases still show; absent when the card has none.
	 */
	shops?: Shop[]
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

/** A shop on one card's list (DD-238). */
export type Shop = {
	/** Unique on its card (`s1`, `s2`, ...); never reused or changed. */
	id: string
	/** Shown wherever the shop is, trimmed and never blank. */
	name: string
}

/** How a waiver's conditions combine: every one met, or any one. */
export type FeeMatch = "all" | "any"

/**
 * One way to earn the waiver in a fee year: purchases counted (`times`) or summed (`spend`) up to
 * `target`, counting only those at the shop `shopId` names when set, and only those of at least `minEach` satang
 * when set.
 */
export type FeeRule = {
	goal: "times" | "spend"
	/** A whole number of purchases, or satang, above zero. */
	target: number
	/** The id of one of the card's `shops`; absent means any shop. */
	shopId?: string
	/** Satang a purchase must reach to count; absent means any amount. */
	minEach?: number
}

/** What the bank asks for to waive the annual fee: at least one rule, all or any of them met. */
export type FeeWaiver = {
	rules: FeeRule[]
	match: FeeMatch
}

export type AnnualFee = {
	/** Satang, a positive integer. */
	amount: number
	/** The month the bank bills the fee, 1 to 12. */
	month: number
	/** Absent when the fee can't be waived. */
	waive?: FeeWaiver
}

/** Someone an account or a supplementary card can belong to (RD-30). */
export type OwnerRecord = {
	/** What groups and cards store; never changes, so a rename keeps them pointing here. */
	id: Owner
	/** Shown wherever the owner is, untranslated. */
	name: string
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

/** A pool of credit. A card that shares its limit with nothing else still has one of these. */
export type LimitGroup = {
	id: string
	name: string
	/** Satang. Always a positive integer, like `Purchase.amount`. */
	limit: number
	/** Absent on groups saved before the field existed; see `ownerOf` in `#lib/domain/owner`. */
	owner?: Owner
	/** Absent on groups saved before the field existed; see `group-color.ts`. */
	color?: GroupColor
	/** Absent on groups saved before the field existed: plain (DD-254, `patternOf`). */
	pattern?: GroupPattern
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

export type Purchase = {
	id: string
	cardId: string
	date: PlainDate
	/** Satang. 1 THB = 100 satang. Always an integer. */
	amount: number
	note: string
	/**
	 * When the purchase was first entered, as an ISO 8601 instant. Absent on purchases saved
	 * before entry times were recorded; an edit carries the original over.
	 */
	addedAt?: string
	/**
	 * The saved list this purchase was bought from (DD-225); absent on a purchase entered by
	 * hand. Set once, when the reply is saved, and kept through an edit.
	 */
	listId?: string
	/**
	 * Where it was bought: the id of one of its card's `shops` when picked (DD-238), so a rename
	 * shows here too. Absent when not picked; one whose shop was removed shows none.
	 */
	shopId?: string
	/**
	 * The card's annual fee, logged as charged (DD-243): counts like any purchase, but never
	 * towards a waiver. Absent on every other purchase.
	 */
	annualFee?: true
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

export type PaymentStatus = "planned" | "paid"

/** Money paid toward a card. `period` is set only on records converted from per-statement payments. */
export type CardPayment = {
	id: string
	cardId: string
	date: PlainDate
	amount: number
	status: PaymentStatus
	period?: Period
	/** What the payer wrote about it, e.g. which account it came from; absent when none. */
	note?: string
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

/** Close and due dates kept once money first reached a statement. */
export type StatementDates = {
	cardId: string
	period: Period
	closeDate: PlainDate
	dueDate: PlainDate
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

export type LedgerStatement = {
	cardId: string
	period: Period
	closeDate: PlainDate
	dueDate: PlainDate
	purchases: Purchase[]
	total: number
	paidAmount: number
	/** The parts of payments that settled it, in the order they were spent; sums to `paidAmount`. */
	payments: { payment: CardPayment; amount: number }[]
	remaining: number
	paid: boolean
	open: boolean
}

export type CardLedger = {
	statements: LedgerStatement[]
	owed: number
	credit: number
}

export type ListStatus = "draft" | "sent" | "saved"

export type ListLine = {
	cardId: string
	/** Satang planned. A positive integer; on a draft, 0 means no amount yet. */
	amount: number
	/** Absent until the spender answers. */
	made?: boolean
	/**
	 * Satang really spent, when it differs from the plan. On a saved list the purchase holds what
	 * was spent (DD-225): this stays only on a line whose purchase was deleted, as what it cost.
	 */
	actual?: number
	/** What the purchase is for, trimmed; absent when blank. Becomes the purchase's note. */
	note?: string
	/** Where to buy: the id of one of the card's `shops` (DD-238); absent when not picked. Becomes the purchase's. */
	shopId?: string
	/** On a saved list's made line: the id of the purchase it made (DD-225). */
	purchaseId?: string
	/**
	 * Never stored: set when a saved list is read through its purchases (`liveLists`) on a made
	 * line whose purchase was deleted.
	 */
	gone?: true
	/** Never stored: the day its purchase was bought on, when that is not the list's date. */
	on?: PlainDate
}

export type PurchaseList = {
	id: string
	date: PlainDate
	status: ListStatus
	lines: ListLine[]
	/** ISO 8601 instants. */
	sentAt?: string
	savedAt?: string
	/** Id of the draft that took this list's not-made lines. */
	movedTo?: string
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

/** A place cards are kept, as a record the user can rename and extend. */
export type LocationRecord = {
	id: string
	name: string
	takesPurchases: boolean
	/** When this browser last saved it, an ISO 8601 instant (DD-239); absent on records saved before. */
	updatedAt?: string
}

/** Each kind of record a backup carries and a restore merges. */
export type RecordKind =
	"card" | "purchase" | "payment" | "statementDates" | "list" | "limitGroup" | "location" | "owner"

/**
 * What a delete leaves behind (DD-240), so a later merge can tell a record deleted here from one
 * never seen: its kind, its key (`recordKey`) and when it went.
 */
export type Tombstone = {
	kind: RecordKind
	key: string
	/** An ISO 8601 instant. */
	deletedAt: string
}
