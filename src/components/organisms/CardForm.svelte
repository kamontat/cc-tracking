<script lang="ts">
	import type { Card, CycleRule, LimitGroup, LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { CardDraft, CardErrors, ErrorField, TextField } from "#lib/ui/card-form"

	import { onMount, tick, untrack } from "svelte"

	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { byGroupName } from "#lib/domain/list-view"
	import { formatAmount } from "#lib/domain/money"
	import {
		DEFAULT_OWNER,
		DEFAULT_OWNERS,
		groupLabel,
		type Owner,
		ownerName,
		ownerOf,
		sortOwners,
	} from "#lib/domain/owner"
	import { locationName, sortLocations } from "#lib/i18n/format"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { draftOf, keptIn, readCardDraft } from "#lib/ui/card-form"
	import { LIMITS_ADDRESS } from "#lib/ui/cards-query"

	/**
	 * The card form, in the card's panel (RD-24) for a new card or an edit, in sections:
	 * *Card* (name; card id, disabled when editing, beside last 4), *Where and who* (*Kept in* as a
	 * segmented control of every stored location, A to Z by shown name; the limit group,
	 * `name (holder) · limit`, required, or with none stored a note to add one from Limits; the cardholder, the group's account holder or a supplementary card
	 * with its own holder), *Billing cycle* (the kind, then the close day beside *due days after
	 * close* or *due on day*) and *Comment*; then the submit. Archive and Delete live on the card
	 * panel's More menu, not here.
	 *
	 * Calls `onsave` with the card; with `oncancel`, a quiet *Cancel* beside the submit calls that
	 * (back to the card in its panel, RD-24). `error` is the page's reason a write failed; what was
	 * typed stays, since the fields fill from `card` only when it turns to another card (UI-11).
	 * A submit that is refused names every wrong field under that field, marks it invalid, and
	 * scrolls to and focuses the topmost one; typing in a field clears its message (UI-23).
	 */
	interface Props {
		/** The card to edit; null for a new one. */
		card: Card | null
		groups: LimitGroup[]
		/** The stored owners: a supplementary card's holder is one of them, A to Z by name. */
		owners?: readonly OwnerRecord[]
		/** The stored locations, every one offered under *Kept in*. */
		locations: LocationRecord[]
		/** Why the page's last write failed, already in the reader's language; typing is kept. */
		error?: string
		/** A write is under way: the submit waits. */
		busy?: boolean
		onsave: (card: Card) => void
		/** Shows *Cancel* beside the submit: back to the card in its panel. */
		oncancel?: (() => void) | undefined
	}

	const {
		card,
		groups,
		owners = DEFAULT_OWNERS,
		locations,
		error = "",
		busy = false,
		onsave,
		oncancel,
	}: Props = $props()

	const uid = $props.id()
	const headingId = (section: string) => `${uid}-section-${section}`

	const KINDS: readonly CycleRule["kind"][] = ["offset", "fixed"]

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let draft = $state<CardDraft>(draftOf(null))
	/** Each wrong field's catalog key, so a language switch re-renders the messages in place. */
	let errors = $state<CardErrors>({})
	let form: HTMLFormElement | undefined
	/** The id the fields were last filled from (`null` for a new card); unset before the first fill. */
	let filledFor: string | null | undefined

	/** Fills the fields from `next` only when it turns to another card (by id). */
	const fill = (next: Card | null) => {
		const id = next?.id ?? null
		if (id === filledFor) return
		filledFor = id
		const filled = draftOf(next)
		// A group deleted since the card was saved: the same fallback as a groups change below.
		// With no groups loaded yet the id stays, for when they arrive.
		if (filled.groupId && groups.length > 0 && !groups.some((group) => group.id === filled.groupId)) filled.groupId = ""
		draft = filled
		errors = {}
	}

	untrack(() => fill(card))
	$effect.pre(() => {
		const next = card
		untrack(() => fill(next))
	})

	// A group deleted elsewhere while the form is open falls back to the placeholder rather than
	// silently landing on whichever group now sits in its old place.
	$effect.pre(() => {
		const current = groups
		untrack(() => {
			if (draft.groupId && !current.some((group) => group.id === draft.groupId)) draft.groupId = ""
		})
	})

	const sortedGroups = $derived([...groups].sort(byGroupName))

	const places = $derived.by(() => {
		void lang
		return sortLocations(locations)
	})

	const placeName = (record: LocationRecord) => {
		void lang
		return locationName(record)
	}

	const kept = $derived(keptIn(draft.location, locations))

	const holder = $derived.by((): Owner => {
		const group = groups.find(({ id }) => id === draft.groupId)
		return group ? ownerOf(group) : DEFAULT_OWNER
	})

	/** The id of the message under `field`, for its `aria-describedby`. */
	const errorId = (field: ErrorField) => `${uid}-error-${field}`

	/** The field's `aria-invalid` and `aria-describedby`, while it has a message. */
	const invalid = (field: ErrorField) =>
		errors[field] ? { "aria-invalid": "true" as const, "aria-describedby": errorId(field), "data-invalid": "" } : {}

	/** Drops the message under `field` once it is changed. */
	const clear = (field: ErrorField) => {
		if (errors[field]) delete errors[field]
	}

	const typed = (name: TextField) => (event: Event) => {
		draft.text[name] = (event.currentTarget as HTMLInputElement).value
		if (name !== "comment") clear(name)
	}

	/** Brings the topmost wrong field into view and focuses it, gently unless motion is reduced. */
	const showFirstError = async () => {
		await tick()
		const target = form?.querySelector<HTMLElement>("[data-invalid]")
		if (!target) return
		const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
		target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" })
		target.focus({ preventScroll: true })
	}

	const picked = (event: Event) => (event.currentTarget as HTMLSelectElement).value

	const onSubmit = (event: Event) => {
		event.preventDefault()
		if (busy) return
		const read = readCardDraft(draft, card, groups, locations)
		if (!read.ok) {
			errors = read.errors
			void showFirstError()
			return
		}
		errors = {}
		onsave(read.card)
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<!--
	The message under a wrong field. Inside a label it is kept out of the field's name and read as
	its description instead (`aria-describedby`); outside one (the no-groups note) it is an alert.
-->
{#snippet problem(field: ErrorField, inLabel = true)}
	{#if errors[field]}
		<p
			class="field-error"
			id={errorId(field)}
			aria-hidden={inLabel ? "true" : undefined}
			role={inLabel ? undefined : "alert"}>
			{tr(errors[field])}
		</p>
	{/if}
{/snippet}

<form class="card-form" bind:this={form} onsubmit={onSubmit} novalidate>
	<ErrorBanner message={error} />

	<section aria-labelledby={headingId("card")}>
		<h2 id={headingId("card")}>{tr("form.section.card")}</h2>
		<article>
			<label>
				{tr("form.name")}
				<input
					name="name"
					type="text"
					value={draft.text.name}
					autocomplete="off"
					oninput={typed("name")}
					{...invalid("name")}>
				{@render problem("name")}
			</label>
			<div class="pair">
				<label>
					{tr("form.id")}
					<!-- A stored card's id can't change: shown disabled, with no example. -->
					<input
						name="id"
						type="text"
						value={card ? card.id : draft.text.id}
						disabled={card !== null}
						placeholder={card ? undefined : tr("form.idPlaceholder")}
						autocomplete="off"
						oninput={typed("id")}
						{...invalid("id")}>
					{@render problem("id")}
				</label>
				<label>
					{tr("form.last4")}
					<input
						name="last4"
						type="text"
						inputmode="numeric"
						value={draft.text.last4}
						autocomplete="off"
						oninput={typed("last4")}
						{...invalid("last4")}>
					{@render problem("last4")}
				</label>
			</div>
		</article>
	</section>

	<section aria-labelledby={headingId("where")}>
		<h2 id={headingId("where")}>{tr("form.section.where")}</h2>
		<article>
			<fieldset>
				<legend>{tr("form.location")}</legend>
				<div class="seg">
					{#each places as record (record.id)}
						<button
							type="button"
							data-location={record.id}
							aria-pressed={record.id === kept ? "true" : "false"}
							onclick={() => {
								draft.location = record.id
							}}>
							{placeName(record)}
						</button>
					{/each}
				</div>
			</fieldset>

			{#if sortedGroups.length === 0}
				<!-- Every card draws on a group (RD-27): with none stored there is nothing to pick. -->
				<div class="no-groups-field">
					<p class="no-groups" data-no-groups data-invalid={errors.limitGroupId ? "" : undefined}>
						<span>{tr("form.limitGroup")}</span>
						{tr("form.noGroups")}
						<a href={LIMITS_ADDRESS}>{tr("form.noGroupsAction")}</a>
					</p>
					{@render problem("limitGroupId", false)}
				</div>
			{:else}
				<label>
					{tr("form.limitGroup")}
					<select
						name="limitGroupId"
						required
						value={draft.groupId}
						onchange={(event) => {
							draft.groupId = picked(event)
							clear("limitGroupId")
						}}
						{...invalid("limitGroupId")}>
						<!-- Shown until a group is picked, never picked back (RD-27). -->
						<option value="" disabled>{tr("form.limitGroupNone")}</option>
						{#each sortedGroups as group (group.id)}
							<option value={group.id}>{groupLabel(group, owners)} · {formatAmount(group.limit)}</option>
						{/each}
					</select>
					{@render problem("limitGroupId")}
				</label>
			{/if}

			<div class="field">
				<label>
					{tr("form.holder")}
					<select
						name="holder"
						value={draft.supplementary ? "supplementary" : "account"}
						onchange={(event) => {
							draft.supplementary = picked(event) === "supplementary"
							clear("owner")
						}}>
						<option value="account">{tr("form.holderAccount", { owner: ownerName(holder, owners) })}</option>
						<option value="supplementary">{tr("form.supplementary")}</option>
					</select>
				</label>
				{#if draft.supplementary}
					<label>
						{tr("form.owner")}
						<select
							name="owner"
							value={draft.owner}
							onchange={(event) => {
								draft.owner = picked(event)
								clear("owner")
							}}
							{...invalid("owner")}>
							<option value="">{tr("form.ownerNone")}</option>
							{#each sortOwners(owners) as choice (choice.id)}
								<option value={choice.id}>{choice.name}</option>
							{/each}
						</select>
						{@render problem("owner")}
					</label>
				{/if}
			</div>
		</article>
	</section>

	<section aria-labelledby={headingId("cycle")}>
		<h2 id={headingId("cycle")}>{tr("form.cycle")}</h2>
		<article>
			<!-- A fieldset named by the section's heading, without a fieldset's frame. -->
			<fieldset class="kinds" aria-labelledby={headingId("cycle")}>
				<div class="seg">
					{#each KINDS as kind (kind)}
						<button
							type="button"
							data-kind={kind}
							aria-pressed={kind === draft.kind ? "true" : "false"}
							onclick={() => {
								draft.kind = kind
								clear("dueOffsetDays")
								clear("dueDay")
							}}>
							{tr(kind === "offset" ? "form.cycleOffset" : "form.cycleFixed")}
						</button>
					{/each}
				</div>
			</fieldset>
			<div class="pair">
				<label>
					{tr("form.closeDay")}
					<input
						name="closeDay"
						type="number"
						inputmode="numeric"
						min="1"
						max="31"
						value={draft.text.closeDay}
						autocomplete="off"
						oninput={typed("closeDay")}
						{...invalid("closeDay")}>
					{@render problem("closeDay")}
				</label>
				{#if draft.kind === "offset"}
					<label>
						{tr("form.dueOffsetDays")}
						<input
							name="dueOffsetDays"
							type="number"
							inputmode="numeric"
							min="1"
							max="60"
							value={draft.text.dueOffsetDays}
							autocomplete="off"
							oninput={typed("dueOffsetDays")}
							{...invalid("dueOffsetDays")}>
						{@render problem("dueOffsetDays")}
					</label>
				{:else}
					<label>
						{tr("form.dueDay")}
						<input
							name="dueDay"
							type="number"
							inputmode="numeric"
							min="1"
							max="31"
							value={draft.text.dueDay}
							autocomplete="off"
							oninput={typed("dueDay")}
							{...invalid("dueDay")}>
						{@render problem("dueDay")}
					</label>
				{/if}
			</div>
		</article>
	</section>

	<section aria-labelledby={headingId("comment")}>
		<h2 id={headingId("comment")}>{tr("form.comment")}</h2>
		<article>
			<input
				name="comment"
				type="text"
				value={draft.text.comment}
				aria-labelledby={headingId("comment")}
				autocomplete="off"
				oninput={typed("comment")}>
		</article>
	</section>

	<div class="actions" data-twin={oncancel ? "" : undefined}>
		{#if oncancel}
			<button type="button" data-variant="quiet" data-action="cancel" onclick={() => oncancel()}>
				{tr("common.cancel")}
			</button>
		{/if}
		<button type="submit" disabled={busy}>{card ? tr("form.save") : tr("form.add")}</button>
	</div>
</form>

<!--
	The form's styles, scoped. Every rule starts at `.card-form`, so it outranks app.css's `.page button`, `.page input`, `.page label`
	and `.page h2`.
-->
<style>
	.card-form {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-4);
	}

	.card-form section {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}

	/* A section's name: small and muted over its panel, like the prototype's labels. */
	.card-form h2 {
		margin: 0;
		font-size: var(--cc-text-xs);
		font-weight: 650;
		color: var(--cc-text-muted);
		text-transform: uppercase;
		letter-spacing: var(--cc-tracking-caps);
	}

	.card-form article {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
		padding: var(--cc-space-4) var(--cc-panel-padding) var(--cc-panel-padding);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-md);
		box-shadow: var(--cc-shadow-sm);
	}

	/* A wrong field's message, under the field, and the field's own border in the danger colour. */
	.card-form .field-error {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-danger);
	}

	.card-form [aria-invalid="true"] {
		border-color: var(--cc-danger);
	}

	.card-form .no-groups-field {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
	}

	.card-form label {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.card-form .no-groups {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-text);
	}

	.card-form .no-groups > span {
		color: var(--cc-text-muted);
	}

	.card-form .pair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--cc-space-3);
		align-items: start;
	}

	/* The cardholder, with a supplementary card's own holder under it. */
	.card-form .field {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	.card-form fieldset {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
		min-inline-size: 0;
		padding: 0;
		margin: 0;
		border: 0;
	}

	.card-form legend {
		padding: 0;
		margin-bottom: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		font-weight: inherit;
		color: var(--cc-text-muted);
		text-transform: none;
		letter-spacing: normal;
	}

	.card-form input,
	.card-form select {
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

	/* Drop the UA's own arrow and paint one, so a select's right inset is a token like every
	   other control's; the padding leaves the chevron a matching gutter on both sides. */
	.card-form select {
		appearance: none;
		-webkit-appearance: none;
		padding-right: calc(var(--cc-space-3) * 2 + var(--cc-select-chevron-size));
		background-image: var(--cc-select-chevron);
		background-repeat: no-repeat;
		background-position: right var(--cc-space-3) center;
		background-size: var(--cc-select-chevron-size);
	}

	.card-form input:disabled {
		color: var(--cc-text-muted);
		background: var(--cc-surface-sunken);
	}

	.card-form button {
		align-self: flex-start;
		padding: var(--cc-space-2) var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-sm);
		font-weight: 550;
		line-height: 1.2;
		white-space: nowrap;
		color: var(--cc-accent-text);
		cursor: pointer;
		background: var(--cc-accent);
		border: var(--cc-border-width) solid transparent;
		border-radius: var(--cc-radius-sm);
	}

	.card-form button:hover {
		background: var(--cc-accent-hover);
	}

	.card-form button:disabled {
		cursor: default;
		opacity: 0.55;
	}

	.card-form :focus-visible {
		outline: none;
		box-shadow: var(--cc-focus-ring);
	}

	.card-form .seg {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: var(--cc-space-1);
		padding: var(--cc-space-1);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.card-form .seg button {
		align-self: stretch;
		white-space: normal;
		color: var(--cc-text);
		background: transparent;
		border-color: transparent;
	}

	.card-form .seg button[aria-pressed="true"] {
		font-weight: 650;
		color: var(--cc-success);
		background: var(--cc-surface);
		border-color: var(--cc-border);
	}

	.card-form .actions {
		display: flex;
		flex-direction: column;
	}

	.card-form .actions > button {
		align-self: stretch;
		padding: var(--cc-space-3) var(--cc-space-4);
		font-size: var(--cc-text-md);
		font-weight: 650;
	}

	/* With *Cancel*: the two side by side, the submit taking the room. */
	.card-form .actions[data-twin] {
		flex-direction: row;
		gap: var(--cc-space-3);
	}

	.card-form .actions[data-twin] > button[type="submit"] {
		flex: 1;
	}

	.card-form .actions > button[data-variant="quiet"] {
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-color: var(--cc-border);
	}

	.card-form .actions > button[data-variant="quiet"]:hover {
		background: var(--cc-border);
	}
</style>
