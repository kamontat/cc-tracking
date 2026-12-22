<script lang="ts">
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { PreviewTab, RestorePreview } from "#lib/ui/restore-preview"

	import ActionRow from "#components/molecules/ActionRow.svelte"
	import { OpenRows } from "#lib/ui/open-row.svelte"
	import { previewTab, RESTORE_ACTIONS, tabCount } from "#lib/ui/restore-preview"

	/**
	 * What restoring a copy does, the same for Merge and Replace (FR-30, DD-250): a row of action
	 * tabs (All, Add, Update, Delete, Keep, Same, each with its count; one with none is off), then
	 * a row per kind holding records in the tab, closed, its count before its name. A row opens
	 * (`ActionRow`, one at a time) on its records, each marked with its action, why, and each field
	 * that differs. For Replace, what it loses here closes it. The words come in the reader's
	 * language from `restorePreview` and `tr`; the owner rebuilds the preview on a language switch.
	 */
	interface Props {
		preview: RestorePreview
		/** Translates in the reader's language, following a switch. */
		tr: (key: MessageKey, params?: Params) => string
	}

	const { preview, tr }: Props = $props()

	let root = $state<HTMLElement | undefined>()
	const rows = new OpenRows("cc-restore-preview", () => root)

	const TABS: readonly PreviewTab[] = ["all", ...RESTORE_ACTIONS]

	let picked = $state<PreviewTab>("all")
	/** The picked tab, or All when the picked one is empty (after flipping Merge and Replace). */
	const tab = $derived(picked === "all" || tabCount(preview, picked) > 0 ? picked : "all")
	const kinds = $derived(previewTab(preview, tab))

	const tabLabel = (value: PreviewTab) => tr(value === "all" ? "backup.tab.all" : `backup.action.${value}`)
	const many = (count: number, one: MessageKey, more: MessageKey) => (count === 1 ? tr(one) : tr(more, { count }))
</script>

<section class="r-preview" bind:this={root}>
	{#if preview.nothing}
		<p class="r-nothing">{tr("backup.preview.nothing")}</p>
	{/if}
	<fieldset class="r-tabs" aria-label={tr("backup.tabs")}>
		{#each TABS as value (value)}
			{@const count = tabCount(preview, value)}
			<button
				type="button"
				data-variant="quiet"
				data-tab={value}
				aria-pressed={tab === value ? "true" : "false"}
				disabled={value !== "all" && count === 0}
				onclick={() => {
					picked = value
				}}>
				{#if value !== "all"}
					<span class="r-dot" data-act={value}></span>
				{/if}
				{tabLabel(value)}
				<span class="r-n" data-numeric>{count}</span>
			</button>
		{/each}
	</fieldset>
	{#if kinds.length > 0}
		<div class="row-panel r-panel">
			{#each kinds as kind (kind.kind)}
				{@const rowId = `kind:${kind.kind}`}
				<div data-preview-kind={kind.kind}>
					<ActionRow
						kind="saved"
						id={rowId}
						title={kind.title}
						subtitle=""
						detailsId={rows.detailsId(rowId)}
						expanded={rows.isOpen(rowId)}
						ontoggle={() => rows.toggle(rowId)}>
						{#snippet lead()}
							<span class="r-count" data-numeric>{kind.count}</span>
						{/snippet}
						{#snippet body()}
							<ul class="r-items">
								{#each kind.items as item (item.key)}
									<li data-act={item.action}>
										<span class="r-mark"></span>
										<div class="r-text">
											<span class="r-label">{item.label}</span>
											{#if item.reason}
												<span class="r-reason">{item.reason}</span>
											{/if}
											{#each item.diffs as diff, i (i)}
												<span class="r-diff">{diff}</span>
											{/each}
											{#if item.warning}
												<span class="r-warning">{item.warning}</span>
											{/if}
										</div>
										<span class="r-badge">{tr(`backup.action.${item.action}`)}</span>
									</li>
								{/each}
								{#if kind.more > 0}
									<li class="r-more">{tr("backup.preview.more", { count: kind.more })}</li>
								{/if}
							</ul>
						{/snippet}
					</ActionRow>
				</div>
			{/each}
		</div>
	{/if}
	{#if preview.strategy === "replace" && (preview.deletes > 0 || preview.overwrites > 0)}
		<p class="r-loss">
			{#if preview.deletes > 0}
				<span>{many(preview.deletes, "backup.loss.deleted.one", "backup.loss.deleted.many")}</span>
			{/if}
			{#if preview.overwrites > 0}
				<span>{many(preview.overwrites, "backup.loss.overwritten.one", "backup.loss.overwritten.many")}</span>
			{/if}
		</p>
	{/if}
</section>

<style>
	.r-preview {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}

	.r-nothing {
		font-size: var(--cc-text-sm);
		font-weight: 600;
	}

	/* The action tabs: small pills, one line from 900px, wrapping onto a second on a phone so none
	   hides off the edge. A fieldset, so they are named as a group; it keeps none of a fieldset's
	   own frame. */
	.r-tabs {
		min-inline-size: 0;
		margin: 0;
		border: 0;
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-1);
		flex-wrap: wrap;
		padding: 0;
	}

	.r-tabs button {
		display: flex;
		flex: none;
		flex-direction: row;
		gap: var(--cc-space-1);
		align-items: center;
		padding: calc(var(--cc-space-1) / 2) var(--cc-space-2);
		font-size: var(--cc-text-xs);
		font-weight: 600;
		white-space: nowrap;
		background: var(--cc-surface);
		border-radius: var(--cc-radius-pill);
	}

	.r-tabs button[aria-pressed="true"] {
		color: var(--cc-surface);
		background: var(--cc-text);
		border-color: var(--cc-text);
	}

	.r-tabs button:disabled {
		opacity: 0.45;
	}

	.r-n {
		font-weight: 500;
		opacity: 0.8;
	}

	/* Each action's colour: its dot on the tab, its bar on a record and its badge. */
	[data-act="add"] {
		--r-ink: var(--cc-accent);
		--r-ground: var(--cc-accent-surface);
	}

	[data-act="update"] {
		--r-ink: var(--cc-warning);
		--r-ground: var(--cc-warning-surface);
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

	.r-dot {
		inline-size: var(--cc-space-2);
		block-size: var(--cc-space-2);
		background: var(--r-ink);
		border-radius: 50%;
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

	/* In front of each row, how many records it holds in the tab, where an icon would sit. */
	.r-count {
		display: grid;
		place-items: center;
		min-inline-size: var(--cc-space-5);
		block-size: var(--cc-space-5);
		padding-inline: var(--cc-space-1);
		font-size: var(--cc-text-xs);
		font-weight: 650;
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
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

	[data-act="keep"] .r-badge {
		color: var(--cc-text);
	}

	[data-act="same"] .r-badge {
		color: var(--cc-text-muted);
		box-shadow: inset 0 0 0 var(--cc-border-width) var(--cc-border);
	}

	.r-loss {
		display: flex;
		flex-direction: column;
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-danger);
		background: var(--cc-danger-surface);
		border-radius: var(--cc-radius-sm);
	}
</style>
