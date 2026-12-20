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
} from "#lib/domain/types"

/** The record each kind names. */
export type RecordOf = {
	card: Card
	purchase: Purchase
	payment: CardPayment
	statementDates: StatementDates
	list: PurchaseList
	limitGroup: LimitGroup
	location: LocationRecord
	owner: OwnerRecord
}

/** Every kind, in the order a merge writes them: what others name first (DD-237). */
export const RECORD_KINDS: readonly RecordKind[] = [
	"owner",
	"location",
	"limitGroup",
	"card",
	"purchase",
	"payment",
	"statementDates",
	"list",
]

/**
 * Two parts joined by a colon, each encoded, so card `a:b` with id `c` and card `a` with id
 * `b:c` never share a key.
 */
export const pairKey = (cardId: string, part: string): string =>
	`${encodeURIComponent(cardId)}:${encodeURIComponent(part)}`

/**
 * What tells one record of a kind from another (DD-236): the id, or for a record a card owns
 * (a purchase, a payment, statement dates) its card with its id or period, since those repeat
 * across cards.
 */
export function recordKey<K extends RecordKind>(kind: K, record: RecordOf[K]): string {
	switch (kind) {
		case "purchase":
		case "payment": {
			const owned = record as Purchase | CardPayment
			return pairKey(owned.cardId, owned.id)
		}
		case "statementDates": {
			const dates = record as StatementDates
			return pairKey(dates.cardId, dates.period)
		}
		default:
			return encodeURIComponent((record as { id: string }).id)
	}
}

/** The card a record belongs to, for the kinds a card owns. */
export const ownerCardId = (kind: RecordKind, record: unknown): string | undefined =>
	kind === "purchase" || kind === "payment" || kind === "statementDates"
		? (record as { cardId: string }).cardId
		: undefined
