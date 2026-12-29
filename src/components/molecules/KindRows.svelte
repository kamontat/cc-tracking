<script lang="ts">
	/**
	 * What a data panel would carry or delete (DD-253), kind by kind: one row per kind in a row
	 * panel, its count first in the count badge and a muted line under its name, as Restore's
	 * preview draws a kind (`RestorePreview`) without opening.
	 */
	interface Props {
		rows: readonly { key: string; title: string; count: number; sub?: string }[]
	}

	const { rows }: Props = $props()
</script>

<div class="row-panel kind-rows">
	{#each rows as row (row.key)}
		<div class="kind-row" data-kind-row={row.key}>
			<span class="count-badge" data-numeric>{row.count.toLocaleString("en-US")}</span>
			<span class="kind-row__text">
				<b>{row.title}</b>
				{#if row.sub}
					<small>{row.sub}</small>
				{/if}
			</span>
		</div>
	{/each}
</div>

<style>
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
