import type { Repository } from "#lib/storage/repository"

import { UNKNOWN_LOCATION } from "#lib/domain/locations"

/**
 * Keeps the built-in Unknown place stored exactly as built (DR-14): writes it, raw, when it is
 * missing or differs (a place the reader added as "Unknown" before it was built in has the same
 * id, and becomes it). Writes nothing when it is already right, so its stamp stays. Runs at
 * startup, after a restore and after a reset.
 */
export async function ensureUnknownLocation(repo: Repository): Promise<void> {
	const stored = (await repo.listLocations()).find((record) => record.id === UNKNOWN_LOCATION.id)
	if (stored && stored.name === UNKNOWN_LOCATION.name && stored.takesPurchases === UNKNOWN_LOCATION.takesPurchases)
		return
	await repo.saveLocation({ ...UNKNOWN_LOCATION }, { raw: true })
}
