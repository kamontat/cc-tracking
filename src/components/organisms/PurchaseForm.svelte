<script lang="ts">
	import type { Card, LimitGroup, PlainDate, Purchase } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount, untrack } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { shopsOf } from "#lib/domain/annual-fee"
	import { isCloseDate } from "#lib/domain/cycle"
	import { compareDates, isValidDate } from "#lib/domain/date"
	import { amountOf, formatAmountInput } from "#lib/domain/money"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { cardLine, groupColor, groupPattern } from "#lib/ui/card-label"
	import { FormCheck, type Problem, problemError, problemWarning } from "#lib/ui/form-check.svelte"

	/**
	 * A purchase's form, the card fixed and named (FR-21), then its date, amount, shop and note, in place
	 * of the card in its panel (RD-24). Given a
	 * saved `purchase` it edits it, with *Save changes*, keeping its id, card and `addedAt`. With
	 * none it adds one, with *Save purchase*: dated today, blank otherwise, its id made once when
	 * the form opens -- so a failed save retried writes the same record -- and stamped `addedAt`
	 * now (DR-15). Checked through `FormCheck` (UI-23): a date that does not exist or an amount
	 * that is not money is an error under its field, which holds *Save*; a date on the close day
	 * or ahead of today is a warning under the date, never a refusal (FR-20, UI-08), and turns
	 * *Save* into *Save anyway*, which saves. Each field checks itself as it is typed in.
	 * *Save* calls `onsave` with the purchase at once; with `oncancel`, a quiet *Cancel* beside it
	 * calls that. `error` says why a save failed; what was typed stays (UI-11). When the card has
	 * waiver shops, or the purchase already names one, a *Shop* picker, before the note, offers *No shop* then those
	 * shops by name; the saved purchase carries the shop's id (`shopId`) only when one is picked. A
	 * logged annual fee (DD-243) keeps its mark through an edit.
	 */
	interface Props {
		/** The card the purchase is on; it is shown, never picked. */
		card: Card | null
		/** Every stored group, for the card chip's pastel. */
		groups: LimitGroup[]
		/** The purchase to edit; null adds a new one. */
		purchase: Purchase | null
		/** The clock a new purchase's `addedAt` is read from. */
		now?: () => Date
		today: PlainDate
		/** Why the last save failed, already in the reader's language; typing is kept. */
		error: string
		/** A save is under way: the button waits. */
		busy: boolean
		onsave: (purchase: Purchase) => void
		/** Shows *Cancel*, which runs it: back to the card in its panel. */
		oncancel?: (() => void) | undefined
	}

	const { card, groups, purchase, now = () => new Date(), today, error, busy, onsave, oncancel }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let date = $state<PlainDate>("")
	let amount = $state("")
	let note = $state("")
	/** The id of the card's shop it was bought at; "" is none. */
	let shopId = $state("")
	let form: HTMLFormElement | undefined = $state()
	/** A field the form can name as wrong, top to bottom. */
	type CheckField = "date" | "amount"
	const uid = $props.id()
	const check = new FormCheck<CheckField>(uid, () => form)
	/** The purchase id (or `new:<card>`) the fields were last filled from; unset before the first fill. */
	let filledFor: string | undefined
	/** A new purchase's id, made when the add sheet opens on a card. */
	let newId = ""

	/**
	 * Fills the fields only when the sheet turns to another purchase (by id), or, adding, to
	 * another card, so a fresh copy of the same one -- a reload after a failed save -- keeps what
	 * was typed.
	 */
	const fill = (next: Purchase | null, on: Card | null) => {
		if (!next) {
			const key = on ? `new:${on.id}` : undefined
			if (!key || key === filledFor) return
			filledFor = key
			newId = crypto.randomUUID()
			date = today
			amount = ""
			note = ""
			shopId = ""
			check.reset()
			warnFilled()
			return
		}
		if (next.id === filledFor) return
		filledFor = next.id
		date = next.date
		amount = formatAmountInput(next.amount)
		note = next.note
		shopId = next.shopId ?? ""
		check.reset()
		warnFilled()
	}

	/** A filled date's warning (close day, ahead of today) shows as soon as the form opens (FR-20). */
	function warnFilled() {
		const problem = fieldProblem("date")
		if (problem?.level === "warning") check.set("date", problem)
	}

	untrack(() => fill(purchase, card))
	$effect.pre(() => {
		const next = purchase
		const on = card
		untrack(() => fill(next, on))
	})

	const color = $derived(card ? groupColor(card, groups) : null)
	const pattern = $derived(card ? groupPattern(card, groups) : undefined)
	/** The card's shops while it has a fee, then the purchase's own shop when that is not among them. */
	const shops = $derived.by(() => {
		const listed = shopsOf(card)
		const own = card?.shops?.find((shop) => shop.id === purchase?.shopId)
		return own && !listed.includes(own) ? [...listed, own] : listed
	})

	const onSubmit = (event: SubmitEvent | Event) => {
		event.preventDefault()
		if (busy) return
		if (!purchase && !card) return
		const found: Partial<Record<CheckField, Problem>> = {}
		for (const field of ["date", "amount"] as const) {
			const problem = fieldProblem(field)
			if (problem) found[field] = problem
		}
		const day = date.trim()
		const satang = amountOf(amount.trim())
		if (!check.submit(found) || satang === null) return
		const text = note.trim()
		const at = shopId ? { shopId } : {}
		const detail: Purchase = purchase
			? {
					id: purchase.id,
					cardId: purchase.cardId,
					date: day,
					amount: satang,
					note: text,
					...at,
					...(purchase.addedAt ? { addedAt: purchase.addedAt } : {}),
					...(purchase.annualFee ? { annualFee: true as const } : {}),
				}
			: {
					id: newId,
					cardId: card?.id ?? "",
					date: day,
					amount: satang,
					note: text,
					...at,
					addedAt: now().toISOString(),
				}
		onsave(detail)
	}

	/**
	 * What is wrong with one field, or null: run on that field as it changes, and on both at *Save*.
	 * A date on the card's close day and ahead of today shows the close day's warning alone: which
	 * statement it lands on is the one worth checking.
	 */
	// A function declaration, so the first fill (above, while the script runs) can call it.
	function fieldProblem(field: CheckField): Problem | null {
		if (field === "amount") return amountOf(amount.trim()) === null ? problemError("quickAdd.error.badAmount") : null
		const day = date.trim()
		if (!isValidDate(day)) return problemError("quickAdd.error.badDate")
		if (card && isCloseDate(card.cycle, day)) return problemWarning("quickAdd.closeDateWarning")
		if (compareDates(day, today) > 0) return problemWarning("quickAdd.futureDateWarning")
		return null
	}

	/** A field's live check: its own error or warning shows, or clears, at once. */
	const recheck = (field: CheckField) => check.set(field, fieldProblem(field))

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<!-- The message under a field with a problem; inside its label it is the field's description. -->
{#snippet problem(field: CheckField)}
	{@const found = check.problems[field]}
	{#if found}
		<FieldProblem id={check.id(field)} level={found.level} text={tr(found.key, found.params)} />
	{/if}
{/snippet}

<div class="purchase-form">
	<ErrorBanner message={error} />
	<form bind:this={form} onsubmit={onSubmit} novalidate>
		{#if card}
			<div class="fixed" data-field="card">
				<span class="fixed__label">{tr("quickAdd.card")}</span>
				<span class="card-panel">
					<span class="mini" data-g={color ?? undefined} data-p={pattern}>{card.last4}</span>
					<span class="card-label">{cardLine(card.id, card, { short: true })}</span>
				</span>
			</div>
		{/if}
		<div class="fields">
			<label>
				{tr("quickAdd.date")}
				<input
					name="date"
					type="date"
					autocomplete="off"
					bind:value={date}
					oninput={() => recheck("date")}
					{...check.attrs("date")}>
				{@render problem("date")}
			</label>
			<label>
				{tr("quickAdd.amount")}
				<span class="amount-box amount-in" data-bad={check.problems.amount ? "" : undefined}>
					<span aria-hidden="true">฿</span>
					<input
						name="amount"
						type="text"
						inputmode="decimal"
						placeholder={tr("quickAdd.amountPlaceholder")}
						autocomplete="off"
						bind:value={amount}
						oninput={() => recheck("amount")}
						{...check.attrs("amount")}>
				</span>
				{@render problem("amount")}
			</label>
			{#if shops.length > 0}
				<label class="wide">
					{tr("merchant.label")}
					<select
						name="merchant"
						data-field="merchant"
						value={shopId}
						onchange={(event) => {
							shopId = event.currentTarget.value
						}}>
						<option value="">{tr("merchant.none")}</option>
						{#each shops as shop (shop.id)}
							<option value={shop.id}>{shop.name}</option>
						{/each}
					</select>
				</label>
			{/if}
			<label class="wide">
				{tr("quickAdd.note")}
				<input
					name="note"
					type="text"
					placeholder={tr("quickAdd.notePlaceholder")}
					autocomplete="off"
					bind:value={note}>
			</label>
		</div>
		<div class="actions">
			{#if oncancel}
				<button type="button" data-variant="quiet" data-action="cancel" onclick={oncancel}>
					{tr("common.cancel")}
				</button>
			{/if}
			<button type="submit" disabled={busy || check.mode === "blocked"}>
				{tr(
					check.mode === "confirm" ? "form.saveAnyway" : purchase === null ? "card.purchase.saveNew" : "quickAdd.save",
				)}
			</button>
		</div>
	</form>
</div>

<style>
	.purchase-form {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
	}

	form {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	.fixed {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
	}

	.fixed__label {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	/* The chip and label themselves are app.css's `.card-panel` and `.mini`. */
	.fixed .card-panel {
		padding: var(--cc-space-3);
		font-weight: 600;
		color: var(--cc-text);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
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
	.fields > label > input,
	.fields > label > select {
		min-inline-size: 0;
		padding: var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-md);
		color: var(--cc-text);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	/* The shop picker paints the token chevron instead of the browser's arrow, like the card form. */
	.fields > label > select {
		appearance: none;
		-webkit-appearance: none;
		padding-right: calc(var(--cc-space-3) * 2 + var(--cc-select-chevron-size));
		background-image: var(--cc-select-chevron);
		background-repeat: no-repeat;
		background-position: right var(--cc-space-3) center;
		background-size: var(--cc-select-chevron-size);
	}

	/* A field with a problem: its border in the danger colour, or amber for a caution (the
	   amount's box is app.css's `data-bad`). */
	.fields [data-problem="error"] {
		border-color: var(--cc-danger);
	}

	.fields [data-problem="warning"] {
		border-color: var(--cc-warning);
	}

	.actions {
		display: flex;
		flex-direction: row;
		gap: var(--cc-space-3);
	}

	.actions button {
		flex: 1;
	}

	form button[type="submit"],
	form button[data-action="cancel"] {
		padding: var(--cc-space-3) var(--cc-space-4);
		font-size: var(--cc-text-md);
		font-weight: 650;
		border-radius: var(--cc-radius-sm);
	}
</style>
