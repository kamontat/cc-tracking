<script lang="ts">
	/**
	 * The dashboard's _Paid off_ tile (DD-232): a half-ring filled to `pct` (a share, 1 is full;
	 * more is drawn full), its figure inside, a short note under it. With no share, the empty ring
	 * and a dash.
	 */
	interface Props {
		label: string
		pct: number | null
		text: string
		note: string
	}

	const { label, pct, text, note }: Props = $props()

	const fill = $derived(pct === null ? 0 : Math.round(Math.min(1, Math.max(0, pct)) * 100))
	const arc = "M 12 52 A 38 38 0 0 1 88 52"
</script>

<div class="gauge" data-field="paid-off">
	<span class="gauge__label">{label}</span>
	<svg viewBox="0 0 100 58" role="img" aria-label="{label}: {text}">
		<path class="gauge__track" d={arc} pathLength="100" stroke-width="10" />
		{#if pct !== null}
			<path class="gauge__value" d={arc} pathLength="100" stroke-width="10" stroke-dasharray="{fill} 100" />
		{/if}
		<text x="50" y="50" text-anchor="middle" font-size="20">{text}</text>
	</svg>
	{#if note}
		<small class="gauge__note">{note}</small>
	{/if}
</div>

<style>
	.gauge {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		align-items: center;
		min-inline-size: 0;
		padding: var(--cc-space-3);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.gauge__label {
		align-self: flex-start;
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	svg {
		inline-size: var(--cc-dash-gauge-width);
		overflow: visible;
	}

	path {
		fill: none;
		stroke-linecap: round;
	}

	.gauge__track {
		stroke: var(--cc-surface-sunken);
	}

	.gauge__value {
		stroke: var(--cc-accent);
	}

	text {
		font-weight: 700;
		fill: var(--cc-text);
	}

	.gauge__note {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
	}

	@media (forced-colors: active) {
		.gauge__value {
			stroke: CanvasText;
		}
	}
</style>
