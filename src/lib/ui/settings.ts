import type { DataScope } from "#lib/domain/data-scope"
import type { LocationRecord, OwnerRecord } from "#lib/domain/types"
import type { Repository } from "#lib/storage/repository"
import type { Backup } from "#lib/storage/transfer-backup"

import { isEverything } from "#lib/domain/data-scope"
import { isBuiltInLocation } from "#lib/domain/locations"
import { sortOwners } from "#lib/domain/owner"
import { purchasePlaces } from "#lib/i18n/format"
import { t } from "#lib/i18n/index"
import { exportBackup } from "#lib/storage/transfer-backup"

/**
 * The name a backup file saved at `now` gets: the UTC date it was exported on, and for a partial
 * copy (DD-253) `cards` when it holds only cards, else `part`.
 */
export function backupFilename(now: Date, scope?: DataScope): string {
	const day = now.toISOString().slice(0, 10)
	if (!scope || isEverything(scope)) return `cc-tracking-${day}.json`
	const cardsOnly = scope.kinds.length === 1 && scope.kinds[0] === "cards" && !scope.from && !scope.to
	return `cc-tracking-${cardsOnly ? "cards" : "part"}-${day}.json`
}

/** A backup as a file: indented JSON, named for its day and scope. */
export const backupFile = (backup: Backup): { filename: string; text: string } => ({
	text: JSON.stringify(backup, null, 2),
	filename: backupFilename(new Date(backup.exportedAt), backup.scope),
})

/**
 * Turns a repository's contents, as far as `scope` reaches, into a backup file's text and
 * filename. Split out from the click handler because `URL.createObjectURL` and a synthetic `<a>`
 * click aren't meaningfully testable outside a browser; this half is.
 */
export async function prepareBackupFile(
	repo: Repository,
	now: Date = new Date(),
	scope?: DataScope,
): Promise<{ filename: string; text: string }> {
	return backupFile(await exportBackup(repo, now, scope))
}

/**
 * The Locations row's muted line: how many places, and which of them take purchases. The
 * built-in Unknown place is not counted: it is always there and never one the reader chose.
 */
export function locationsSummary(all: LocationRecord[]): string {
	const records = all.filter((record) => !isBuiltInLocation(record.id))
	const places = purchasePlaces(records)
	const count =
		records.length === 1
			? t("settings.locations.count.one")
			: t("settings.locations.count.many", { count: records.length })
	const takers =
		places.length === 0
			? t("settings.locations.takes.none")
			: t(places.length === 1 ? "settings.locations.takes.one" : "settings.locations.takes.many", {
					places: places.join(", "),
				})
	return t("settings.locations.summary", { count, takers })
}

/** The Owners row's muted line: every owner's name, A to Z. */
export const ownersSummary = (records: readonly OwnerRecord[]): string =>
	sortOwners(records)
		.map((record) => record.name)
		.join(", ")
