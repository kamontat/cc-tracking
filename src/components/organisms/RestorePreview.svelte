<script lang="ts">
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { PreviewTab, RestorePreview } from "#lib/ui/restore-preview"

	import KindRows from "#components/organisms/KindRows.svelte"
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

<section class="r-preview">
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
		<KindRows
			name="restore-preview"
			rows={kinds.map((kind) => ({
				key: kind.kind,
				title: kind.title,
				count: kind.count,
				more: kind.more,
				items: kind.items.map((item) => ({
					key: item.key,
					act: item.action,
					badge: tr(`backup.action.${item.action}`),
					label: item.label,
					diffs: item.diffs,
					...(item.reason ? { reason: item.reason } : {}),
					...(item.warning ? { warning: item.warning } : {}),
				})),
			}))}
			moreLabel={(count) => tr("backup.preview.more", { count })} />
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
