<script lang="ts">
	import type { PurgeAge, PurgeKind, PurgeMode } from "#lib/domain/purge"
	import type { PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { PurgedDetail } from "#lib/ui/purge"

	import { onMount } from "svelte"

	import ModalPanel from "#components/molecules/ModalPanel.svelte"
	import { displayDate } from "#lib/domain/date"
	import { formatAmount } from "#lib/domain/money"
	import { messageOf } from "#lib/i18n/error"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { applyPurge, type PurgeData, previewClean, readPurgeData } from "#lib/storage/purge-run"
	import { kindCount, PURGE_AGES } from "#lib/ui/purge"

	/**
	 * *Clean old data* (RD-18, DD-252), in a sheet. A switch picks the way: *Keep balances* (the
	 * paid purchases with the payments that settled them, and the saved lists, each a tick, both
	 * on) or *By type* (purchases, payments and purchase lists, each a tick, none on). Age chips
	 * pick how old (a year by default). Every choice recounts at once from what was read. *Keep
	 * balances* says how many older purchases stay and that no balance moves; *By type* names each
	 * card whose owed or credit would move, and by how much. *Delete N records…* swaps to a second
	 * ask; Yes writes the plan, lets the sheet slide away and calls `onpurged`. Close, Escape and
	 * the backdrop call `onclose`.
	 */
	interface Props {
		repo: Repository
		/** The day the cutoff counts back from. */
		today: PlainDate
		/** The records are gone and the sheet has slid away; the page takes it off screen. */
		onpurged: (detail: PurgedDetail) => void
		/** The reader closed it; the page takes it off screen. */
		onclose: () => void
	}

	const { repo, today, onpurged, onclose }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let sheet: { leave: (then: () => void) => void } | undefined = $state()
	let mode = $state<PurgeMode>("balanced")
	let age = $state<PurgeAge>("1y")
	let pairs = $state(true)
	let lists = $state(true)
	let kinds = $state.raw<ReadonlySet<PurgeKind>>(new Set())
	/** What is stored; null while it is being read. */
	let data = $state.raw<PurgeData | null>(null)
	let asking = $state(false)
	/** Why the write failed, kept raw so a language switch re-translates it. */
	let failure = $state.raw<unknown>(null)
	/** A read or write is under way, or the sheet is leaving: buttons wait and it holds open. */
	let busy = $state(false)

	const preview = $derived(data ? previewClean(data, { age, mode, pairs, lists, kinds }, today) : null)
	const plan = $derived(preview?.plan)
	const count = $derived(plan ? plan.purchaseIds.length + plan.paymentIds.length + plan.listIds.length : 0)
	const available = $derived(
		preview ? preview.available.purchases + preview.available.payments + preview.available.lists : 0,
	)
	/** *Keep balances*: older purchases the pair leaves, since their statement isn't fully paid. */
	const stay = $derived(preview && mode === "balanced" ? preview.older - preview.available.purchases : 0)
	const cardName = (id: string) => data?.cards.find((card) => card.id === id)?.name ?? id

	const failureText = $derived.by(() => {
		void lang
		return failure === null ? "" : messageOf(failure, "purge.error")
	})

	const askText = $derived.by(() => {
		void lang
		if (preview === null) return t("purge.counting")
		if (available === 0) return t("purge.nothing")
		if (count === 0) return t("purge.pick")
		return t(count === 1 ? "purge.ask.one" : "purge.ask.many", { count })
	})

	/** A change of figure, signed: "+฿2.00", "−฿5.00". */
	const delta = (before: number, after: number) => `${after > before ? "+" : ""}${formatAmount(after - before)}`

	/** Reads what is stored again; an answer arriving after a newer read is dropped. */
	let reads = 0
	const reread = async () => {
		const mine = ++reads
		data = null
		try {
			const next = await readPurgeData(repo)
			if (mine === reads) data = next
		} catch (caught) {
			if (mine === reads) failure = caught
		}
	}

	/** Any change of choice takes back the second ask and the last failure. */
	const changed = () => {
		asking = false
		failure = null
	}

	const pickMode = (next: PurgeMode) => {
		if (busy || next === mode) return
		mode = next
		changed()
	}

	const choose = (next: PurgeAge) => {
		if (busy || next === age) return
		age = next
		changed()
	}

	const toggleKind = (kind: PurgeKind) => {
		const next = new Set(kinds)
		if (next.has(kind)) next.delete(kind)
		else next.add(kind)
		kinds = next
		changed()
	}

	const apply = async () => {
		if (busy || !preview) return
		const { plan: chosen, cutoff } = preview
		busy = true
		failure = null
		try {
			await applyPurge(repo, chosen, cutoff)
		} catch (caught) {
			// Some records may have gone before the failure: read again, so a retry offers what
			// is there now, and only then let the buttons go.
			asking = false
			await reread()
			failure = caught
			busy = false
			return
		}
		// Busy stays on: the sheet is going, and a second apply must not start meanwhile.
		const detail: PurgedDetail = {
			age,
			purchases: chosen.purchaseIds.length,
			payments: chosen.paymentIds.length,
			lists: chosen.listIds.length,
		}
		const emit = () => onpurged(detail)
		if (sheet) sheet.leave(emit)
		else emit()
	}

	onMount(() => {
		void reread()
		return subscribe(() => {
			lang = getLocale()
		})
	})
</script>

<ModalPanel bind:this={sheet} heading={tr("settings.reset.purge")} held={busy} {onclose}>
	<div class="body">
		<fieldset class="strategy" aria-label={tr("purge.way")} disabled={busy}>
			{#each ["balanced", "byType"] as const as option (option)}
				<button
					type="button"
					data-action={`pick-${option}`}
					aria-pressed={mode === option ? "true" : "false"}
					onclick={() => pickMode(option)}>
					{tr(`purge.way.${option}`)}
				</button>
			{/each}
		</fieldset>
		<fieldset>
			<legend>{tr("purge.older")}</legend>
			<div class="choices">
				{#each PURGE_AGES as choice (choice)}
					<button
						type="button"
						data-variant="quiet"
						data-age={choice}
						aria-pressed={age === choice ? "true" : "false"}
						onclick={() => choose(choice)}>
						{tr(`purge.age.${choice}`)}
					</button>
				{/each}
			</div>
		</fieldset>
		{#if preview}
			{#if available === 0}
				<p class="note">{tr("purge.none", { age: tr(`purge.span.${age}`) })}</p>
			{:else}
				<fieldset>
					<legend>{tr("purge.from", { date: displayDate(preview.cutoff, lang) })}</legend>
					<div class="row-panel ticks">
						{#if mode === "balanced"}
							<label class="tick" data-row="pairs">
								<input
									type="checkbox"
									data-kind="pairs"
									checked={pairs}
									disabled={busy}
									onchange={() => {
										pairs = !pairs
										changed()
									}}>
								<span class="tick__text">
									{tr("purge.kind.pairs")}
									<small
										>{tr("purge.pair", {
											purchases: kindCount("purchases", preview.available.purchases),
											payments: kindCount("payments", preview.available.payments),
										})}</small
									>
								</span>
							</label>
							<label class="tick" data-row="lists">
								<input
									type="checkbox"
									data-kind="lists"
									checked={lists}
									disabled={busy}
									onchange={() => {
										lists = !lists
										changed()
									}}>
								<span class="tick__text">{tr("purge.kind.lists")}</span>
								<span class="tick__count">{preview.available.lists}</span>
							</label>
						{:else}
							{#each ["purchases", "payments", "lists"] as const as kind (kind)}
								<label class="tick" data-row={kind}>
									<input
										type="checkbox"
										data-kind={kind}
										checked={kinds.has(kind)}
										disabled={busy}
										onchange={() => toggleKind(kind)}>
									<span class="tick__text">{tr(`purge.kind.${kind}`)}</span>
									<span class="tick__count">{preview.available[kind]}</span>
								</label>
							{/each}
						{/if}
					</div>
				</fieldset>
				{#if stay > 0}
					<p class="muted" data-note="stay">
						{tr(stay === 1 ? "purge.stay.one" : "purge.stay.many", { count: stay })}
					</p>
				{/if}
				{#if preview.shifts.length > 0}
					<div class="note" data-tone="warn" data-note="shifts">
						<strong>{tr("purge.shifts")}</strong>
						<ul class="shifts">
							{#each preview.shifts as shift (shift.cardId)}
								{#each [
									["owed", shift.owed],
									["credit", shift.credit],
								] as const as [figure, move] (figure)}
									{#if move.before !== move.after}
										<li data-card={shift.cardId} data-figure={figure}>
											<span class="shift__card"
												>{cardName(shift.cardId)} <span class="shift__id">[{shift.cardId}]</span></span
											>
											<span class="shift__figure">{tr(`purge.shift.${figure}`)}</span>
											<span class="shift__delta">{delta(move.before, move.after)}</span>
										</li>
									{/if}
								{/each}
							{/each}
						</ul>
					</div>
				{:else if count > 0}
					<p class="note" data-tone="good" data-note="steady">{tr("purge.steady")}</p>
				{/if}
			{/if}
		{/if}
		<p class="muted">{tr(`purge.explain.${mode}`)}</p>
		{#if failure !== null}
			<p role="alert" class="note" data-tone="bad">{failureText}</p>
		{/if}
		{#if asking && count > 0 && preview}
			<p class="note" data-tone="bad">{tr("purge.sure")}</p>
			<div class="pair">
				<button
					type="button"
					data-action="keep"
					disabled={busy}
					onclick={() => {
						asking = false
					}}>
					{tr("purge.keep")}
				</button>
				<button type="button" data-variant="danger" data-action="yes" disabled={busy} onclick={apply}>
					{tr(count === 1 ? "purge.yes.one" : "purge.yes.many", { count })}
				</button>
			</div>
		{:else}
			<button
				type="button"
				data-variant="danger"
				data-action="ask"
				disabled={busy || count === 0}
				onclick={() => {
					asking = true
				}}>
				{askText}
			</button>
		{/if}
	</div>
</ModalPanel>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	/* What to delete: a row list, one tick per row, its count at the end. */
	.tick {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-3);
		padding-block: var(--cc-space-3);
		font-size: var(--cc-text-md);
		color: var(--cc-text);
		cursor: pointer;
	}

	.tick input {
		flex: none;
		margin: 0;
		padding: 0;
		accent-color: var(--cc-accent);
	}

	.tick__text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-inline-size: 0;
	}

	.tick__text small {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.tick__count {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}

	/* Whose balance moves: one line per card and figure, the change at the end. */
	.shifts {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		margin: var(--cc-space-2) 0 0;
		padding: 0;
		list-style: none;
	}

	.shifts li {
		display: flex;
		flex-direction: row;
		align-items: baseline;
		gap: var(--cc-space-2);
	}

	.shift__card {
		flex: 1;
		min-inline-size: 0;
		color: var(--cc-text);
		overflow-wrap: anywhere;
	}

	.shift__id,
	.shift__figure {
		color: var(--cc-text-muted);
	}

	.shift__delta {
		font-variant-numeric: tabular-nums;
		font-weight: 650;
		color: var(--cc-danger);
	}

	/* The age chips, as the filter sheets draw theirs. */
	fieldset {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		padding: 0;
		margin-bottom: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		font-weight: 400;
		letter-spacing: normal;
		text-transform: none;
		color: var(--cc-text-muted);
	}

	.choices {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: var(--cc-space-2);
	}

	.choices button[data-age] {
		padding: var(--cc-space-1) var(--cc-space-3);
		font-weight: 400;
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-color: transparent;
		border-radius: var(--cc-radius-pill);
	}

	.choices button[data-age]:hover {
		background: var(--cc-border);
	}

	.choices button[data-age][aria-pressed="true"] {
		font-weight: 600;
		color: var(--cc-success);
		background: var(--cc-accent-surface);
	}

	.note {
		margin: 0;
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.note[data-tone="warn"] {
		color: var(--cc-warning);
		background: var(--cc-warning-surface);
	}

	.note[data-tone="good"] {
		color: var(--cc-success);
		background: var(--cc-accent-surface);
	}

	.note[data-tone="bad"] {
		color: var(--cc-danger);
		background: var(--cc-danger-surface);
	}

	.muted {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.body > button {
		padding: var(--cc-space-3);
		font-size: var(--cc-text-md);
		font-weight: 650;
	}

	.pair {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-2);
	}

	.pair button {
		flex: 1 1 0;
		padding-block: var(--cc-space-3);
		font-size: var(--cc-text-md);
		font-weight: 650;
	}

	/* Keep balances or By type: the restore sheet's Merge or Replace switch, drawn the same way. */
	.strategy {
		display: grid;
		grid-auto-columns: 1fr;
		grid-auto-flow: column;
		min-inline-size: 0;
		padding: calc(var(--cc-space-1) * 0.75);
		margin: 0;
		background: var(--cc-surface-sunken);
		border: 0;
		border-radius: var(--cc-radius-sm);
	}

	.strategy button {
		padding: var(--cc-space-2) var(--cc-space-3);
		font-weight: 600;
		color: var(--cc-text-muted);
		text-align: center;
		background: transparent;
		border: 0;
		border-radius: calc(var(--cc-radius-sm) - var(--cc-space-1) * 0.75);
	}

	.strategy button:hover {
		color: var(--cc-text);
		background: transparent;
	}

	.strategy button[aria-pressed="true"] {
		color: var(--cc-text);
		background: var(--cc-surface);
		box-shadow: var(--cc-shadow-sm);
	}

	/* By type can move balances: its word turns the danger colour, as Replace's does. */
	.strategy button[data-action="pick-byType"][aria-pressed="true"] {
		color: var(--cc-danger);
	}
</style>
