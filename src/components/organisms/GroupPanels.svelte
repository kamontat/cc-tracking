<script lang="ts">
	import type { GroupPanel } from "#lib/domain/cards-view"
	import type { LimitsSection } from "#lib/domain/limits-view"
	import type { OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import { patternOf, toGroupColor } from "#lib/domain/group-color"
	import { limitLevel } from "#lib/domain/limits-view"
	import { formatAmount } from "#lib/domain/money"
	import { ownerName, ownerOf } from "#lib/domain/owner"
	import { getLocale, subscribe, t } from "#lib/i18n/index"

	/**
	 * The Limits tab's groups (RD-22, DD-255), a card list in sections (`limitsSections`): by account
	 * holder or by status, each headed by its name, how many limits and cards, and their room; not
	 * grouped, one list with no head. A compact tile per group, on its colour's soft tint: line 1 its
	 * mark (colour and pattern, DD-254), `name (holder)` and the room; line 2 the bar, split into
	 * each card's own use, with *Getting full* or *Over limit* and `N% of ฿limit`; then its cards, wrapping
	 * as they fit (the last-4 chip, `id) name`, its use). A tile is a button that calls
	 * `onopengroup` with the group's id, the one open in the detail panel marked (`current`). With
	 * no group, `empty` says why.
	 */
	interface Props {
		sections: LimitsSection[]
		/** The stored owners, to name each holder by its record (RD-30). */
		owners?: readonly OwnerRecord[]
		/** What to say when there is no group: none yet, or none matches. */
		empty: string
		/** The group open in the detail panel now (`aria-current`). */
		current?: string | null | undefined
		/** A tile was tapped: open its group. */
		onopengroup: (id: string) => void
	}

	const { sections, owners = [], empty, current = null, onopengroup }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const SECTION_NAMES = {
		over: "limits.section.over",
		high: "limits.section.high",
		within: "limits.section.within",
	} as const satisfies Record<string, MessageKey>

	const sectionName = (section: LimitsSection) =>
		section.kind === "holder"
			? ownerName(section.key, owners)
			: tr(SECTION_NAMES[section.key as keyof typeof SECTION_NAMES])

	const sectionCount = (section: LimitsSection) => {
		const limits = section.panels.length
		const cards = section.cardCount ?? 0
		return tr("limits.section.count", {
			limits: limits === 1 ? tr("limits.count.one") : tr("limits.count.many", { count: limits }),
			cards: cards === 1 ? tr("cards.page.count.one") : tr("cards.page.count.many", { count: cards }),
		})
	}

	const sectionSum = (section: LimitsSection) => {
		const limit = section.limit ?? 0
		const room = section.room ?? 0
		const pct = limit > 0 ? Math.round(((limit - room) / limit) * 100) : 0
		return tr("limits.section.sum", { room: formatAmount(room), limit: formatAmount(limit), pct })
	}

	/** Each card's share of the bar: its use over the limit, or over the whole use once past it. */
	const segments = (panel: GroupPanel) => {
		const total = panel.cards.reduce((sum, c) => sum + Math.max(0, c.used), 0)
		const scale = Math.max(panel.limit, total)
		return panel.cards
			.map((c, index) => ({ index, used: c.used }))
			.filter((c) => c.used > 0 && scale > 0)
			.map((c, shade) => ({ width: `${Math.round((c.used / scale) * 1000) / 10}%`, shade: Math.min(shade, 3) }))
	}

	const WORDS = { over: "limits.section.over", high: "limits.section.high" } as const satisfies Record<
		string,
		MessageKey
	>

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<div class="group-panels">
	{#if sections.length === 0}
		<p class="empty">{empty}</p>
	{:else}
		{#each sections as section (section.key)}
			<section class="lsec" data-section={section.key}>
				{#if section.kind !== "none"}
					<div class="lsec-head">
						<h2>{sectionName(section)} <small>{sectionCount(section)}</small></h2>
						<p class="lsec-sum" data-numeric>{sectionSum(section)}</p>
					</div>
				{/if}
				<div class="ltiles">
					<!-- Unkeyed: a group id is unique in the store, but nothing here relies on it. -->
					{#each section.panels as panel}
						{@const group = panel.group}
						{@const color = toGroupColor(group.color) ?? undefined}
						{@const pattern = color && patternOf(group) !== "plain" ? patternOf(group) : undefined}
						{@const level = limitLevel(panel)}
						<button
							type="button"
							class="ltile"
							data-group={group.id}
							data-g={color}
							data-p={pattern}
							aria-current={group.id === current ? "true" : undefined}
							onclick={() => onopengroup(group.id)}>
							<span class="lhead">
								<span
									class="gmark"
									data-g={color}
									data-p={color ? patternOf(group) : undefined}
									aria-hidden="true"></span>
								<span class="lname">{group.name} <small>({ownerName(ownerOf(group), owners)})</small></span>
								<span class="lroom" data-numeric data-over={panel.room < 0 ? "" : undefined}
									>{formatAmount(panel.room)}</span
								>
							</span>
							<span class="lbar-row">
								<span class="lbar" data-level={level} aria-hidden="true">
									{#each segments(panel) as seg}
										<span data-shade={seg.shade} style:inline-size={seg.width}></span>
									{/each}
								</span>
								{#if level !== "within"}
									<span class="lword" data-level={level}>{tr(WORDS[level])}</span>
								{/if}
								<span class="lpct" data-numeric
									>{tr("limits.tile.pct", { pct: panel.usedPct, limit: formatAmount(panel.limit) })}</span
								>
							</span>
							{#if panel.cards.length > 0}
								<span class="lcards">
									{#each panel.cards as entry (entry.card.id)}
										<span class="lcard" data-archived={entry.card.archived ? "" : undefined}>
											<span class="mini" data-g={color} data-p={pattern}>{entry.card.last4}</span>
											<span class="lcard-name" title={entry.card.archived ? tr("cards.archived") : undefined}
												>{entry.card.id}) {entry.card.name}</span
											>
											<span class="lcard-use" data-numeric>{entry.used > 0 ? formatAmount(entry.used) : "—"}</span>
										</span>
									{/each}
								</span>
							{/if}
						</button>
					{/each}
				</div>
			</section>
		{/each}
	{/if}
</div>

<style>
	.group-panels {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-5);
		min-inline-size: 0;
	}

	.lsec {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}

	.lsec-head h2 {
		margin: 0;
		font-size: var(--cc-text-lg);
	}

	.lsec-head small {
		margin-inline-start: var(--cc-space-2);
		font-size: var(--cc-text-sm);
		font-weight: 400;
		color: var(--cc-text-muted);
	}

	.lsec-sum {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	/* A card list: one tile per group, a column on a phone, as many as fit from 900px. */
	.ltiles {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-2);
	}

	@media (min-width: 900px) {
		.ltiles {
			grid-template-columns: repeat(auto-fill, minmax(var(--cc-limit-tile-min), 1fr));
		}
	}

	/* Two classes out-rank app.css's `.page button`. */
	.ltile {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--cc-space-2);
		box-sizing: border-box;
		inline-size: 100%;
		min-inline-size: 0;
		margin: 0;
		padding: var(--cc-space-2) var(--cc-space-3) var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-sm);
		font-weight: 400;
		line-height: 1.35;
		white-space: normal;
		text-align: start;
		color: var(--cc-text);
		cursor: pointer;
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.ltile:hover {
		background: var(--cc-surface-sunken);
	}

	/* A group with a colour wears its soft tint; hover deepens the edge, never an underline. */
	.ltile[data-g] {
		background: var(--g-soft);
		border-color: color-mix(in oklab, var(--g-fg) 18%, transparent);
	}

	.ltile[data-g]:hover {
		border-color: color-mix(in oklab, var(--g-fg) 55%, transparent);
	}

	/* Its group's pattern (DD-254), faint over the pastel so the figures still read. */
	.ltile[data-p] {
		--g-strength: var(--cc-pattern-ground);
		background-image: var(--g-pattern);
		background-size: var(--g-pattern-size);
	}

	/* The group open in the panel: an accent outline that shifts nothing, as a ticked tile's. */
	.ltile[aria-current="true"] {
		border-color: var(--cc-accent);
		outline: var(--cc-border-width) solid var(--cc-accent);
	}

	.lhead,
	.lbar-row,
	.lcard {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-2);
		min-inline-size: 0;
	}

	.lname {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		font-size: var(--cc-text-md);
		font-weight: 650;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ltile[data-g] .lname {
		color: var(--g-fg);
	}

	.lname small {
		font-size: var(--cc-text-sm);
		font-weight: 400;
		color: var(--cc-text-muted);
	}

	.lroom {
		font-size: var(--cc-text-lg);
		font-weight: 760;
		white-space: nowrap;
	}

	.lroom[data-over] {
		color: var(--cc-danger);
	}

	/* The bar: each card's own use, in the group's ink, a step lighter per card. */
	.lbar {
		display: flex;
		flex: 1;
		flex-direction: row;
		gap: calc(var(--cc-border-width) * 2);
		min-inline-size: var(--cc-space-7);
		block-size: calc(var(--cc-space-1) * 1.5);
		overflow: hidden;
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-pill);
	}

	.lbar > span {
		display: block;
		flex: none;
		block-size: 100%;
		background: var(--g-fg, var(--cc-text-muted));
	}

	.lbar > span[data-shade="1"] {
		opacity: 0.7;
	}

	.lbar > span[data-shade="2"] {
		opacity: 0.5;
	}

	.lbar > span[data-shade="3"] {
		opacity: 0.35;
	}

	.lbar[data-level="over"] {
		outline: var(--cc-rule-width) solid var(--cc-danger);
		outline-offset: var(--cc-border-width);
	}

	.lword {
		padding: 0 var(--cc-space-2);
		font-size: var(--cc-text-xs);
		font-weight: 650;
		white-space: nowrap;
		border-radius: var(--cc-radius-pill);
	}

	.lword[data-level="high"] {
		color: var(--cc-warning);
		background: var(--cc-warning-surface);
	}

	.lword[data-level="over"] {
		color: var(--cc-danger);
		background: var(--cc-danger-surface);
	}

	.lpct {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		white-space: nowrap;
	}

	/* Its cards, each sized to its words and wrapping, so no name is cut short. */
	.lcards {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: calc(var(--cc-space-1) / 2) var(--cc-space-4);
		font-size: var(--cc-text-xs);
	}

	.lcard {
		gap: var(--cc-space-1);
		white-space: nowrap;
	}

	/* The last-4 chip at the line's height, its digits centred, not the card's chip. */
	.lcard .mini {
		place-items: center;
		inline-size: auto;
		block-size: auto;
		padding: calc(var(--cc-space-1) / 2) var(--cc-space-1);
	}

	.lcard[data-archived] .lcard-name,
	.lcard-use {
		color: var(--cc-text-muted);
	}

	.empty {
		margin: 0;
		padding: var(--cc-space-4);
		color: var(--cc-text-muted);
		text-align: center;
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-md);
	}

	@media (forced-colors: active) {
		.lbar {
			border: var(--cc-border-width) solid;
		}

		.lbar > span {
			background: CanvasText;
		}
	}
</style>
