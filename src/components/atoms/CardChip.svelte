<script lang="ts">
	import type { Card, LimitGroup, OwnerRecord } from "#lib/domain/types"

	import { cardHolder, groupColor } from "#lib/ui/card-label"

	/**
	 * A purchase list's card chip (UI-14): the holder (`cardHolder`) over the last 4, on the
	 * group's colour (app.css's `.mini[data-owner]`). A card with no holder is the plain chip; a
	 * card no longer stored is an empty one, hidden from a screen reader.
	 */
	interface Props {
		card: Card | undefined
		groups?: LimitGroup[]
		owners?: readonly OwnerRecord[]
	}

	const { card, groups = [], owners = [] }: Props = $props()

	const holder = $derived(card ? cardHolder(card, groups, owners) : null)
</script>

{#if card}
	<span class="mini" data-g={groupColor(card, groups) ?? undefined} data-owner={holder ? "" : undefined}
		>{#if holder}
			<span class="mini__owner">{holder}</span>{" "}
		{/if}{card.last4}</span
	>
{:else}
	<span class="mini" aria-hidden="true"></span>
{/if}
