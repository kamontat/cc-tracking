<script lang="ts">
	import type { DataKind } from "#lib/domain/data-scope"
	import type { PurgeKind } from "#lib/domain/purge"
	import type { PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { DeleteWay } from "#lib/storage/purge-run"
	import type { Repository } from "#lib/storage/repository"
	import type { OlderThan } from "#lib/ui/data-panels"
	import type { PurgedDetail } from "#lib/ui/purge"

	import { onMount } from "svelte"

	import FilterChips from "#components/molecules/FilterChips.svelte"
	import PeriodChoices from "#components/molecules/PeriodChoices.svelte"
	import KindRows from "#components/organisms/KindRows.svelte"
	import { DATA_KINDS } from "#lib/domain/data-scope"
	import { addDays, displayDate } from "#lib/domain/date"
	import { formatAmount } from "#lib/domain/money"
	import { messageOf } from "#lib/i18n/error"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { applyPurge, type PurgeData, previewClean, readPurgeData } from "#lib/storage/purge-run"
	import { resetAll } from "#lib/storage/reset-all"
	import { beforeProblems, deleteCutoff, deleteRows, everythingRows, OLDER_THAN } from "#lib/ui/data-panels"
	import { purgedMessage } from "#lib/ui/purge"

	/**
	 * *Delete data* (RD-18, DD-252, DD-253), in the detail panel beside Settings, as a filter
	 * sheet: *Kinds* (purchases, payments and purchase lists ticked to start; *Cards and places*
	 * means everything, so it ticks every kind and the rest of the filter goes), *Older than* (a
	 * year to start; 6 months, 3 years, a custom day, or none for any date) and *Strategy*
	 * (*Paid off only*, a paid purchase with the payments that paid it, so no balance moves; or
	 * *Everything matching*). Then what goes, as Restore's table, and whose balance moves, card
	 * by card, or that none does. The footer: *Reset* and *Delete N records…*, which asks a
	 * second time in place. Everything resets the browser (`resetAll`); else the plan is written
	 * (`applyPurge`). Either way the panel stays open, says what went in its banner and counts
	 * again, and `ondeleted` lets the page read the store again.
	 */
	interface Props {
		repo: Repository
		/** Where the location and owner markers live, for *Everything*. */
		storage?: Storage
		/** The day the ages count back from. */
		today: PlainDate
		/** The records are gone; the page reads the store again. The panel says so itself and stays. */
		ondeleted: (detail: PurgedDetail | { everything: true }) => void
	}

	const { repo, storage = globalThis.localStorage, today, ondeleted }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const START: DataKind[] = ["purchases", "payments", "lists"]
	let kinds = $state<DataKind[]>([...START])
	let older = $state<OlderThan>("1y")
	let before = $state("")
	let way = $state<DeleteWay>("paid")
	/** What is stored; null while it is being read. */
	let data = $state.raw<PurgeData | null>(null)
	let asking = $state(false)
	/** Why the read or write failed, kept raw so a language switch re-translates it. */
	let failure = $state.raw<unknown>(null)
	/** A write is under way: buttons wait. */
	let busy = $state(false)
	/** What the last delete took, for the banner; a change of choice takes it back. */
	let deleted = $state<PurgedDetail | { everything: true } | null>(null)
	const deletedText = $derived.by(() => {
		void lang
		if (!deleted) return ""
		return "everything" in deleted ? t("reset.done") : purgedMessage(deleted)
	})

	const everything = $derived(kinds.includes("cards"))
	const ticked = $derived(new Set(kinds.filter((kind): kind is PurgeKind => kind !== "cards")))
	const cutoff = $derived(deleteCutoff(older, before, today))
	/** A custom age with no day picked says so on its date (UI-23), and the delete waits. */
	const problems = $derived.by(() => {
		void lang
		return everything ? {} : beforeProblems(older, before)
	})
	const blocked = $derived(Object.keys(problems).length > 0)
	/** The day shown as the cutoff: none when it reaches every date. */
	const shownCutoff = $derived(cutoff === addDays(today, 1) ? null : cutoff)
	const preview = $derived(
		data && !everything && !blocked ? previewClean(data, { cutoff, way, kinds: ticked }, today) : null,
	)
	const plan = $derived(preview?.plan)
	const count = $derived.by(() => {
		if (everything) {
			if (!data) return 0
			return data.cards.length + data.purchases.length + data.payments.length + data.lists.length
		}
		return plan ? plan.purchaseIds.length + plan.paymentIds.length + plan.listIds.length : 0
	})
	/** Purchases or payments are among what goes, so balances are worth a word. */
	const money = $derived(!everything && (ticked.has("purchases") || ticked.has("payments")))

	const rows = $derived.by(() => {
		void lang
		if (!data) return []
		if (everything) return everythingRows(data)
		return plan ? deleteRows(plan, data, ticked, way, shownCutoff) : []
	})

	const kindOptions = $derived.by(() => {
		void lang
		return DATA_KINDS.map((kind) => ({ value: kind, label: t(`data.kind.${kind}`) }))
	})
	const olderOptions = $derived.by(() => {
		void lang
		return OLDER_THAN.map((value) => ({ value, label: t(`data.older.${value}`) }))
	})
	const wayOptions = $derived.by(() => {
		void lang
		return (["paid", "all"] as const).map((value) => ({ value, label: t(`delete.way.${value}`) }))
	})

	const cardName = (id: string) => data?.cards.find((card) => card.id === id)?.name ?? id

	/** A change of figure, from what to what: "฿0.60 → ฿2.60". */
	const change = (from: number, to: number) => `${formatAmount(from)} → ${formatAmount(to)}`

	const failureText = $derived.by(() => {
		void lang
		return failure === null ? "" : messageOf(failure, "purge.error")
	})

	const askText = $derived.by(() => {
		void lang
		if (everything) return t("delete.askAll")
		const when =
			shownCutoff === null ? t("delete.when.any") : t("delete.when.before", { date: displayDate(shownCutoff, lang) })
		return t(count === 1 ? "delete.ask.one" : "delete.ask.many", { count, when })
	})

	const buttonText = $derived.by(() => {
		void lang
		if (data === null) return t("purge.counting")
		if (kinds.length === 0) return t("delete.pick")
		if (count === 0) return t("delete.nothing")
		if (everything) return t(asking ? "delete.everythingYes" : "delete.everything")
		const many = count !== 1
		if (asking) return t(many ? "delete.yes.many" : "delete.yes.one", { count })
		return t(many ? "delete.button.many" : "delete.button.one", { count })
	})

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
		deleted = null
	}

	const toggleKind = (value: string) => {
		const kind = value as DataKind
		if (kind === "cards") kinds = everything ? [...START] : [...DATA_KINDS]
		else if (kinds.includes(kind)) kinds = kinds.filter((k) => k !== kind && k !== "cards")
		else kinds = DATA_KINDS.filter((k) => k === kind || kinds.includes(k))
		changed()
	}

	/** *Reset*: back to the start, the old paid-off records of a year ago. */
	const reset = () => {
		kinds = [...START]
		older = "1y"
		before = ""
		way = "paid"
		changed()
	}

	const apply = async () => {
		if (busy || count === 0 || (!everything && !preview)) return
		if (!asking) {
			asking = true
			return
		}
		busy = true
		failure = null
		try {
			let detail: PurgedDetail | { everything: true }
			if (everything) {
				await resetAll(repo, storage)
				detail = { everything: true }
				kinds = [...START]
			} else if (preview) {
				await applyPurge(repo, preview.plan, preview.cutoff)
				detail = {
					before: shownCutoff,
					purchases: preview.plan.purchaseIds.length,
					payments: preview.plan.paymentIds.length,
					lists: preview.plan.listIds.length,
				}
			} else return
			// Counted again, so the panel offers what is there now; it stays open for another.
			asking = false
			await reread()
			busy = false
			deleted = detail
			ondeleted(detail)
		} catch (caught) {
			// Some records may have gone before the failure: read again, so a retry offers what is
			// there now, and only then let the buttons go.
			asking = false
			await reread()
			failure = caught
			busy = false
		}
	}

	onMount(() => {
		void reread()
		return subscribe(() => {
			lang = getLocale()
		})
	})
