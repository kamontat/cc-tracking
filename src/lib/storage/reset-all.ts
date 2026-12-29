import type { Repository } from "#lib/storage/repository"

import { ensureUnknownLocation } from "#lib/storage/ensure-unknown-location"
import { SEED_KEY, seedLocations } from "#lib/storage/seed-locations"
import { OWNERS_SEED_KEY, seedOwners } from "#lib/storage/seed-owners"

/**
 * Deletes every record (DC-04), then seeds the starting places, the built-in Unknown place and
 * the starting owners again, so Home has places and a new limit group has someone to belong to.
 * Each seed's marker goes first: an in-memory repository's `clearAll` leaves storage alone.
 */
export async function resetAll(repo: Repository, storage: Storage): Promise<void> {
	await repo.clearAll()
	storage.removeItem(SEED_KEY)
	await seedLocations(repo, storage)
	await ensureUnknownLocation(repo)
	storage.removeItem(OWNERS_SEED_KEY)
	await seedOwners(repo, storage)
}
