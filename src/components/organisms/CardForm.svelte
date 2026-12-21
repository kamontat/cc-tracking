<script lang="ts">
	import type { Card, CycleRule, FeeMatch, FeeRule, LimitGroup, LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { CardDraft, ErrorField, TextField } from "#lib/ui/card-form"

	import { onMount, untrack } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { monthName } from "#lib/domain/date"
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
	import { blankRule, blankShop, cardFieldError, draftOf, keptIn, readCardDraft } from "#lib/ui/card-form"
	import { LIMITS_ADDRESS } from "#lib/ui/cards-query"
	import { FormCheck, problemError } from "#lib/ui/form-check.svelte"

	/**
	 * The card form, in the card's panel (RD-24) for a new card or an edit, in sections:
	 * *Card* (name; card id, disabled when editing, beside last 4), *Where and who* (*Kept in* as a
	 * segmented control of every stored location, A to Z by shown name; the limit group,
	 * `name (holder) · limit`, required, or with none stored a note to add one from Limits; the cardholder, the group's account holder or a supplementary card
	 * with its own holder), *Billing cycle* (the kind, then the close day beside *due days after
	 * close* or *due on day*), *Annual fee* (DD-237: a switch, then the fee beside its bill month, the
	 * conditions that waive it, each counting times or baht, optionally at one of the card's shops,
	 * *Needs* all or any once two are on, then the shops themselves (DD-238), folded under a summary
	 * of their names: one panel, a name per row with its remove, and the add row last)
	 * and *Comment*; then the submit. Archive and Delete live on the card
	 * panel's More menu, not here.
	 *
	 * Calls `onsave` with the card; with `oncancel`, a quiet *Cancel* beside the submit calls that
	 * (back to the card in its panel, RD-24). `error` is the page's reason a write failed; what was
	 * typed stays, since the fields fill from `card` only when it turns to another card (UI-11).
	 * Checked through `FormCheck` (UI-23): a field's own check runs as it is typed in, and a
	 * refused save names every wrong field under it, scrolls to the topmost and holds the submit
	 * until each is fixed.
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
	const MATCHES: readonly FeeMatch[] = ["all", "any"]
	const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let draft = $state<CardDraft>(draftOf(null))
	/** Each wrong field's catalog key, so a language switch re-renders the messages in place. */
	let form: HTMLFormElement | undefined
	const check = new FormCheck<ErrorField>(uid, () => form)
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
		check.reset()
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

	/** A field's live check, run as it changes: its own error shows, or clears, at once. */
	const recheck = (field: ErrorField) => {
		const key = cardFieldError(field, draft, card, groups)
		check.set(field, key ? problemError(key) : null)
	}

	const typed = (name: TextField) => (event: Event) => {
		draft.text[name] = (event.currentTarget as HTMLInputElement).value
		if (name !== "comment") recheck(name)
	}

	/** Drops every message whose field starts with `prefix`: removing a row renumbers the rest. */
	const clearAll = (prefix: "rule" | "shopName") => {
		for (const field of Object.keys(check.problems) as ErrorField[])
			if (field.startsWith(prefix)) check.set(field, null)
	}

	/** Removes the shop at `index`; a rule that counted only there now counts at any shop. */
	const removeShop = (index: number) => {
		const gone = draft.fee.shops[index]?.id
		draft.fee.shops = draft.fee.shops.filter((_, at) => at !== index)
		for (const rule of draft.fee.rules) if (rule.shopId === gone) rule.shopId = ""
		clearAll("shopName")
	}

	/** Whether the shop list is unfolded; folded at first, its names shown on its summary. */
	let shopsOpen = $state(false)
	const shopNames = $derived(
		draft.fee.shops
			.map((shop) => shop.name.trim())
			.filter(Boolean)
			.join(", "),
	)

	const picked = (event: Event) => (event.currentTarget as HTMLSelectElement).value

	const ticked = (event: Event) => (event.currentTarget as HTMLInputElement).checked

	/** A month's name in the reader's language, for the bill month's options. */
	const monthLabel = (month: number) => monthName(`2000-${String(month).padStart(2, "0")}-01`, lang)

	const GOALS: readonly FeeRule["goal"][] = ["times", "spend"]

	const onSubmit = (event: Event) => {
		event.preventDefault()
		if (busy) return
		const read = readCardDraft(draft, card, groups, locations)
		if (!read.ok) {
			if (Object.keys(read.errors).some((field) => field.startsWith("shopName"))) shopsOpen = true
			check.submit(Object.fromEntries(Object.entries(read.errors).map(([field, key]) => [field, problemError(key)])))
			return
		}
		check.reset()
		onsave(read.card)
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<!-- The message under a field with a problem; inside a label it is the field's description. -->
{#snippet problem(field: ErrorField, inLabel = true)}
	{@const found = check.problems[field]}
	{#if found}
		<FieldProblem id={check.id(field)} level={found.level} text={tr(found.key, found.params)} {inLabel} />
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
					{...check.attrs("name")}>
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
						{...check.attrs("id")}>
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
						{...check.attrs("last4")}>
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
					<p class="no-groups" data-no-groups data-problem={check.problems.limitGroupId?.level}>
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
							recheck("limitGroupId")
						}}
						{...check.attrs("limitGroupId")}>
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
							// The holder select just shown is untouched: quiet until picked or saved.
							check.set("owner", null)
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
								recheck("owner")
							}}
							{...check.attrs("owner")}>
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
								// The field left goes quiet; the one shown is checked only once it holds something.
								check.set("dueOffsetDays", null)
								check.set("dueDay", null)
								const shown = kind === "offset" ? "dueOffsetDays" : "dueDay"
								if (draft.text[shown].trim()) recheck(shown)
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
						{...check.attrs("closeDay")}>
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
							{...check.attrs("dueOffsetDays")}>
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
							{...check.attrs("dueDay")}>
						{@render problem("dueDay")}
					</label>
				{/if}
			</div>
		</article>
	</section>

	<section aria-labelledby={headingId("fee")}>
		<h2 id={headingId("fee")}>{tr("form.section.fee")}</h2>
		<article>
			<label class="check">
				<input
					name="feeOn"
					type="checkbox"
					checked={draft.fee.on}
					onchange={(event) => {
						draft.fee.on = ticked(event)
						check.set("feeAmount", null)
						check.set("feeMonth", null)
						clearAll("rule")
					}}>
				<span>{tr("form.fee.has")}</span>
			</label>
			{#if draft.fee.on}
				<div class="pair">
					<label>
						{tr("form.fee.amount")}
						<input
							name="feeAmount"
							type="text"
							inputmode="decimal"
							value={draft.fee.amount}
							autocomplete="off"
							oninput={(event) => {
								draft.fee.amount = (event.currentTarget as HTMLInputElement).value
								recheck("feeAmount")
							}}
							{...check.attrs("feeAmount")}>
						{@render problem("feeAmount")}
					</label>
					<label>
						{tr("form.fee.month")}
						<select
							name="feeMonth"
							value={draft.fee.month}
							onchange={(event) => {
								draft.fee.month = picked(event)
								recheck("feeMonth")
							}}
							{...check.attrs("feeMonth")}>
							<option value="" disabled>{tr("form.fee.monthNone")}</option>
							{#each MONTHS as month (month)}
								<option value={String(month)}>{monthLabel(month)}</option>
							{/each}
						</select>
						{@render problem("feeMonth")}
					</label>
				</div>

				<fieldset class="waive">
					<legend>{tr("form.fee.waive")}</legend>
					{#if draft.fee.rules.length === 0}
						<p class="hint">{tr("form.fee.waiveNone")}</p>
					{:else}
						<ol class="conds">
							{#each draft.fee.rules as rule, index (index)}
								{@const n = index + 1}
								<li class="cond" data-rule={index}>
									<div row class="cond-head">
										<span>{tr("form.fee.rule", { n })}</span>
										<button
											type="button"
											data-variant="quiet"
											data-action="remove-rule"
											aria-label={tr("form.fee.ruleRemove", { n })}
											onclick={() => {
												draft.fee.rules = draft.fee.rules.filter((_, at) => at !== index)
												clearAll("rule")
											}}>
											<SvgIcon name="close" />
										</button>
									</div>
									<fieldset class="kinds" aria-label={tr("form.fee.goal", { n })}>
										<div class="seg">
											{#each GOALS as goal (goal)}
												<button
													type="button"
													data-goal={goal}
													aria-pressed={goal === rule.goal ? "true" : "false"}
													onclick={() => {
														rule.goal = goal
														if (rule.target.trim()) recheck(`ruleTarget.${index}`)
														else check.set(`ruleTarget.${index}`, null)
													}}>
													{tr(goal === "times" ? "form.fee.goalTimes" : "form.fee.goalSpend")}
												</button>
											{/each}
										</div>
									</fieldset>
									<label>
										{tr(rule.goal === "times" ? "form.fee.times" : "form.fee.spend")}
										<input
											name="ruleTarget"
											type="text"
											inputmode={rule.goal === "times" ? "numeric" : "decimal"}
											value={rule.target}
											autocomplete="off"
											oninput={(event) => {
												rule.target = (event.currentTarget as HTMLInputElement).value
												recheck(`ruleTarget.${index}`)
											}}
											{...check.attrs(`ruleTarget.${index}`)}>
										{@render problem(`ruleTarget.${index}`)}
									</label>
									<div class="pair">
										<label>
											{tr("form.fee.shop")}
											<select
												name="ruleShop"
												value={rule.shopId}
												onchange={(event) => {
													rule.shopId = picked(event)
												}}>
												<option value="">{tr("form.fee.shopAny")}</option>
												{#each draft.fee.shops as shop, at (shop.id)}
													<option value={shop.id}>{shop.name.trim() || tr("form.fee.shopName", { n: at + 1 })}</option>
												{/each}
											</select>
										</label>
										<label>
											{tr("form.fee.minEach")}
											<input
												name="ruleMinEach"
												type="text"
												placeholder={tr("form.fee.minEachAny")}
												inputmode="decimal"
												value={rule.minEach}
												autocomplete="off"
												oninput={(event) => {
													rule.minEach = (event.currentTarget as HTMLInputElement).value
													recheck(`ruleMinEach.${index}`)
												}}
												{...check.attrs(`ruleMinEach.${index}`)}>
											{@render problem(`ruleMinEach.${index}`)}
										</label>
									</div>
								</li>
							{/each}
						</ol>
					{/if}
					<button
						type="button"
						class="add-rule"
						data-variant="quiet"
						data-action="add-rule"
						onclick={() => {
							draft.fee.rules = [...draft.fee.rules, blankRule()]
						}}>
						<SvgIcon name="plus" />
						{tr("form.fee.add")}
					</button>
				</fieldset>

				{#if draft.fee.rules.length >= 2}
					<fieldset>
						<legend>{tr("form.fee.match")}</legend>
						<div class="seg">
							{#each MATCHES as match (match)}
								<button
									type="button"
									data-match={match}
									aria-pressed={match === draft.fee.match ? "true" : "false"}
									onclick={() => {
										draft.fee.match = match
									}}>
									{tr(match === "all" ? "form.fee.matchAll" : "form.fee.matchAny")}
								</button>
							{/each}
						</div>
					</fieldset>
				{/if}

				<details class="shops" bind:open={shopsOpen}>
					<summary>
						<span class="shops-title">{tr("form.fee.shops")}</span>
						<span class="shops-names">{shopNames || tr("form.fee.shopsNone")}</span>
						<span class="shops-chev"><SvgIcon name="chevron" /></span>
					</summary>
					<p class="hint">{tr("form.fee.shopsHint")}</p>
					<div class="shop-panel">
						{#if draft.fee.shops.length > 0}
							<ol class="shop-list">
								{#each draft.fee.shops as shop, index (shop.id)}
									{@const n = index + 1}
									<li data-shop={shop.id}>
										<div row class="shop-row">
											<input
												name="shopName"
												type="text"
												aria-label={tr("form.fee.shopName", { n })}
												value={shop.name}
												autocomplete="off"
												oninput={(event) => {
													shop.name = (event.currentTarget as HTMLInputElement).value
													recheck(`shopName.${index}`)
												}}
												{...check.attrs(`shopName.${index}`)}>
											<button
												type="button"
												class="remove-shop"
												data-variant="quiet"
												data-action="remove-shop"
												aria-label={tr("form.fee.shopRemove", { n })}
												onclick={() => removeShop(index)}>
												<SvgIcon name="close" />
											</button>
										</div>
										{@render problem(`shopName.${index}`)}
									</li>
								{/each}
							</ol>
						{/if}
						<button
							type="button"
							class="add-shop"
							data-variant="quiet"
							data-action="add-shop"
							onclick={() => {
								draft.fee.shops = [...draft.fee.shops, blankShop()]
							}}>
							<SvgIcon name="plus" />
							{tr("form.fee.shopAdd")}
						</button>
					</div>
				</details>
			{/if}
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
		<button type="submit" disabled={busy || check.mode === "blocked"}>{card ? tr("form.save") : tr("form.add")}</button>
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

	/* A field with a problem: its border in the danger colour, or amber for a warning. */
	.card-form [data-problem="error"] {
		border-color: var(--cc-danger);
	}

	.card-form [data-problem="warning"] {
		border-color: var(--cc-warning);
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

	.card-form button[data-variant="quiet"] {
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-color: var(--cc-border);
	}

	.card-form button[data-variant="quiet"]:hover {
		background: var(--cc-border);
	}

	/* A switch: the box at the start of its row, the words beside it in the body's colour. */
	.card-form label.check {
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-2);
		font-size: var(--cc-text-md);
		line-height: var(--cc-leading);
		color: var(--cc-text);
		cursor: pointer;
	}

	.card-form input[type="checkbox"] {
		flex: none;
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
		padding: 0;
		margin: 0;
		accent-color: var(--cc-accent);
		cursor: pointer;
	}

	.card-form .hint {
		margin: 0;
		font-size: var(--cc-text-sm);
		line-height: var(--cc-leading);
		color: var(--cc-text-muted);
	}

	/* The waive conditions: one bordered row each, its name and remove at the top, its field under. */
	.card-form .conds {
		display: flex;
		flex-direction: column;
		padding: 0;
		margin: 0;
		list-style: none;
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.card-form .cond {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
		padding: var(--cc-space-3);
	}

	.card-form .cond + .cond {
		border-top: var(--cc-border-width) solid var(--cc-border);
	}

	.card-form .cond-head {
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-2);
		font-weight: 600;
		color: var(--cc-text);
	}

	.card-form .cond-head > button,
	.card-form .cond-head > button {
		padding-block: var(--cc-space-1);
	}

	/* The shops: folded under a summary (its title, the names, a chevron), unfolding the hint and
	   one panel of rows like the conditions', a name per row with its remove, the add row last. */
	.card-form details.shops {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}

	.card-form .shops > summary {
		display: flex;
		align-items: center;
		gap: var(--cc-space-2);
		padding: var(--cc-space-2) var(--cc-space-3);
		font-size: var(--cc-text-sm);
		list-style: none;
		cursor: pointer;
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.card-form .shops > summary::-webkit-details-marker {
		display: none;
	}

	.card-form .shops-title {
		font-weight: 600;
		color: var(--cc-text);
	}

	.card-form .shops-names {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		color: var(--cc-text-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-form .shops-chev {
		display: grid;
		place-items: center;
		color: var(--cc-text-muted);
		transition: rotate var(--cc-row-motion) var(--cc-sheet-ease);
	}

	.card-form .shops[open] .shops-chev {
		rotate: 0.5turn;
	}

	@media (prefers-reduced-motion: reduce) {
		.card-form .shops-chev {
			transition: none;
		}
	}

	.card-form .shop-panel {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.card-form .shop-list {
		display: flex;
		flex-direction: column;
		padding: 0;
		margin: 0;
		list-style: none;
	}

	.card-form .shop-list > li {
		display: flex;
		flex-direction: column;
		padding: var(--cc-space-1) var(--cc-space-1) var(--cc-space-1) var(--cc-space-3);
		border-bottom: var(--cc-border-width) solid var(--cc-border);
	}

	.card-form .shop-list > li:has([data-problem="error"]) {
		padding-bottom: var(--cc-space-2);
		background: var(--cc-danger-surface);
	}

	.card-form .shop-row {
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-1);
	}

	/* The name types straight into its row: no box of its own, the row's ring when focused. */
	.card-form .shop-row > input {
		flex: 1;
		padding-inline: 0;
		padding-block: var(--cc-space-2);
		background: transparent;
		border: 0;
		border-radius: 0;
	}

	.card-form .shop-row > input:focus-visible {
		outline: none;
		box-shadow: none;
	}

	.card-form .shop-list > li:focus-within {
		box-shadow: var(--cc-focus-ring-inset);
	}

	.card-form .shop-row > .remove-shop {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: var(--cc-control-size);
		block-size: var(--cc-control-size);
		align-self: center;
		padding: 0;
		color: var(--cc-text-muted);
		background: transparent;
		border: 0;
	}

	.card-form .shop-row > .remove-shop:hover {
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
	}

	.card-form .shop-panel > .add-shop {
		display: flex;
		align-items: center;
		align-self: stretch;
		gap: var(--cc-space-1);
		padding: var(--cc-space-3);
		color: var(--cc-accent);
		background: var(--cc-surface-sunken);
		border: 0;
		border-radius: 0;
	}

	.card-form .shop-panel > .add-shop:hover {
		background: var(--cc-border);
	}

	/* With no shops yet, the add row is the whole panel, on the panel's own ground. */
	.card-form .shop-panel > .add-shop:only-child {
		background: transparent;
	}

	.card-form .shop-panel > .add-shop:only-child:hover {
		background: var(--cc-surface-sunken);
	}

	.card-form .shops-chev :global(.icon),
	.card-form .shop-row :global(.icon),
	.card-form .add-shop :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	.card-form .add-rule {
		display: inline-flex;
		align-items: center;
		gap: var(--cc-space-1);
	}

	.card-form .add-rule :global(.icon),
	.card-form .cond-head :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}
</style>
