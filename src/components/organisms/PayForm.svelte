<script lang="ts">
	import type { Card, LimitGroup, PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { PayDetail, PayField, PayFigures } from "#lib/ui/pay-form"

	import { onMount, untrack } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { compareDates, displayDate, isValidDate } from "#lib/domain/date"
	import { amountOf, formatAmount, formatAmountInput } from "#lib/domain/money"
	import { payPreview } from "#lib/domain/pay"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { cardLine, cardName, groupColor } from "#lib/ui/card-label"
	import { FormCheck, type Problem, problemError } from "#lib/ui/form-check.svelte"
	import { figureParts, payDetail, payFieldError, readyAmount } from "#lib/ui/pay-form"

	/**
	 * The pay form in a card's panel (RD-24): the card, its owed, next bill and credit, chips that
	 * fill the amount, the amount, the date and a note. A date after today plans the payment
	 * instead of recording it. Sending calls `onpay` with the amount and date (and the note when
	 * one was typed); *Cancel*, shown with `oncancel`, calls it (back to the card in its panel).
	 * Renders nothing without a card. Checked through `FormCheck` (UI-23): the submit starts
	 * enabled; the amount and date each check themselves as they change (a chip's fill included),
	 * and a refused press names each wrong one under it, scrolls to the topmost and holds the
	 * submit until both are fixed. The extra and plan notes say what will happen, not a mistake.
	 */
	interface Props {
		card: Card | null
		/** The stored limit groups, in order: the card's chip takes its group's colour. */
		groups?: LimitGroup[]
		figures?: PayFigures
		today: PlainDate
		/** The amount's first text; a new value replaces what was typed. */
		amount?: string
		/** The date's first value, for a sheet reopened on what was typed before; else today. */
		startDate?: PlainDate
		/** The note's first text, for a sheet reopened on what was typed before. */
		startNote?: string
		/** Why the last save failed, already in the reader's language; typing is kept. */
		error?: string
		/** A save is under way; the button waits so a second tap cannot record it twice. */
		busy?: boolean
		onpay: (detail: PayDetail) => void
		/** Shows *Cancel* beside the submit: back to the card in its panel. */
		oncancel?: (() => void) | undefined
	}

	const {
		card,
		groups = [],
		figures = { owed: 0, credit: 0, nextBill: 0, overdue: false },
		today,
		amount = "",
		startDate = "",
		startNote = "",
		error = "",
		busy = false,
		onpay,
		oncancel,
	}: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let text = $state(untrack(() => amount))
	let date = $state<PlainDate>(untrack(() => startDate || today))
	let note = $state(untrack(() => startNote))
	let form: HTMLFormElement | undefined = $state()
	const uid = $props.id()
	const check = new FormCheck<PayField>(uid, () => form)

	// Each prop refills its own field only when its value changes: the page hands a fresh copy of
	// the same values after every reload (a failed save's included), and that must keep what was
	// typed.
	let seenAmount = untrack(() => amount)
	let seenDate = untrack(() => startDate)
	let seenNote = untrack(() => startNote)
	$effect.pre(() => {
		const next = amount
		if (next === seenAmount) return
		seenAmount = next
		untrack(() => {
			text = next
			refreshed("amount")
		})
	})
	$effect.pre(() => {
		const next = startDate
		if (next === seenDate) return
		seenDate = next
		if (next)
			untrack(() => {
				date = next
				refreshed("date")
			})
	})
	$effect.pre(() => {
		const next = startNote
		if (next === seenNote) return
		seenNote = next
		untrack(() => {
			note = next
		})
	})
	$effect.pre(() => {
		const next = today
		untrack(() => {
			if (date === "") {
				date = next
				refreshed("date")
			}
		})
	})

	const ready = $derived(readyAmount(text, date))
	const preview = $derived(ready !== null ? payPreview(ready, date, figures.owed, today) : null)
	const color = $derived(card ? groupColor(card, groups) : null)
	const typed = $derived(amountOf(text))

	/**
	 * Says what the press will do with the amount typed: recorded, or planned on a later date that
	 * exists. A wrong date still names the amount (the date's message says what to fix); with no
	 * amount above zero to name -- blank, not money, zero -- it asks for one.
	 */
	const submitLabel = $derived.by(() => {
		if (!card || typed === null || typed <= 0) return tr("pay.submit.empty")
		const params = { amount: formatAmount(typed), card: cardName(card.id, card) }
		return isValidDate(date) && compareDates(date, today) > 0
			? tr("pay.submit.plan", { ...params, date: displayDate(date, getLocale()) })
			: tr("pay.submit.record", params)
	})

	const fieldProblem = (field: PayField): Problem | null => {
		const key = payFieldError(field, text, date)
		return key ? problemError(key) : null
	}

	/** A field's live check: its own error shows, or clears, at once. */
	const recheck = (field: PayField) => check.set(field, fieldProblem(field))

	/** A field the page refilled: a problem it showed is judged again, so a good value frees the button. */
	function refreshed(field: PayField) {
		if (check.problems[field]) recheck(field)
	}

	const onSubmit = (event: Event) => {
		event.preventDefault()
		if (busy) return
		const found: Partial<Record<PayField, Problem>> = {}
		for (const field of ["amount", "date"] as const) {
			const problem = fieldProblem(field)
			if (problem) found[field] = problem
		}
		if (!check.submit(found) || ready === null) return
		onpay(payDetail(ready, date, note))
	}

	const fill = (satang: number) => {
		text = formatAmountInput(satang)
		recheck("amount")
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<!-- An amount with a <wbr> after its sign and each comma; on one line, as whitespace would show. -->
<!-- biome-ignore format: whitespace between the parts would print as spaces in the figure -->
{#snippet figure(satang: number)}{#each figureParts(satang) as part, i}{#if i > 0}<wbr>{/if}{part}{/each}{/snippet}

<!-- The message under a field with a problem; inside its label it is the field's description. -->
{#snippet problem(field: PayField)}
	{@const found = check.problems[field]}
	{#if found}
		<FieldProblem id={check.id(field)} level={found.level} text={tr(found.key, found.params)} />
	{/if}
{/snippet}

{#snippet chip(kind: "bill" | "owed", satang: number, label: string)}
	<button
		type="button"
		data-variant="quiet"
		data-chip={kind}
		aria-pressed={typed === satang ? "true" : "false"}
		onclick={() => fill(satang)}>
		{label}
	</button>
{/snippet}

{#if card}
	<div class="pay-form">
		<ErrorBanner message={error} />
		<div class="paycard">
			<span class="mini" data-g={color ?? undefined} data-big="">{card.last4}</span>
			<span class="what"
				><b><span class="card-label">{cardLine(card.id, card, { short: true })}</span></b></span
			>
		</div>
		<div class="stats">
			<div class="stat" data-stat="owed">
				<small>{tr("pay.owed")}</small>
				<b data-numeric>{@render figure(figures.owed)}</b>
			</div>
			<div class="stat" data-stat="bill">
				<small>{tr("pay.nextBill")}</small>
				<b data-numeric data-overdue={figures.overdue && figures.nextBill > 0 ? "" : undefined}
					>{#if figures.nextBill > 0}
						{@render figure(figures.nextBill)}
					{:else}
						{tr("common.none")}
					{/if}</b
				>
			</div>
			<div class="stat" data-stat="credit">
				<small>{tr("pay.credit")}</small>
				<b data-numeric>{@render figure(figures.credit)}</b>
			</div>
		</div>
		<form bind:this={form} onsubmit={onSubmit} novalidate>
			{#if figures.nextBill > 0 || figures.owed > 0}
				<div class="chips">
					{#if figures.nextBill > 0}
						{@render chip(
							"bill",
							figures.nextBill,
							tr(figures.overdue ? "pay.chip.overdue" : "pay.chip.bill", {
								amount: formatAmount(figures.nextBill),
							}),
						)}
					{/if}
					{#if figures.owed > 0 && figures.owed !== figures.nextBill}
						{@render chip("owed", figures.owed, tr("pay.chip.owed", { amount: formatAmount(figures.owed) }))}
					{/if}
				</div>
			{/if}
			<div class="fields">
				<label>
					{tr("pay.amount")}
					<span class="amount-box amount-in" data-bad={check.problems.amount ? "" : undefined}>
						<span aria-hidden="true">฿</span>
						<input
							name="amount"
							inputmode="decimal"
							placeholder={tr("quickAdd.amountPlaceholder")}
							bind:value={text}
							oninput={() => recheck("amount")}
							{...check.attrs("amount")}>
					</span>
					{@render problem("amount")}
				</label>
				<label>
					{tr("pay.date")}
					<input name="date" type="date" bind:value={date} oninput={() => recheck("date")} {...check.attrs("date")}>
					{@render problem("date")}
				</label>
				<label class="wide">
					{tr("pay.noteLabel")}
					<input name="note" placeholder={tr("pay.notePlaceholder")} bind:value={note}>
				</label>
			</div>
			{#if preview && preview.extra > 0}
				<p class="note" data-note="extra">
					{tr("pay.note.extra", { extra: formatAmount(preview.extra), card: cardName(card.id, card) })}
				</p>
			{/if}
			{#if preview?.plan}
				<p class="note" data-note="plan">{tr("pay.note.plan", { date: displayDate(date, getLocale()) })}</p>
			{/if}
			{#if oncancel}
				<div class="pay-actions">
					<button type="button" data-variant="quiet" data-action="cancel" onclick={() => oncancel()}>
						{tr("common.cancel")}
					</button>
					<button type="submit" disabled={busy || check.mode === "blocked"}>{submitLabel}</button>
				</div>
			{:else}
				<button type="submit" disabled={busy || check.mode === "blocked"}>{submitLabel}</button>
			{/if}
			<p class="hint">{tr("pay.dateHint")}</p>
		</form>
	</div>
{/if}

<style>
	.pay-form {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
	}

	.pay-form form {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	.pay-form p {
		margin: 0;
	}

	/* Buttons, outranking app.css's `.page button` rules. */
	.pay-form button {
		align-self: flex-start;
		padding: var(--cc-space-2) var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-sm);
		font-weight: 550;
		line-height: 1.2;
		white-space: nowrap;
		cursor: pointer;
		border: var(--cc-border-width) solid transparent;
		border-radius: var(--cc-radius-sm);
	}

	.pay-form button[data-variant="quiet"] {
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-color: var(--cc-border);
	}

	.pay-form button[data-variant="quiet"]:hover {
		background: var(--cc-border);
	}

	.pay-form button:disabled {
		cursor: default;
		opacity: 0.55;
	}

	/* The chip and label themselves are app.css's `.mini` and `.card-label`. */
	.paycard {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: var(--cc-space-3);
		padding: var(--cc-space-3);
		line-height: 1.35;
		background: var(--cc-surface);
		border: var(--cc-ring-width) solid var(--cc-accent);
		border-radius: var(--cc-radius-md);
	}

	.paycard .what {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}

	.what b {
		font-size: var(--cc-text-md);
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--cc-space-2);
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: calc(var(--cc-space-1) * 0.75);
		padding: var(--cc-space-2) var(--cc-space-3);
		line-height: 1.3;
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.stat small {
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
		text-transform: uppercase;
		letter-spacing: var(--cc-tracking-caps);
	}

	/* A figure breaks only after the baht sign or a comma (figureParts), never inside a group
	   of digits; on a phone it also steps down a size, so it mostly keeps one line. */
	.stat b {
		font-size: var(--cc-text-md);
		overflow-wrap: normal;
	}

	@media (max-width: 639px) {
		.stat {
			padding-inline: var(--cc-space-2);
		}

		.stat b {
			font-size: var(--cc-text-sm);
		}
	}

	.stat b[data-overdue] {
		color: var(--cc-danger);
	}

	.chips {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: var(--cc-space-2);
	}

	.pay-form .chips button[data-chip] {
		padding: var(--cc-space-1) var(--cc-space-3);
		font-weight: 400;
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-color: transparent;
		border-radius: var(--cc-radius-pill);
	}

	.pay-form .chips button[data-chip]:hover {
		background: var(--cc-border);
	}

	.pay-form .chips button[data-chip][aria-pressed="true"] {
		font-weight: 600;
		color: var(--cc-success);
		background: var(--cc-accent-surface);
	}

	.fields {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--cc-space-3);
	}

	.fields label {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.fields .wide {
		grid-column: 1 / -1;
	}

	/* The plain fields; the amount is app.css's amount field. */
	.fields > label > input {
		width: 100%;
		min-inline-size: 0;
		padding: var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-md);
		color: var(--cc-text);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	/* A field with an error: its border in the danger colour (the amount's box is app.css's `data-bad`). */
	.fields [data-problem="error"] {
		border-color: var(--cc-danger);
	}

	.note {
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.note[data-note="extra"] {
		background: var(--cc-accent-surface);
	}

	.pay-form button[type="submit"] {
		align-self: stretch;
		padding: var(--cc-space-3) var(--cc-space-4);
		font-size: var(--cc-text-md);
		font-weight: 650;
		white-space: normal;
		color: var(--cc-accent-text);
		background: var(--cc-accent);
		border-radius: var(--cc-radius-sm);
	}

	/* In the card panel: *Cancel* beside the submit, which keeps the room it needs to say what. */
	.pay-actions {
		display: flex;
		flex-direction: row;
		align-items: stretch;
		gap: var(--cc-space-3);
	}

	.pay-form .pay-actions button[data-action="cancel"] {
		align-self: stretch;
		padding: var(--cc-space-3) var(--cc-space-4);
		font-size: var(--cc-text-md);
	}

	.pay-actions button[type="submit"] {
		flex: 1;
	}

	.pay-form button[type="submit"]:hover:not(:disabled) {
		background: var(--cc-accent-hover);
	}

	.hint {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		text-align: center;
	}
</style>
