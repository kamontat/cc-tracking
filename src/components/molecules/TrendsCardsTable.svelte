<script lang="ts">
	import type { GroupColor } from "#lib/domain/group-color"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import Sparkline from "#components/atoms/Sparkline.svelte"
	import { getLocale, subscribe, t } from "#lib/i18n/index"

	/**
	 * The _Trends_ dashboard's cards (DD-232): a row a card, its name and limit group in the group's
	 * colour, what it spent over the range, its purchases month by month as a line, the share paid
	 * off, and what it owes now. The name is a button that opens the card (`onpick`). Too narrow,
	 * the table scrolls sideways in its panel.
	 */
	type Row = {
		id: string
		name: string
		group: string
		color: GroupColor | null
		spent: string
		series: number[]
		paidOff: string
		owed: string
	}

	interface Props {
		rows: readonly Row[]
		onpick: (id: string) => void
	}

	const { rows, onpick }: Props = $props()

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<div class="dash-panel cards-table">
	<table>
		<thead>
			<tr>
				<th scope="col">{tr("trends.cards.card")}</th>
				<th scope="col" data-num>{tr("trends.cards.spent")}</th>
				<th scope="col" class="cards-table__spark">{tr("trends.cards.months")}</th>
				<th scope="col" class="cards-table__paid" data-num>{tr("trends.cards.paidOff")}</th>
				<th scope="col" data-num>{tr("trends.cards.owed")}</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.id)}
				<tr data-card={row.id}>
					<td>
						<button type="button" data-g={row.color ?? undefined} onclick={() => onpick(row.id)}>
							<span class="cards-table__who"
								><span class="cards-table__name">{row.name}</span>
								<small>{row.group}</small></span
							>
						</button>
					</td>
					<td data-num>{row.spent}</td>
					<td class="cards-table__spark"><Sparkline values={row.series} group={row.color} area={false} /></td>
					<td class="cards-table__paid" data-num>{row.paidOff}</td>
					<td data-num><b>{row.owed}</b></td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.cards-table {
		container: cards-table / inline-size;
		padding: 0;
		overflow-x: auto;
	}

	table {
		inline-size: 100%;
		min-inline-size: var(--cc-dash-table-min);
		font-size: var(--cc-text-sm);
		font-variant-numeric: tabular-nums;
		border-collapse: collapse;
	}

	th {
		padding: var(--cc-space-2) var(--cc-space-3);
		font-weight: 600;
		color: var(--cc-text-muted);
		text-align: start;
	}

	td {
		padding: var(--cc-space-1) var(--cc-space-3);
		border-block-start: var(--cc-border-width) solid var(--cc-border);
	}

	[data-num] {
		text-align: end;
		white-space: nowrap;
	}

	.cards-table__spark {
		inline-size: 25%;
		block-size: var(--cc-dash-spark-height);
	}

	.cards-table__who {
		display: flex;
		flex-flow: row wrap;
		gap: 0 var(--cc-space-2);
		align-items: baseline;
		min-inline-size: 0;
	}

	/* Narrow, the month-by-month line goes, so the amounts fit without scrolling. */
	@container cards-table (max-width: 32rem) {
		table {
			min-inline-size: 0;
		}

		.cards-table__spark {
			display: none;
		}

		.cards-table__who {
			flex-direction: column;
			align-items: flex-start;
		}
	}

	/* Narrower still, the share paid off goes too (the Paid off gauge has it for every card). */
	@container cards-table (max-width: 26rem) {
		.cards-table__paid {
			display: none;
		}

		th,
		td {
			padding-inline: var(--cc-space-2);
		}
	}

	/* `.page` outranks app.css's `.page button`. */
	:global(.page) .cards-table button {
		display: inline-flex;
		flex-direction: row;
		gap: var(--cc-space-2);
		align-items: center;
		min-block-size: var(--cc-control-size);
		padding: 0;
		font: inherit;
		color: var(--cc-text);
		text-align: start;
		background: transparent;
		border: 0;
		box-shadow: none;
	}

	:global(.page) .cards-table button::before {
		flex: none;
		inline-size: var(--cc-space-3);
		block-size: var(--cc-space-3);
		content: "";
		background: var(--g-fg, var(--cc-text-muted));
		border-radius: var(--cc-radius-xs);
	}

	:global(.page) .cards-table button:hover .cards-table__name {
		text-decoration: underline;
	}

	:global(.page) .cards-table button:focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring);
	}

	small {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
	}
</style>
