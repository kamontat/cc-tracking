<script lang="ts">
	import type { LimitGroup, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount, tick, untrack } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import {
		GROUP_COLORS,
		GROUP_PATTERNS,
		type GroupColor,
		type GroupMark,
		type GroupPattern,
		patternOf,
		pickMark,
		toGroupColor,
	} from "#lib/domain/group-color"
	import { amountOf, formatAmountInput } from "#lib/domain/money"
	import { DEFAULT_OWNERS, type Owner, ownerOf, sortOwners } from "#lib/domain/owner"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { FormCheck, type Problem, problemError } from "#lib/ui/form-check.svelte"

	/**
	 * The limit group form, in the limit panel (RD-24, `LimitPanel`): name, limit and account
	 * holder (a segmented control), a colour and a pattern (DD-254), then *Save* (with `oncancel`, a quiet *Cancel* beside
	 * it). An existing group no card uses also has *Delete group*, which swaps in place for *Delete
	 * NAME?* with *Delete* and *Keep* (UI-09); focus follows the swap. *Save* calls `onsave` with the
	 * group and *Delete* `ondelete`, both at once; the panel goes back once written. `error` says
	 * why a save or delete failed; what was typed stays. Checked through `FormCheck` (UI-23): a
	 * field's own check runs as it changes, and a refused *Save* names every wrong field under it,
	 * scrolls to the topmost and holds the submit until each is fixed.
	 */
	interface Props {
		/** The group to edit; null for a new one. */
		group: LimitGroup | null
		/** Every stored group; the sheet leaves its own out when judging which marks are used. */
		groups: LimitGroup[]
		/** The stored owners, each a choice for the account holder, A to Z by name. */
		owners?: readonly OwnerRecord[]
		/** A card uses the group, so it cannot be deleted. */
		inUse: boolean
		/** Why the last save or delete failed, already in the reader's language; typing is kept. */
		error: string
		/** A save or delete is under way: the buttons wait and the sheet holds open. */
		busy: boolean
		/** The draw behind a random mark; tests inject it. */
		random?: () => number
		onsave: (group: LimitGroup) => void
		ondelete: (group: LimitGroup) => void
		/** Shows *Cancel* beside the submit, which runs it: back to the group. */
		oncancel?: (() => void) | undefined
	}

	const {
		group,
		groups,
		owners = DEFAULT_OWNERS,
		inUse,
		error,
		busy,
		random = Math.random,
		onsave,
		ondelete,
		oncancel,
	}: Props = $props()

	const choices = $derived(sortOwners(owners))
	const choiceIds = $derived(choices.map((choice) => choice.id))

	const uid = $props.id()
	const ownerLegend = `${uid}-owner`
	const colorLegend = `${uid}-color`
	const patternLegend = `${uid}-pattern`

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let form: HTMLFormElement | undefined = $state()
	let name = $state("")
	let limit = $state("")
	let owner = $state<Owner | null>(null)
	let color = $state<GroupColor>(GROUP_COLORS[0])
	let pattern = $state<GroupPattern>("plain")
	let asking = $state(false)
	/** A field the form can name as wrong, top to bottom. */
	type ErrorField = "name" | "limit" | "owner"
	const check = new FormCheck<ErrorField>(uid, () => form)
	/** The id the fields were last filled from (`null` for a new group); unset before the first fill. */
	let filledFor: string | null | undefined

	/** The other groups: the ones whose marks count as used. */
	const others = () => groups.filter((g) => g.id !== group?.id)

	/**
	 * A random mark among the least used by the other groups (`pickMark`, DD-254). `avoid` is the
	 * mark already chosen, so *Random* never lands on it.
	 */
	const freeMark = (avoid?: GroupMark): GroupMark => pickMark(others(), random, avoid)

	/** The patterns another group already wears in the chosen colour, marked in the picker. */
	const usedPatterns = $derived(
		new Set(groups.filter((g) => g.id !== group?.id && toGroupColor(g.color) === color).map((g) => patternOf(g))),
	)

	/**
	 * Fills the fields from the group only when the sheet turns to another group (by id), so a
	 * page that hands back a fresh copy of the same group -- a reload after a failed save --
	 * keeps what was typed (UI-11).
	 */
	const fill = (next: LimitGroup | null) => {
		const id = next?.id ?? null
		if (id === filledFor) return
		filledFor = id
		name = next?.name ?? ""
		limit = next ? formatAmountInput(next.limit) : ""
		owner = next ? ownerOf(next) : null
		const stored = toGroupColor(next?.color)
		const mark = stored ? { color: stored, pattern: patternOf(next ?? {}) } : freeMark()
		color = mark.color
		pattern = mark.pattern
		asking = false
		check.reset()
	}

	untrack(() => fill(group))
	$effect.pre(() => {
		const next = group
		untrack(() => fill(next))
	})

	/** Focuses the form's first element matching `selector` once the change has rendered. */
	const focusAfter = async (selector: string) => {
		await tick()
		form?.querySelector<HTMLElement>(selector)?.focus()
	}

	const swap = (ask: boolean, focus: string) => {
		asking = ask
		void focusAfter(`[data-action="${focus}"]`)
	}

	const onSubmit = (event: SubmitEvent | Event) => {
		event.preventDefault()
		if (busy) return
		const trimmed = name.trim()
		const amount = amountOf(limit.trim())
		const found: Partial<Record<ErrorField, Problem>> = {}
		for (const field of ["name", "limit", "owner"] as const) {
			const problem = fieldProblem(field)
			if (problem) found[field] = problem
		}
		if (!check.submit(found) || amount === null || !owner) return
		onsave({ id: group?.id ?? crypto.randomUUID(), name: trimmed, limit: amount, owner, color, pattern })
	}

	/** What is wrong with one field, or null: run on that field as it changes, and on every field at *Save*. */
	const fieldProblem = (field: ErrorField): Problem | null => {
		if (field === "name") return name.trim() ? null : problemError("limits.error.name")
		if (field === "limit") {
			const amount = amountOf(limit.trim())
			return amount !== null && amount > 0 ? null : problemError("limits.error.limit")
		}
		return owner ? null : problemError("limits.error.owner")
	}

	/** A field's live check: its own error shows, or clears, at once. */
	const recheck = (field: ErrorField) => check.set(field, fieldProblem(field))

	/** A radio's tab stop: the checked one, else the first when none is checked (roving tabindex). */
	function tabStop<T>(values: readonly T[], current: T | null, value: T) {
		const stop = current !== null && values.includes(current) ? current : values[0]
		return value === stop ? 0 : -1
	}

	/** Where a key moves a radio group's choice: the index it lands on, or null for other keys. */
	const radioStep = (key: string, at: number, length: number): number | null => {
		switch (key) {
			case "ArrowRight":
			case "ArrowDown":
				return (at + 1) % length
			case "ArrowLeft":
			case "ArrowUp":
				return at < 0 ? length - 1 : (at - 1 + length) % length
			case "Home":
				return 0
			case "End":
				return length - 1
			default:
				return null
		}
	}

	/**
	 * A radio group's keys (the holders, the colours): an arrow moves to the next or previous
	 * choice, wrapping, Home and End to the first and last; moving chooses it and takes focus
	 * with it. Space and Enter press the focused radio as a button does.
	 */
	const arrow = <T extends string>(
		event: KeyboardEvent,
		values: readonly T[],
		current: T | null,
		attr: string,
		choose: (value: T) => void,
	) => {
		// Step from the focused radio, which is the checked one unless none is checked yet.
		const from = (event.target as Element | null)?.closest(`[${attr}]`)?.getAttribute(attr) ?? current
		const next = radioStep(event.key, from === null ? -1 : values.indexOf(from as T), values.length)
		const value = next === null ? undefined : values[next]
		if (value === undefined) return
		event.preventDefault()
		choose(value)
		void focusAfter(`[${attr}="${value}"]`)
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

<form class="group-form" bind:this={form} onsubmit={onSubmit} novalidate>
	<ErrorBanner message={error} />
	<label>
		{tr("limits.name")}
		<input
			name="name"
			bind:value={name}
			autocomplete="off"
			placeholder={tr("limits.namePlaceholder")}
			oninput={() => recheck("name")}
			{...check.attrs("name")}>
		{@render problem("name")}
	</label>
	<label>
		{tr("limits.limit")}
		<input
			name="limit"
			inputmode="decimal"
			bind:value={limit}
			placeholder={tr("limits.limitPlaceholder")}
			oninput={() => recheck("limit")}
			{...check.attrs("limit")}>
		{@render problem("limit")}
	</label>
	<fieldset>
		<legend id={ownerLegend}>{tr("limits.owner")}</legend>
		<!-- svelte-ignore a11y_interactive_supports_focus -- roving tabindex: the checked radio takes the tab stop, not the group -->
		<div
			class="seg"
			role="radiogroup"
			aria-labelledby={ownerLegend}
			onkeydown={(event) =>
				arrow(event, choiceIds, owner, "data-owner", (next) => {
					owner = next
					recheck("owner")
				})}
			{...check.attrs("owner")}>
			{#each choices as choice (choice.id)}
				<!-- biome-ignore lint/a11y/useSemanticElements: a segmented control of buttons, roving tabindex (WAI-ARIA radio group) -->
				<button
					type="button"
					role="radio"
					data-owner={choice.id}
					aria-checked={owner === choice.id ? "true" : "false"}
					tabindex={tabStop(choiceIds, owner, choice.id)}
					onclick={() => {
						owner = choice.id
						recheck("owner")
					}}>
					{choice.name}
				</button>
			{/each}
		</div>
		{@render problem("owner", false)}
	</fieldset>
	<fieldset>
		<legend id={colorLegend}>{tr("limits.color")}</legend>
		<div class="swatch-row">
			<!-- svelte-ignore a11y_interactive_supports_focus -- roving tabindex: the checked radio takes the tab stop, not the group -->
			<div
				class="swatches"
				role="radiogroup"
				aria-labelledby={colorLegend}
				onkeydown={(event) =>
					arrow(event, GROUP_COLORS, color, "data-color", (next) => {
						color = next
					})}>
				{#each GROUP_COLORS as choice (choice)}
					<!-- biome-ignore lint/a11y/useSemanticElements: swatch buttons, roving tabindex (WAI-ARIA radio group) -->
					<button
						type="button"
						role="radio"
						data-color={choice}
						data-g={choice}
						aria-label={tr(`color.${choice}`)}
						aria-checked={color === choice ? "true" : "false"}
						tabindex={tabStop(GROUP_COLORS, color, choice)}
						onclick={() => {
							color = choice
						}}>
						{#if color === choice}
							<SvgIcon name="check" />
						{/if}
					</button>
				{/each}
			</div>
			<button
				type="button"
				data-variant="quiet"
				data-action="random-color"
				onclick={() => {
					const mark = freeMark({ color, pattern })
					color = mark.color
					pattern = mark.pattern
				}}>
				{tr("limits.color.random")}
			</button>
		</div>
	</fieldset>
	<fieldset>
		<legend id={patternLegend}>{tr("limits.pattern")}</legend>
		<!-- svelte-ignore a11y_interactive_supports_focus -- roving tabindex: the checked radio takes the tab stop, not the group -->
		<div
			class="patterns"
			role="radiogroup"
			aria-labelledby={patternLegend}
			onkeydown={(event) =>
				arrow(event, GROUP_PATTERNS, pattern, "data-pattern", (next) => {
					pattern = next
				})}>
			{#each GROUP_PATTERNS as choice (choice)}
				<!-- biome-ignore lint/a11y/useSemanticElements: pattern buttons, roving tabindex (WAI-ARIA radio group) -->
				<button
					type="button"
					role="radio"
					class="gmark"
					data-pattern={choice}
					data-g={color}
					data-p={choice}
					data-used={usedPatterns.has(choice) ? "" : undefined}
					aria-label={usedPatterns.has(choice)
						? tr("limits.pattern.used", { pattern: tr(`pattern.${choice}`) })
						: tr(`pattern.${choice}`)}
					aria-checked={pattern === choice ? "true" : "false"}
					tabindex={tabStop(GROUP_PATTERNS, pattern, choice)}
					onclick={() => {
						pattern = choice
					}}></button>
			{/each}
		</div>
	</fieldset>
	<div class="actions" data-twin={oncancel ? "" : undefined}>
		{#if oncancel}
			<button type="button" data-variant="quiet" data-action="cancel" onclick={() => oncancel()}>
				{tr("common.cancel")}
			</button>
		{/if}
		<button type="submit" disabled={busy || check.mode === "blocked"}>
			{group ? tr("limits.save") : tr("limits.add")}
		</button>
	</div>
	{#if group && !inUse}
		{@const current = group}
		<div class="danger">
			{#if asking}
				<span class="ask">{tr("cards.group.deleteAsk", { name: current.name })}</span>
				<button
					type="button"
					data-variant="danger"
					data-action="confirm-delete"
					disabled={busy}
					onclick={() => {
						// The question stays until the write lands: a failed delete still shows it.
						ondelete(current)
					}}>
					{tr("common.delete")}
				</button>
				<button type="button" data-variant="quiet" data-action="keep" onclick={() => swap(false, "delete-group")}>
					{tr("cards.group.keep")}
				</button>
			{:else}
				<button
					type="button"
					data-variant="danger"
					data-action="delete-group"
					disabled={busy}
					onclick={() => swap(true, "confirm-delete")}>
					{tr("cards.group.delete")}
				</button>
			{/if}
		</div>
	{/if}
</form>

<style>
	.group-form {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	label {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	input {
		min-inline-size: 0;
		padding: var(--cc-space-3);
		font: inherit;
		font-size: var(--cc-text-md);
		color: var(--cc-text);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	fieldset {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-1);
		min-inline-size: 0;
		padding: 0;
		margin: 0;
		border: 0;
	}

	legend {
		padding: 0;
		margin-bottom: var(--cc-space-1);
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
		text-transform: uppercase;
		letter-spacing: var(--cc-tracking-label);
	}

	/* A field with an error: its border, or the holder group's edge, in the danger colour. */
	[data-problem="error"] {
		border-color: var(--cc-danger);
	}

	.seg[data-problem="error"] {
		box-shadow: inset 0 0 0 var(--cc-border-width) var(--cc-danger);
	}

	.seg {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		gap: var(--cc-space-1);
		padding: var(--cc-space-1);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.seg button {
		align-self: stretch;
		color: var(--cc-text);
		background: transparent;
		border-color: transparent;
	}

	.seg button[aria-checked="true"] {
		font-weight: 650;
		color: var(--cc-success);
		background: var(--cc-surface);
		border-color: var(--cc-border);
	}

	.swatch-row,
	.swatches {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: var(--cc-space-2);
		align-items: center;
	}

	.swatch-row button {
		align-self: center;
	}

	.swatches button[data-color] {
		display: inline-grid;
		place-items: center;
		inline-size: calc(2 * var(--cc-space-4));
		block-size: calc(2 * var(--cc-space-4));
		padding: 0;
		color: var(--g-fg);
		background: var(--g-bg);
		border: var(--cc-border-width) solid color-mix(in oklab, var(--g-fg) 35%, transparent);
		border-radius: 50%;
	}

	.patterns {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		gap: var(--cc-space-2);
	}

	/* A pattern option: the mark itself (app.css's `.gmark`), at the swatches' size. */
	.patterns button[data-pattern] {
		position: relative;
		inline-size: calc(2 * var(--cc-space-4));
		block-size: calc(2 * var(--cc-space-4));
		padding: 0;
		background-color: var(--g-bg);
		background-image: var(--g-pattern);
		background-size: var(--g-pattern-size);
		border: var(--cc-border-width) solid color-mix(in oklab, var(--g-fg) 35%, transparent);
		border-radius: var(--cc-radius-xs);
	}

	.patterns button[data-pattern][aria-checked="true"],
	.swatches button[data-color][aria-checked="true"] {
		box-shadow:
			0 0 0 var(--cc-rule-width) var(--cc-surface),
			0 0 0 calc(2 * var(--cc-rule-width)) var(--g-fg);
	}

	/* A pattern another group wears in this colour: a small dot at its corner. */
	.patterns button[data-used]::after {
		position: absolute;
		inset-block-start: calc(-1 * var(--cc-space-1));
		inset-inline-end: calc(-1 * var(--cc-space-1));
		inline-size: var(--cc-space-2);
		block-size: var(--cc-space-2);
		content: "";
		background: var(--cc-text-muted);
		border: var(--cc-rule-width) solid var(--cc-surface);
		border-radius: 50%;
	}

	.actions {
		display: flex;
		flex-direction: column;
	}

	.actions > button {
		align-self: stretch;
		padding: var(--cc-space-3) var(--cc-space-4);
		font-size: var(--cc-text-md);
		font-weight: 650;
		border-radius: var(--cc-radius-sm);
	}

	/* With *Cancel*: the two side by side, the submit taking the room. */
	.actions[data-twin] {
		flex-direction: row;
		gap: var(--cc-space-3);
	}

	.actions[data-twin] > button[type="submit"] {
		flex: 1;
	}

	.actions > button[data-variant="quiet"] {
		color: var(--cc-text);
		background: var(--cc-surface-sunken);
		border-color: var(--cc-border);
	}

	.danger {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--cc-space-2);
	}

	.ask {
		flex: 1 1 auto;
		font-weight: 600;
	}
</style>
