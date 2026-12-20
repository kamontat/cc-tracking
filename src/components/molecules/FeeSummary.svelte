<script lang="ts">
	import type { FeeProgress } from "#lib/domain/annual-fee"
	import type { PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import { feeState } from "#lib/domain/annual-fee"
	import { displayDate, monthName } from "#lib/domain/date"
	import { formatAmount } from "#lib/domain/money"
	import { getLocale, subscribe, t } from "#lib/i18n/index"

	/**
	 * A card's annual fee summed up (DD-235): the amount and the month it is billed in, with a tag
	 * for where it stands (waived, not yet, can't be, or charged this month when the year ended
	 * unmet); the fee year, with the days left while a waiver is still to meet; and while it can be
	 * waived, one row per condition (times, spend, shops), each tagged met or not in words and
	 * colour (UI-07), times and spend with a thin bar of how far along.
	 */
	interface Props {
		progress: FeeProgress
		/** The day the progress was counted on. */
		today?: PlainDate | undefined
	}

	const { progress }: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	type Tag = "met" | "pending" | "fixed" | "charged"

	const state = $derived.by((): Tag => {
		const plain = feeState(progress) ?? "fixed"
		return plain === "pending" && progress.year.billing ? "charged" : plain
	})

	const billed = $derived(
		tr("fee.billed", {
			amount: formatAmount(progress.fee.amount),
			month: monthName(`${progress.year.billMonth}-01`, lang),
		}),
	)

	const year = $derived.by(() => {
		const span = tr("fee.year", {
			from: displayDate(progress.year.from, lang),
			to: displayDate(progress.year.to, lang),
		})
		if (progress.year.billing || !progress.waivable || progress.met) return span
		const left = progress.daysLeft === 1 ? tr("fee.daysLeft.one") : tr("fee.daysLeft.many", { days: progress.daysLeft })
		return `${span} · ${left}`
	})

	type Row = { condition: "times" | "spend" | "merchants"; text: string; met: boolean; share?: number }

	const share = (done: number, need: number) => (need > 0 ? Math.min(100, Math.max(0, (done / need) * 100)) : 100)

	const rows = $derived.by((): Row[] => {
		const list: Row[] = []
		const { times, spend, merchants } = progress
		if (times)
			list.push({
				condition: "times",
				text: tr("fee.times", { done: times.done, need: times.need }),
				met: times.met,
				share: share(times.done, times.need),
			})
		if (spend)
			list.push({
				condition: "spend",
				text: tr("fee.spend", { done: formatAmount(spend.done), need: formatAmount(spend.need) }),
				met: spend.met,
				share: share(spend.done, spend.need),
			})
		if (merchants)
			list.push({
				condition: "merchants",
				text: merchants.met
					? tr("fee.merchants.used", { names: merchants.used.join(", ") })
					: tr("fee.merchants.none", { names: merchants.names.join(", ") }),
				met: merchants.met,
			})
		return list
	})

	const TAG_KEYS: Record<Tag, MessageKey> = {
		met: "fee.state.met",
		pending: "fee.state.pending",
		fixed: "fee.state.fixed",
		charged: "fee.state.charged",
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<div class="fee-summary">
	<p class="fee-summary__head">
		<b class="fee-summary__billed" data-numeric>{billed}</b>
		<span class="fee-summary__tag" data-fee-state={state}>{tr(TAG_KEYS[state])}</span>
	</p>
	<p class="fee-summary__year">{year}</p>
	{#if progress.waivable}
		{#if rows.length >= 2}
			<p class="fee-summary__match">
				{tr(progress.fee.waive?.match === "any" ? "fee.match.any" : "fee.match.all")}
			</p>
		{/if}
		<ul class="row-panel fee-summary__rows">
			{#each rows as row (row.condition)}
				<li data-condition={row.condition}>
					<span class="fee-summary__line">
						<span class="fee-summary__what">{row.text}</span>
						<span class="fee-summary__tag" data-met={row.met ? "true" : "false"}>
							{tr(row.met ? "fee.condition.met" : "fee.condition.notMet")}
						</span>
					</span>
					{#if row.share !== undefined}
						<span class="fee-summary__bar" data-met={row.met ? "true" : "false"} role="presentation">
							<span style:inline-size="{row.share}%"></span>
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.fee-summary {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		min-inline-size: 0;
	}

	.fee-summary p {
		margin: 0;
		line-height: var(--cc-leading);
	}

	.fee-summary__head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--cc-space-2);
		font-size: var(--cc-text-md);
		color: var(--cc-text);
	}

	.fee-summary__billed {
		font-weight: 650;
	}

	.fee-summary__year,
	.fee-summary__match {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	/* A tag in words and colour (UI-07): the fee's state in the head, a condition's at its row's end. */
	.fee-summary__tag {
		display: inline-block;
		flex: none;
		padding: 0 var(--cc-space-2);
		font-size: var(--cc-text-xs);
		font-weight: 600;
		line-height: var(--cc-leading);
		white-space: nowrap;
		color: var(--cc-text-muted);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-pill);
	}

	.fee-summary__tag[data-fee-state="met"],
	.fee-summary__tag[data-met="true"] {
		color: var(--cc-success);
		background: var(--cc-accent-surface);
	}

	.fee-summary__tag[data-fee-state="pending"],
	.fee-summary__tag[data-met="false"] {
		color: var(--cc-warning);
		background: var(--cc-warning-surface);
	}

	.fee-summary__tag[data-fee-state="charged"] {
		color: var(--cc-danger);
		background: var(--cc-danger-surface);
	}

	.fee-summary__rows {
		display: flex;
		flex-direction: column;
		margin: 0;
		list-style: none;
	}

	.fee-summary__rows > li {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		padding-block: var(--cc-space-3);
	}

	.fee-summary__line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-3);
		font-size: var(--cc-text-sm);
		line-height: var(--cc-leading);
		color: var(--cc-text);
	}

	.fee-summary__what {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	/* The thin bar of how far along, drawn like the card tile's rail. */
	.fee-summary__bar {
		display: block;
		block-size: var(--cc-space-1);
		overflow: hidden;
		background: color-mix(in oklab, var(--cc-text) 10%, transparent);
		border-radius: var(--cc-radius-pill);
	}

	.fee-summary__bar > span {
		display: block;
		block-size: 100%;
		background: var(--cc-warning);
	}

	.fee-summary__bar[data-met="true"] > span {
		background: var(--cc-success);
	}
</style>
