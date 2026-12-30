<script lang="ts">
	import type { GroupColor } from "#lib/domain/group-color"

	/**
	 * A share of a whole as a ring (DD-232: _Spend by limit group_): a slice a part, largest first
	 * from the top, clockwise, each in its group's colour with a hairline gap between, and named
	 * beside the ring with its share, so no slice is told by colour alone.
	 */
	type Slice = { key: string; label: string; amount: string; share: number; group: GroupColor | null }

	interface Props {
		title: string
		slices: readonly Slice[]
		/** What the panel says with no slices. */
		empty: string
	}

	const { title, slices, empty }: Props = $props()

	const percent = (share: number) => `${Math.round(share * 100)}%`
	const num = (n: number) => String(Math.round(n * 100) / 100)

	/** Each slice's dash and where it starts, a unit's gap after it while there is more than one. */
	const arcs = $derived.by(() => {
		const gap = slices.length > 1 ? 1 : 0
		let at = 0
		return slices.map((slice) => {
			const length = Math.max(0, slice.share * 100 - gap)
			const arc = { ...slice, dash: `${num(length)} ${num(100 - length)}`, offset: num(-at) }
			at += slice.share * 100
			return arc
		})
	})
	const named = $derived(slices.map((s) => `${s.label}: ${s.amount}, ${percent(s.share)}`).join("; "))
</script>

<section class="dash-panel donut">
	<h2 class="dash-panel__title">{title}</h2>
	{#if slices.length === 0}
		<p class="dash-empty">{empty}</p>
	{:else}
		<div class="donut__body">
			<svg viewBox="0 0 42 42" role="img" aria-label={named}>
				{#each arcs as arc (arc.key)}
					<circle
						cx="21"
						cy="21"
						r="15.915"
						stroke-width="7"
						data-g={arc.group ?? undefined}
						stroke-dasharray={arc.dash}
						stroke-dashoffset={arc.offset}>
						<title>{arc.label}: {arc.amount}</title>
					</circle>
				{/each}
			</svg>
			<ul class="donut__legend">
				{#each slices as slice (slice.key)}
					<li data-g={slice.group ?? undefined}>
						<span class="donut__name">{slice.label}</span>
						<b>{percent(slice.share)}</b>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</section>

<style>
	.donut__body {
		display: flex;
		flex-flow: row wrap;
		flex: 1;
		gap: var(--cc-space-4);
		align-items: center;
		justify-content: center;
	}

	svg {
		inline-size: var(--cc-dash-donut-size);
		block-size: var(--cc-dash-donut-size);
		rotate: -90deg;
	}

	circle {
		fill: none;
		stroke: var(--g-fg, var(--cc-text-muted));
	}

	.donut__legend {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		font-size: var(--cc-text-sm);
		list-style: none;
	}

	.donut__legend li {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-2);
		align-items: center;
	}

	.donut__legend li::before {
		flex: none;
		inline-size: var(--cc-space-3);
		block-size: var(--cc-space-3);
		content: "";
		background: var(--g-fg, var(--cc-text-muted));
		border-radius: var(--cc-radius-xs);
	}

	.donut__name {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.donut__legend b {
		font-variant-numeric: tabular-nums;
	}

	@media (forced-colors: active) {
		circle {
			stroke: CanvasText;
		}

		.donut__legend li::before {
			forced-color-adjust: none;
			background: CanvasText;
		}
	}
</style>
