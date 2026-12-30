import type { PlainDate } from "#lib/domain/types"

import { isValidDate } from "#lib/domain/date"

/*
 * The day this browser last saved a full copy (DD-258), for _Needs you_'s export reminder. Kept in
 * browser storage beside the theme, never in the repository or a backup: it says what this browser
 * did, not what the records hold. A blocked store reads as never exported and a stamp that can't
 * be written is dropped, so neither breaks the page.
 */

const STORAGE_KEY = "cc:last-export"

/** The day of the last full copy, or null for none (or a value that is not a date). */
export function readLastExport(storage: Storage | undefined = globalThis.localStorage): PlainDate | null {
	try {
		const saved = storage?.getItem(STORAGE_KEY) ?? null
		return saved !== null && isValidDate(saved) ? saved : null
	} catch {
		return null
	}
}

/** Stamps `day` as the last full copy. */
export function markExported(day: PlainDate, storage: Storage | undefined = globalThis.localStorage): void {
	try {
		storage?.setItem(STORAGE_KEY, day)
	} catch {
		// A blocked store keeps no stamp; the reminder then counts from the copy before.
	}
}
