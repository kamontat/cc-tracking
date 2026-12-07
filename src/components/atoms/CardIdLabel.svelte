<script lang="ts">
	import type { Card, LimitGroup, OwnerRecord } from "#lib/domain/types"

	import { cardHolder, cardIdParts } from "#lib/ui/card-label"

	/**
	 * A card on a purchase list, on one line: `10) Krungsri Bangkok` (`cardIdParts`), then its
	 * holder (`cardHolder`) in a small pill. When the line is too narrow, the id goes first, then
	 * the name is cut with an ellipsis; the pill stays. The whole label is the `title`. The name's
	 * weight is the caller's (`:global(.card-label)`). No script: the id and name wrap in reverse
	 * so the id falls onto a second line, which is clipped.
	 */
	interface Props {
		id: string
		card: Card | undefined
		groups?: LimitGroup[]
		owners?: readonly OwnerRecord[]
	}

	const { id, card, groups = [], owners = [] }: Props = $props()

	const parts = $derived(cardIdParts(id, card))
	const holder = $derived(card ? cardHolder(card, groups, owners) : null)
	const title = $derived(`${parts.id} ${parts.name}${holder ? ` (${holder})` : ""}`)
</script>

<span class="card-label" {title}
	><span class="card-label__fit"
		><span class="card-label__id">{parts.id}</span> <span class="card-label__name">{parts.name}</span></span
	>{#if holder}
		{" "}<span class="card-label__holder">{holder}</span>
	{/if}</span
>

<style>
	.card-label {
		display: flex;
		align-items: baseline;
		gap: var(--cc-space-2);
		inline-size: 100%;
		min-inline-size: 0;
	}

	/* The name comes first in the wrap order (the id's `order`), so when both don't fit on one
	   line the id wraps to a second line that the one-line height clips. `row-reverse` draws the
	   id before the name when they fit, and `flex-end` keeps both at the line's start. */
	.card-label__fit {
		display: flex;
		flex: 0 1 auto;
		flex-flow: row-reverse wrap;
		justify-content: flex-end;
		column-gap: var(--cc-space-1);
		min-inline-size: 0;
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

	/* The holder: a quiet outlined pill, outlined so it holds on a hovered row's sunken ground. A
	   very long holder is cut too, but never below half the line. */
	.card-label__holder {
		flex: none;
		max-inline-size: 50%;
		padding: 0 var(--cc-space-2);
		overflow: hidden;
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-pill);
	}
</style>
