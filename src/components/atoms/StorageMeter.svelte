<script lang="ts">
	/**
	 * How full browser storage is: a thin rail filled to `share` (0 to 100) in the accent, then warning
	 * from 80% and danger past the estimated cap, as the limit bars are. Screen readers hear
	 * `label`. A share too small to see still fills a sliver, so some use never looks like none.
	 */
	interface Props {
		share: number
		level: "within" | "high" | "over"
		label: string
	}

	const { share, level, label }: Props = $props()

	const fill = $derived(share <= 0 ? 0 : Math.min(100, Math.max(1, share)))
</script>

<span class="storage-meter" role="img" data-share={share} aria-label={label} data-level={level}>
	<span style:inline-size="{fill}%"></span>
</span>

<style>
	.storage-meter {
		display: block;
		block-size: var(--cc-space-1);
		margin-block-start: var(--cc-space-2);
		overflow: hidden;
		background: color-mix(in oklab, var(--cc-text) 10%, transparent);
		border-radius: var(--cc-radius-pill);
	}

	.storage-meter > span {
		display: block;
		block-size: 100%;
		background: var(--cc-accent);
		border-radius: inherit;
	}

	.storage-meter[data-level="high"] > span {
		background: var(--cc-warning);
	}

	.storage-meter[data-level="over"] > span {
		background: var(--cc-danger);
	}
</style>