</script>

<div class="filter-panel" data-panel="delete">
	<FilterChips legend={tr("data.kinds")} name="kind" options={kindOptions} selected={kinds} ontoggle={toggleKind} />
	{#if !everything}
		<PeriodChoices
			legend={tr("data.olderThan")}
			name="older"
			options={olderOptions}
			value={older}
			to={before}
			before
			required
			{problems}
			labels={{ from: tr("tx.filter.from"), to: tr("tx.filter.to"), before: tr("data.before") }}
			onchange={(patch) => {
				if (patch.value !== undefined) older = patch.value as OlderThan
				if (patch.to !== undefined) before = patch.to
				changed()
			}} />
		<FilterChips
			legend={tr("data.strategy")}
			name="way"
			options={wayOptions}
			selected={[way]}
			ontoggle={(value) => {
				way = value as DeleteWay
				changed()
			}} />
	{/if}
	{#if rows.length > 0}
		<KindRows name="delete-rows" {rows} moreLabel={(n) => tr("backup.preview.more", { count: n })} />
	{/if}
</div>
<div class="data-foot">
	<div class="data-banner" role="status">
		{#if failure !== null}
			<p role="alert" class="data-note" data-tone="bad">{failureText}</p>
		{/if}
		{#if deleted}
			<p class="data-note" data-tone="good" data-note="done">{deletedText}</p>
		{:else if data === null && failure === null}
			<p class="data-note">{tr("purge.counting")}</p>
		{:else if preview && preview.shifts.length > 0}
			<div class="data-note" data-tone="warn" data-note="shifts">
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
									<span class="shift__change">{change(move.before, move.after)}</span>
								</li>
							{/if}
						{/each}
					{/each}
				</ul>
			</div>
		{:else if money && count > 0}
			<p class="data-note" data-tone="good" data-note="steady">{tr("purge.steady")}</p>
		{:else if everything}
			<p class="data-note" data-note="start-over">{tr("delete.everything.note")}</p>
		{/if}
		{#if asking}
			<p class="data-note" data-tone="bad" data-note="ask">{askText}</p>
		{/if}
	</div>
	<div class="filter-footer">
		{#if asking}
			<button type="button" data-variant="quiet" data-action="keep" disabled={busy} onclick={changed}>
				{tr(everything ? "restore.keep" : "purge.keep")}
			</button>
		{:else}
			<button type="button" data-variant="quiet" data-action="reset" disabled={busy} onclick={reset}>
				{tr("data.reset")}
			</button>
		{/if}
		<button
			type="button"
			data-variant="danger"
			data-action="apply"
			disabled={busy || data === null || count === 0 || blocked}
			onclick={apply}>
			{buttonText}
		</button>
	</div>
</div>

<style>
	/* Whose balance moves: one line per card and figure, the change at the end. */
	/* Held to a height and scrolled in place, so a long list never pushes the buttons out of reach. */
	.shifts {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		max-block-size: var(--cc-data-shifts-max);
		margin: var(--cc-space-2) 0 0;
		padding: 0;
		overflow-y: auto;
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

	.shift__change {
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
		font-weight: 650;
		color: var(--cc-danger);
	}
</style>
