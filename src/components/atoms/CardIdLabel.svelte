<script lang="ts">
	import type { Card, LimitGroup, OwnerRecord } from "#lib/domain/types"

	import { cardIdOwnerParts } from "#lib/ui/card-label"

	/**
	 * A card on a purchase list, on one line: `10) Krungsri Bangkok (RI)` (`cardIdOwnerParts`).
	 * When the line is too narrow for all of it, the id goes and the name with its holder stays,
	 * cut with an ellipsis if even that is too long; the whole label is the `title`. Its weight is
	 * the caller's (`:global(.card-label)`). No script:
	 * the label wraps in reverse so the id falls onto a second line, which is clipped.
	 */
	interface Props {
		id: string
		card: Card | undefined
		groups?: LimitGroup[]
		owners?: readonly OwnerRecord[]
	}

	const { id, card, groups = [], owners = [] }: Props = $props()

	const parts = $derived(cardIdOwnerParts(id, card, groups, owners))
</script>

<span class="card-label" title={`${parts.id} ${parts.name}`}
	><span class="card-label__id">{parts.id}</span> <span class="card-label__name">{parts.name}</span></span
>

<style>
	/* The name comes first in the wrap order (the id's `order`), so when both don't fit on one
	   line the id wraps to a second line that the one-line height clips. `row-reverse` draws the
	   id before the name when they fit, and `flex-end` keeps both at the line's start. */
	.card-label {
		display: flex;
		flex-flow: row-reverse wrap;
		justify-content: flex-end;
		column-gap: var(--cc-space-1);
		inline-size: 100%;
		max-block-size: 1lh;
		overflow: hidden;
		white-space: nowrap;
	}

	.card-label__id {
		order: 1;
		flex: none;
	}

	.card-label__name {
		min-inline-size: 0;
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
