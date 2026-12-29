<script lang="ts">
	import type { KindRow } from "#lib/ui/data-panels"

	import ActionRow from "#components/molecules/ActionRow.svelte"
	import { OpenRows } from "#lib/ui/open-row.svelte"

	/**
	 * Kinds as a table (DD-250, DD-253), the one look Restore's preview, Export and Delete share:
	 * one row per kind in a row panel, its count first in the count badge, its name, and a muted
	 * line when it has one. A row given its records opens on them (`ActionRow`, one open at a
	 * time): each with a bar and a badge in its action's colour (`act`), its name, why, each field
	 * that changes and what it costs, then *and N more* past the shown ones. A row with no records
	 * given stays a plain row.
	 */
	interface Props {
		rows: readonly KindRow[]
		/** Names the details regions, so two tables on a page never share one. */
		name: string
		/** *and N more*, in the reader's language. */
		moreLabel?: (count: number) => string
	}

	const { rows, name, moreLabel = (count) => `+${count}` }: Props = $props()

	let root = $state<HTMLElement | undefined>()
	// The name is fixed for the table's life: it only keeps its ids apart from another table's.
	// svelte-ignore state_referenced_locally
	const open = new OpenRows(`cc-${name}`, () => root)
</script>

<div class="row-panel r-panel" bind:this={root}>
	{#each rows as row (row.key)}
		{@const rowId = `kind:${row.key}`}
		<div data-kind-row={row.key}>
			{#if row.items}
				{@const items = row.items}
				<ActionRow
					kind="saved"
					id={rowId}
					title={row.title}
					subtitle={row.sub ?? ""}
					detailsId={open.detailsId(rowId)}
					expanded={open.isOpen(rowId)}
					ontoggle={() => open.toggle(rowId)}>
					{#snippet lead()}
						<span class="count-badge" data-numeric>{row.count.toLocaleString("en-US")}</span>
					{/snippet}
					{#snippet body()}
						<ul class="r-items">
							{#each items as item (item.key)}
								<li data-act={item.act}>
									<span class="r-mark"></span>
									<div class="r-text">
										<span class="r-label">{item.label}</span>
										{#if item.reason}
											<span class="r-reason">{item.reason}</span>
										{/if}
										{#each item.diffs ?? [] as diff, i (i)}
											<span class="r-diff">{diff}</span>
										{/each}
										{#if item.warning}
											<span class="r-warning">{item.warning}</span>
										{/if}
									</div>
									<span class="r-badge">{item.badge}</span>
								</li>
							{/each}
							{#if row.more}
								<li class="r-more">{moreLabel(row.more)}</li>
							{/if}
						</ul>
					{/snippet}
				</ActionRow>
			{:else}
				<div class="kind-row">
					<span class="count-badge" data-numeric>{row.count.toLocaleString("en-US")}</span>
					<span class="kind-row__text">
						<b>{row.title}</b>
						{#if row.sub}
							<small>{row.sub}</small>
						{/if}
					</span>
				</div>
			{/if}
		</div>
	{/each}
</div>

<style>
	/* Each action's colour: its bar on a record and its badge. */
	[data-act="add"] {
		--r-ink: var(--cc-accent);
		--r-ground: var(--cc-accent-surface);
	}

	[data-act="update"] {
		--r-ink: var(--cc-warning);
		--r-ground: var(--cc-warning-surface);
	}

	[data-act="archive"] {
		--r-ink: var(--cc-text-muted);
		--r-ground: var(--cc-surface-sunken);
	}

	[data-act="delete"] {
		--r-ink: var(--cc-danger);
		--r-ground: var(--cc-danger-surface);
	}

	[data-act="keep"] {
		--r-ink: var(--cc-text-muted);
		--r-ground: var(--cc-surface-sunken);
	}

	[data-act="same"] {
		--r-ink: var(--cc-border);
		--r-ground: transparent;
	}

	/* Compact: the kind heads tighter, and a kind's records the panel's full width, not lined up
	   past the count (ActionRow's `--a-lead-inline`, which a host may set). */
	.r-panel {
		display: flex;
		flex-direction: column;
		overflow: clip;
	}

	.r-panel :global(.a-wrap) {
		--a-lead-inline: 0px;
	}

	.r-panel :global(.a-hit) {
		padding-block: var(--cc-space-2);
	}

	/* With the head's own padding: about a line's gap above the first record, a little more below
	   the last before the next kind. */
	.r-panel :global(.a-details) {
		padding-block: var(--cc-space-1) var(--cc-space-3);
	}

	/* The drawer's own padding spaces the list from the head and the next row; the first and
	   last records add none of theirs. */
	.r-items {
		display: flex;
		flex-direction: column;
		margin: 0;
		list-style: none;
	}

	.r-items li {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-2);
		align-items: flex-start;
		padding-block: var(--cc-space-2);
		font-size: var(--cc-text-sm);
	}

	.r-items li + li {
		border-top: var(--cc-border-width) solid var(--cc-border);
	}

	.r-items > li:first-child {
		padding-block-start: 0;
	}

	.r-items > li:last-child {
		padding-block-end: 0;
	}

	/* The action's bar down the record's start edge. */
	.r-mark {
		flex: none;
		align-self: stretch;
		inline-size: var(--cc-space-1);
		background: var(--r-ink);
		border-radius: var(--cc-radius-sm);
	}

	.r-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: calc(var(--cc-space-1) / 2);
		min-inline-size: 0;
	}

	.r-label {
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.r-reason,
	.r-diff,
	.r-more {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		overflow-wrap: anywhere;
	}

	.r-warning {
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-danger);
	}

	.r-badge {
		flex: none;
		padding: 0 var(--cc-space-2);
		font-size: var(--cc-text-xs);
		font-weight: 650;
		color: var(--r-ink);
		background: var(--r-ground);
		border-radius: var(--cc-radius-pill);
	}

	[data-act="keep"] .r-badge,
	[data-act="archive"] .r-badge {
		color: var(--cc-text);
	}

	[data-act="same"] .r-badge {
		color: var(--cc-text-muted);
		box-shadow: inset 0 0 0 var(--cc-border-width) var(--cc-border);
	}

	/* A row with nothing to open: the same count, name and line, as a plain row. */
	.kind-row {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-3);
		padding-block: var(--cc-space-2);
	}

	.kind-row__text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-inline-size: 0;
	}

	.kind-row__text b {
		font-weight: 650;
	}

	.kind-row__text small {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		overflow-wrap: anywhere;
	}
</style>
