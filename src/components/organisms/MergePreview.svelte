<script lang="ts">
	import type { MergePreview } from "#lib/ui/merge-preview"

	import ActionRow from "#components/molecules/ActionRow.svelte"
	import { OpenRows } from "#lib/ui/open-row.svelte"

	/**
	 * What Merge would do with a copy (FR-30, DD-241), shown on the restore question: a line of
	 * totals, then one row per kind with its counts and, in front, how many records Merge writes.
	 * A row opens (`ActionRow`, one at a time) on its records grouped by outcome, each named, with
	 * each differing field as it changes or, when this side is kept, as it stands on both sides.
	 * The words come in the reader's language from `mergePreview`; the owner rebuilds it on a
	 * language switch.
	 */
	interface Props {
		preview: MergePreview
		/** Heads the preview, already in the reader's language. */
		heading: string
		/** Said in place of the totals when Merge writes nothing. */
		nothingText: string
		/** "and {count} more", already in the reader's language. */
		moreText: (count: number) => string
	}

	const { preview, heading, nothingText, moreText }: Props = $props()

	let root = $state<HTMLElement | undefined>()
	const rows = new OpenRows("cc-merge-preview", () => root)

	const WRITES = new Set(["added", "updated", "deleted"])
	/** How many records Merge writes for a kind, for the number in front of its row. */
	const writes = (kind: MergePreview["kinds"][number]) =>
		kind.groups
			.filter((group) => WRITES.has(group.outcome))
			.reduce((sum, group) => sum + group.items.length + group.more, 0)
</script>

<section class="m-preview" bind:this={root} aria-label={heading}>
	<p class="m-title">{heading}</p>
	<p class="m-total">{preview.nothing ? nothingText : preview.total}</p>
	<div class="row-panel m-panel">
		{#each preview.kinds as kind (kind.kind)}
			{@const rowId = `kind:${kind.kind}`}
			{@const count = writes(kind)}
			<div data-preview-kind={kind.kind}>
				<ActionRow
					kind="saved"
					id={rowId}
					title={kind.title}
					subtitle={kind.summary}
					detailsId={rows.detailsId(rowId)}
					expanded={rows.isOpen(rowId)}
					ontoggle={() => rows.toggle(rowId)}>
					{#snippet lead()}
						<span class="m-count" data-numeric data-zero={count === 0 ? "" : undefined}>{count}</span>
					{/snippet}
					{#snippet body()}
						<div class="m-groups">
							{#each kind.groups as group (group.outcome)}
								<div class="m-group" data-outcome={group.outcome}>
									<p class="m-head">{group.heading}</p>
									<ul class="row-panel m-items">
										{#each group.items as item (item.key)}
											<li>
												<span class="m-label">{item.label}</span>
												{#each item.diffs as diff, i (i)}
													<span class="m-diff">{diff}</span>
												{/each}
											</li>
										{/each}
										{#if group.more > 0}
											<li class="m-more">{moreText(group.more)}</li>
										{/if}
									</ul>
								</div>
							{/each}
						</div>
					{/snippet}
				</ActionRow>
			</div>
		{/each}
	</div>
</section>

<style>
	.m-preview {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}

	.m-title {
		font-size: var(--cc-text-xs);
		font-weight: 650;
		letter-spacing: var(--cc-tracking-caps);
		text-transform: uppercase;
		color: var(--cc-text-muted);
	}

	.m-total {
		font-size: var(--cc-text-sm);
		font-weight: 600;
	}

	/* The row panel (app.css `.row-panel`) clips the rows' hover ground at its rounded corners. */
	.m-panel {
		display: flex;
		flex-direction: column;
		overflow: clip;
	}

	/* In front of each row, how many records Merge writes for the kind, where an icon would sit. */
	.m-count {
		display: grid;
		place-items: center;
		inline-size: var(--cc-space-5);
		block-size: var(--cc-space-5);
		font-size: var(--cc-text-xs);
		font-weight: 650;
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.m-count[data-zero] {
		color: var(--cc-text-muted);
	}

	.m-groups {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
		padding-block-end: var(--cc-space-2);
	}

	.m-group {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
	}

	.m-head {
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	.m-items {
		margin: 0;
		list-style: none;
	}

	.m-items li {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		padding-block: var(--cc-space-2);
		font-size: var(--cc-text-sm);
	}

	.m-diff,
	.m-more {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		overflow-wrap: anywhere;
	}
</style>
