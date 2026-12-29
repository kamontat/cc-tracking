<script lang="ts">
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { PreviewTab, RestorePreview } from "#lib/ui/restore-preview"

	import ActionRow from "#components/molecules/ActionRow.svelte"
	import { OpenRows } from "#lib/ui/open-row.svelte"
	import { previewTab, RESTORE_ACTIONS, tabCount } from "#lib/ui/restore-preview"

	/**
	 * What restoring a copy does, the same for Merge and Replace (FR-30, DD-250, DD-253): the action
	 * tabs in the filter sheet's tab bar (All, then each of Add, Update, Archive, Delete, Keep and
	 * Same that has records, with its count), then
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

	let picked = $state<PreviewTab>("all")
	/** All, then each action with records in it. */
	const tabs = $derived<PreviewTab[]>(["all", ...RESTORE_ACTIONS.filter((value) => tabCount(preview, value) > 0)])
	/** The picked tab, or All when the picked one is empty (after flipping Merge and Replace). */
	const tab = $derived(picked === "all" || tabCount(preview, picked) > 0 ? picked : "all")
	const kinds = $derived(previewTab(preview, tab))

	const tabLabel = (value: PreviewTab) => tr(value === "all" ? "backup.tab.all" : `backup.action.${value}`)

	let bar = $state<HTMLElement | undefined>()
	/** The tabs are the WAI-ARIA pattern, as the filter sheet's: the arrows, Home and End move and pick. */
	const onkeydown = (event: KeyboardEvent) => {
		const at = tabs.indexOf(tab)
		const next =
			event.key === "ArrowRight"
				? tabs[(at + 1) % tabs.length]
				: event.key === "ArrowLeft"
					? tabs[(at - 1 + tabs.length) % tabs.length]
					: event.key === "Home"
						? tabs[0]
						: event.key === "End"
							? tabs.at(-1)
							: undefined
		if (!next) return
		event.preventDefault()
		picked = next
		bar?.querySelector<HTMLElement>(`[role=tab][data-tab="${next}"]`)?.focus()
	}
	const many = (count: number, one: MessageKey, more: MessageKey) => (count === 1 ? tr(one) : tr(more, { count }))
</script>

<section class="r-preview" bind:this={root}>
	{#if preview.nothing}
		<p class="r-nothing">{tr("backup.preview.nothing")}</p>
	{/if}
	<div class="filter-tabs" role="tablist" aria-label={tr("backup.tabs")} bind:this={bar}>
		{#each tabs as value (value)}
			<button
				type="button"
				role="tab"
				data-tab={value}
				aria-selected={tab === value ? "true" : "false"}
				tabindex={tab === value ? 0 : -1}
				onclick={() => {
					picked = value
				}}
				{onkeydown}>
				{tabLabel(value)}
				<span class="r-n" data-numeric>{tabCount(preview, value)}</span>
			</button>
		{/each}
	</div>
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
							<span class="count-badge" data-numeric>{kind.count}</span>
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

	.r-n {
		font-weight: 500;
		opacity: 0.75;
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
