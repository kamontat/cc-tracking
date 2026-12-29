<script lang="ts">
	import type { Snippet } from "svelte"
	import type { Card, LimitGroup, ListLine, OwnerRecord, PurchaseList } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount, tick, untrack } from "svelte"

	import CardIdLabel from "#components/atoms/CardIdLabel.svelte"
	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ModalPanel from "#components/molecules/ModalPanel.svelte"
	import { shopName } from "#lib/domain/annual-fee"
	import { addDays, headerDate } from "#lib/domain/date"
	import { lineAmount, withNote } from "#lib/domain/list-entry"
	import { formatAmount, formatAmountInput } from "#lib/domain/money"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { cardHolder, cardLine, cardName, groupColor, groupPattern } from "#lib/ui/card-label"
	import { FormCheck, type Problem, problemError } from "#lib/ui/form-check.svelte"

	/**
	 * The spender's reply to a sent list, drawn as the builder is (DD-195): a row per card in one
	 * row panel, each saying what was answered and what was made, opening its card's sheet. The
	 * sheet is headed by the card and steps ‹ › to the card before or after; each of the card's
	 * orders is a Made / Not made toggle, then what was planned beside the real amount (the box to
	 * type in once made, with *Use planned* when it is off the plan), and a note. Checked through
	 * `FormCheck` (UI-23): *Save* starts open; a press with a line unanswered or a real amount that
	 * is not money names each on its card's row (and in its sheet), scrolls to the topmost and holds
	 * until every one is fixed. Answering a line clears its own, and an amount is judged as it is
	 * typed. A not-made line can move to tomorrow's draft. The
	 * sheet is the page's to keep in history: every change asks `onsheet`. `side` takes the page's
	 * own actions, after Save (Cancel list).
	 */
	interface Props {
		/** The sent list being answered: its lines are the starting answers. */
		list: PurchaseList
		cards: Card[]
		/** The stored limit groups, in order: a card's chip takes its group's colour. */
		groups: LimitGroup[]
		/** The stored owners, to name a holder by its record (RD-30). */
		owners?: readonly OwnerRecord[]
		/** The card whose sheet is open, or null. */
		sheet: string | null
		/** Asks the page to open, move or close the sheet. */
		onsheet: (cardId: string | null) => void
		/** The page's own actions, in the side panel after Save. */
		side?: Snippet
		onsavereply: (detail: { lines: ListLine[]; moveUnmade: boolean }) => void
	}

	const { list, cards, groups, owners = [], sheet, onsheet, side, onsavereply }: Props = $props()

	/** One line's answer: unanswered, made or not, the real amount and the note as typed. */
	type Answer = { made: boolean | undefined; text: string; note: string }

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	const startAnswers = (from: PurchaseList): Answer[] =>
		from.lines.map((line) => ({
			made: line.made,
			text: formatAmountInput(line.actual ?? line.amount),
			note: line.note ?? "",
		}))

	// The answers live here, not in the buttons or inputs, so a re-render keeps them. A fresh
	// copy of the same list (the page reloads after every change) keeps what was typed; only a
	// different list starts afresh.
	let answers = $state<Answer[]>(untrack(() => startAnswers(list)))
	let moveUnmade = $state(true)

	/**
	 * A field the reply can name as wrong, keyed by the line's place on the list (stable: a list's
	 * lines never change while it is answered, and another list resets the check): whether line
	 * `i` is answered, and whether its real amount is money.
	 */
	type Field = `answer-${number}` | `amount-${number}`
	const answerField = (index: number): Field => `answer-${index}`
	const amountField = (index: number): Field => `amount-${index}`
	const uid = $props.id()
	let layout = $state<HTMLElement | undefined>()
	const check = new FormCheck<Field>(uid, () => layout)

	let seenId = untrack(() => list.id)
	$effect.pre(() => {
		const next = list
		if (next.id === seenId) return
		seenId = next.id
		untrack(() => {
			answers = startAnswers(next)
			moveUnmade = true
			check.reset()
		})
	})

	let sheetRef = $state<ReturnType<typeof ModalPanel> | undefined>()
	let stepRoot = $state<HTMLElement | undefined>()

	/** The real amount in satang; null when it is blank or not money. */
	const real = (index: number): number | null => {
		const amount = lineAmount(answers[index]?.text ?? "")
		return amount === null || amount === 0 ? null : amount
	}

	/** What is wrong with line `index`'s answer, or null. */
	const answerProblem = (index: number): Problem | null =>
		answers[index]?.made === undefined ? problemError("reply.error.answerLine") : null

	/** What is wrong with line `index`'s real amount, or null: only a made line has one. */
	const amountProblem = (index: number): Problem | null =>
		answers[index]?.made === true && real(index) === null ? problemError("quickAdd.error.badAmount") : null

	/**
	 * A line's live check after it changed: an answer clears its own message, and the amount is
	 * judged as it stands (Not made puts it aside).
	 */
	const recheck = (index: number) => {
		check.set(answerField(index), null)
		check.set(amountField(index), amountProblem(index))
	}

	const setAnswer = (index: number, change: Partial<Answer>) => {
		answers = answers.map((answer, i) => (i === index ? { ...answer, ...change } : answer))
		if ("made" in change || "text" in change) recheck(index)
	}

	/** A card row's own marks while one of its lines has a problem: the unanswered line, and whether an amount is wrong. */
	const rowProblems = (indexes: number[]) => ({
		unanswered: indexes.find((i) => check.problems[answerField(i)] !== undefined),
		bad: indexes.some((i) => check.problems[amountField(i)] !== undefined),
	})

	/** The id of the message on a card's row, apart from its sheet's (both can be on the page at once). */
	const rowProblemId = (index: number) => `${check.id(answerField(index))}-row`

	const byId = $derived(new Map(cards.map((card) => [card.id, card])))

	/** The name of a line's shop on its card (DD-238), if it names one the card still lists. */
	const lineShop = (line: ListLine | undefined) => (line ? shopName(byId.get(line.cardId), line.shopId) : undefined)
	const answered = $derived(answers.filter((a) => a.made !== undefined).length)
	const allAnswered = $derived(answered === list.lines.length)
	const madeIndexes = $derived(list.lines.flatMap((_, i) => (answers[i]?.made === true ? [i] : [])))
	const total = $derived(madeIndexes.reduce((sum, i) => sum + (real(i) ?? 0), 0))
	const unmade = $derived(list.lines.filter((_, i) => answers[i]?.made === false))

	/** The list's cards in the order they first appear, each with the indexes of its lines (its orders). */
	const groupsOfLines = $derived.by(() => {
		const out = new Map<string, number[]>()
		list.lines.forEach((line, i) => {
			out.set(line.cardId, [...(out.get(line.cardId) ?? []), i])
		})
		return [...out].map(([cardId, indexes]) => ({ cardId, indexes }))
	})

	/** A card's row: what its orders were planned at, made for, how many are answered, and its words. */
	const viewOf = (cardId: string, indexes: number[]) => {
		void lang
		const planned = indexes.reduce((sum, i) => sum + (list.lines[i]?.amount ?? 0), 0)
		const done = indexes.filter((i) => answers[i]?.made !== undefined).length
		const made = indexes.filter((i) => answers[i]?.made === true)
		const bad = made.some((i) => real(i) === null)
		const madeTotal = made.reduce((sum, i) => sum + (real(i) ?? 0), 0)
		const diff = bad ? 0 : made.reduce((sum, i) => sum + (real(i) ?? 0) - (list.lines[i]?.amount ?? 0), 0)
		const parts: string[] = []
		if (indexes.length > 1) parts.push(tr("purchaseList.row.orders", { count: indexes.length }))
		if (done === 0) parts.push(tr("reply.row.unanswered"))
		else if (done < indexes.length) parts.push(tr("reply.row.partial", { answered: done, count: indexes.length }))
		else if (made.length === indexes.length) parts.push(tr("reply.made"))
		else if (made.length === 0) parts.push(tr("reply.notMade"))
		else parts.push(tr("reply.row.mixed", { made: made.length, notMade: indexes.length - made.length }))
		if (bad) parts.push(tr("purchaseList.row.bad"))
		else if (diff !== 0) parts.push(diffText(diff))
		// Where to buy (DD-238): the spender reads it, never changes it.
		const named = indexes.map((i) => lineShop(list.lines[i]) ?? "")
		const shops = [...new Set(named)].filter(Boolean)
		if (shops.length > 0) parts.push(tr("merchant.at", { name: shops.join(", ") }))
		const noted = indexes.map((i) => answers[i]?.note.trim() ?? "").filter(Boolean)
		if (noted.length > 0) parts.push(noted.join(", "))
		const pending = done < indexes.length
		const unmade = !pending && made.length === 0
		// The row's own toggle: pressed only when every order is answered the same way.
		const state = !pending && made.length === indexes.length ? "made" : unmade ? "not-made" : null
		return {
			cardId,
			indexes,
			card: byId.get(cardId),
			pending,
			unmade,
			bad,
			state,
			// What was made once every order is answered; until then, or when nothing was, the plan.
			sum: pending || unmade ? planned : madeTotal,
			detail: parts.join(" · "),
		}
	}

	const views = $derived(groupsOfLines.map((g) => viewOf(g.cardId, g.indexes)))
	const at = $derived(sheet === null ? -1 : views.findIndex((v) => v.cardId === sheet))
	const sheetView = $derived(at === -1 ? null : views[at])

	const summary = $derived.by(() => {
		if (!allAnswered) return tr("reply.answerAll", { answered, count: list.lines.length })
		return tr("reply.summary", { made: madeIndexes.length, notMade: list.lines.length - madeIndexes.length })
	})

	const label = $derived.by(() => {
		if (!allAnswered || madeIndexes.length === 0) return tr("reply.save.none")
		if (madeIndexes.length === 1) return tr("reply.save.one")
		return tr("reply.save.many", { count: madeIndexes.length })
	})

	const moveText = $derived.by(() => {
		void lang
		return tr("reply.move", {
			cards: [...new Set(unmade.map((line) => line.cardId))].map((id) => cardName(id, byId.get(id))).join(", "),
			date: headerDate(addDays(list.date, 1), getLocale(), false),
		})
	})

	function diffText(diff: number) {
		return tr("reply.diff", { diff: `${diff > 0 ? "+" : ""}${formatAmount(diff)}` })
	}

	/** A card's `id) name`, re-read when the language changes (a missing card's dash is translated). */
	/** The open card's holder, named in the sheet's heading after the card (RD-30). */
	const sheetHolder = $derived.by(() => {
		const card = sheet ? byId.get(sheet) : undefined
		return card ? cardHolder(card, groups, owners) : null
	})

	const panelLabel = (id: string) => {
		void lang
		return cardLine(id, byId.get(id), { short: true })
	}

	/**
	 * Listens on the box itself, rather than through Svelte's delegated
	 * root listener, so an `input` that does not bubble still records what was typed.
	 */
	const typed = (index: number, field: "text" | "note") => (input: HTMLInputElement) => {
		const handle = () => {
			setAnswer(index, { [field]: input.value })
		}
		input.addEventListener("input", handle)
		return () => input.removeEventListener("input", handle)
	}

	/** Made: the real amount's box shows, and takes the focus, as the builder's first amount does. */
	const answerMade = async (index: number) => {
		setAnswer(index, { made: true })
		await tick()
		const order = list.lines.slice(0, index).filter((l) => l.cardId === list.lines[index]?.cardId).length
		stepRoot?.querySelector<HTMLInputElement>(`[data-order="${order}"] [data-field="actual"]`)?.focus()
	}

	/** A row's own Made or Not made: every order of its card answered at once, the sheet left shut. */
	const answerCard = (indexes: number[], made: boolean) => {
		answers = answers.map((answer, i) => (indexes.includes(i) ? { ...answer, made } : answer))
		for (const index of indexes) recheck(index)
	}

	/** Plays the sheet's exit, then closes it; at once with no sheet. */
	const closeSheet = () => {
		if (sheetRef) sheetRef.leave(() => onsheet(null))
		else onsheet(null)
	}

	/** Enter in a sheet's box closes it, as *Done* does. */
	const onEnter = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || event.isComposing) return
		event.preventDefault()
		closeSheet()
	}

	const save = () => {
		const found: Partial<Record<Field, Problem>> = {}
		list.lines.forEach((_, i) => {
			const unanswered = answerProblem(i)
			if (unanswered) found[answerField(i)] = unanswered
			const bad = amountProblem(i)
			if (bad) found[amountField(i)] = bad
		})
		if (!check.submit(found)) return
		const lines = list.lines.map((line, i): ListLine => {
			const made = answers[i]?.made === true
			const amount = real(i)
			const reply: ListLine =
				made && amount !== null && amount !== line.amount
					? { cardId: line.cardId, amount: line.amount, made, actual: amount }
					: { cardId: line.cardId, amount: line.amount, made }
			const answered = withNote(reply, answers[i]?.note)
			return line.shopId ? { ...answered, shopId: line.shopId } : answered
		})
		onsavereply({ lines, moveUnmade })
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

{#snippet chip(cardId: string, card: Card | undefined)}
	<span
		class="mini"
		data-g={groupColor(card, groups) ?? undefined}
		data-p={groupPattern(card, groups)}
		aria-hidden={card ? undefined : "true"}
		>{card?.last4 ?? ""}</span
	>
{/snippet}

<!-- The message under a field with a problem; none sits in its control's label. -->
{#snippet problem(field: Field, id = check.id(field))}
	{@const found = check.problems[field]}
	{#if found}
		<FieldProblem {id} level={found.level} text={tr(found.key, found.params)} inLabel={false} />
	{/if}
{/snippet}

{#snippet cardStep(view: ReturnType<typeof viewOf>)}
	{@const many = view.indexes.length > 1}
	<div class="card-step" data-card={view.cardId} bind:this={stepRoot}>
		{#if views.length > 1}
			<div class="nav" row>
				<span class="position">{tr("reply.position", { n: at + 1, count: views.length })}</span>
				<span class="steps" row>
					<button
						type="button"
						data-variant="quiet"
						data-action="prev-card"
						aria-label={tr("purchaseList.prevCard")}
						disabled={at <= 0}
						onclick={() => {
							const prev = views[at - 1]
							if (prev) onsheet(prev.cardId)
						}}>
						<SvgIcon name="back" />
					</button>
					<button
						type="button"
						data-variant="quiet"
						data-action="next-card"
						aria-label={tr("purchaseList.nextCard")}
						disabled={at >= views.length - 1}
						onclick={() => {
							const next = views[at + 1]
							if (next) onsheet(next.cardId)
						}}>
						<SvgIcon name="back" />
					</button>
				</span>
			</div>
		{/if}
		{#each view.indexes as index, order (index)}
			{@const line = list.lines[index]}
			{@const planned = line?.amount ?? 0}
			{@const answer = answers[index] ?? { made: undefined, text: "", note: "" }}
			{@const amount = real(index)}
			{@const diff = amount === null ? 0 : amount - planned}
			<div class="order" data-order={order}>
				<div class="order-top" row>
					{#if many}
						<span class="order-head">{tr("purchaseList.order", { n: order + 1 })}</span>
					{:else}
						<span class="amount-label">{tr("reply.actual")}</span>
					{/if}
					<fieldset
						class="pair toggle small"
						aria-label={tr("reply.wasMade")}
						{...check.attrs(answerField(index), { invalid: false })}>
						<!-- tabindex: the tab stop a named line hands focus to (showFirstError) -->
						<button
							type="button"
							data-variant="quiet"
							data-answer="made"
							tabindex="0"
							aria-pressed={answer.made === true ? "true" : "false"}
							onclick={() => answerMade(index)}>
							<SvgIcon name="check" />{tr("reply.made")}
						</button>
						<button
							type="button"
							data-variant="quiet"
							data-answer="not-made"
							aria-pressed={answer.made === false ? "true" : "false"}
							onclick={() => setAnswer(index, { made: false })}>
							<SvgIcon name="close" />{tr("reply.notMade")}
						</button>
					</fieldset>
				</div>
				{@render problem(answerField(index))}
				{#if answer.made === true}
					<label class="amount-box amount-in" data-figure="real" data-bad={amount === null ? "" : undefined}>
						<span aria-hidden="true">฿</span>
						<input
							inputmode="decimal"
							enterkeyhint="done"
							data-field="actual"
							aria-label={tr("reply.actual")}
							value={answer.text}
							{@attach typed(index, "text")}
							onkeydown={onEnter}
							{...check.attrs(amountField(index))}>
					</label>
				{:else}
					<div class="amount-big" data-figure="real" data-unmade={answer.made === false ? "" : undefined}>
						{#if answer.made === false}
							<s>{formatAmount(planned)}</s>
						{:else}
							<b>{formatAmount(planned)}</b>
						{/if}
					</div>
				{/if}
				<div class="under" row>
					<span class="plan">
						<span data-figure="planned">{tr("reply.figure.planned")} {formatAmount(planned)}</span>
						{#if answer.made === true && amount !== null && diff !== 0}
							<button
								type="button"
								data-variant="quiet"
								data-action="use-planned"
								onclick={() => setAnswer(index, { text: formatAmountInput(planned) })}>
								{tr("reply.usePlanned")}
							</button>
						{/if}
					</span>
					{#if check.problems[amountField(index)]}
						{@render problem(amountField(index))}
					{:else if answer.made === true && amount === null}
						<!-- Not money, and not yet named: nothing to compare. -->
					{:else if answer.made === true && diff !== 0}
						<p class="badge diff">{diffText(diff)}</p>
					{:else if answer.made === true}
						<span class="badge">{tr("reply.asPlanned")}</span>
					{:else if answer.made === false}
						<span class="state">{tr("reply.notMadeNote")}</span>
					{:else}
						<span class="state">{tr("reply.row.unanswered")}</span>
					{/if}
				</div>
				{#if lineShop(line)}
					<p class="line-shop" data-field="merchant">{tr("merchant.at", { name: lineShop(line) ?? "" })}</p>
				{/if}
				<label class="line-note">
					{tr("purchaseList.noteLabel")}
					<input
						data-field="note"
						enterkeyhint="done"
						placeholder={tr("purchaseList.notePlaceholder")}
						aria-label={tr("purchaseList.noteFor", { card: cardName(view.cardId, view.card) })}
						value={answer.note}
						{@attach typed(index, "note")}
						onkeydown={onEnter}>
				</label>
			</div>
		{/each}
		<div class="step-actions" row>
			<button type="button" data-action="done" onclick={closeSheet}>{tr("purchaseList.done")}</button>
		</div>
	</div>
{/snippet}

<div class="list-layout list-reply" bind:this={layout}>
	<div class="list-layout__main">
		<div class="row-panel lines">
			<div class="reply-head">
				<b class="progress-words">{tr("reply.progress", { answered, count: list.lines.length })}</b>
				<div
					class="progress"
					role="progressbar"
					aria-label={tr("reply.progress", { answered, count: list.lines.length })}
					aria-valuemin="0"
					aria-valuemax={list.lines.length}
					aria-valuenow={answered}>
					<i style:inline-size="{list.lines.length === 0 ? 0 : (answered / list.lines.length) * 100}%"></i>
				</div>
				<p class="note">{tr("reply.hint")}</p>
			</div>
			{#each views as view (view.cardId)}
				{@const name = cardName(view.cardId, view.card)}
				{@const named = rowProblems(view.indexes)}
				<div class="line" data-card={view.cardId} data-warn={view.bad ? "" : undefined}>
					<!-- A wrong amount is fixed in the sheet this opens, so it is the row's mark for one. -->
					<button
						type="button"
						class="open"
						data-action="open-card"
						data-problem={named.bad ? "error" : undefined}
						onclick={() => onsheet(view.cardId)}>
						{@render chip(view.cardId, view.card)}
						<span class="what">
							<CardIdLabel id={view.cardId} card={view.card} {groups} {owners} />
							<small data-tone={view.bad ? "warn" : undefined}>{view.detail}</small>
						</span>
					</button>
					<span class="answer">
						<fieldset
							class="toggle quick"
							aria-label={tr("reply.wasMade")}
							aria-describedby={named.unanswered === undefined ? undefined : rowProblemId(named.unanswered)}
							data-problem={named.unanswered === undefined ? undefined : "error"}>
							<button
								type="button"
								data-variant="quiet"
								data-answer="made"
								tabindex="0"
								aria-label={tr("reply.madeFor", { card: name })}
								aria-pressed={view.state === "made" ? "true" : "false"}
								onclick={() => answerCard(view.indexes, true)}>
								<SvgIcon name="check" />
							</button>
							<button
								type="button"
								data-variant="quiet"
								data-answer="not-made"
								aria-label={tr("reply.notMadeFor", { card: name })}
								aria-pressed={view.state === "not-made" ? "true" : "false"}
								onclick={() => answerCard(view.indexes, false)}>
								<SvgIcon name="close" />
							</button>
						</fieldset>
						<b class="sum" data-pending={view.pending ? "" : undefined} data-unmade={view.unmade ? "" : undefined}>
							{formatAmount(view.sum)}
						</b>
					</span>
					{#if named.unanswered !== undefined}
						<div class="row-problem">
							{@render problem(answerField(named.unanswered), rowProblemId(named.unanswered))}
						</div>
					{/if}
				</div>
			{/each}
			{#if unmade.length > 0}
				<label class="move">
					<input
						type="checkbox"
						data-field="move"
						checked={moveUnmade}
						onchange={(e) => {
							moveUnmade = e.currentTarget.checked
						}}>
					{moveText}
				</label>
			{/if}
		</div>
	</div>
	<div class="list-layout__side">
		<div class="action-bar" row>
			<span class="summary" class:warned={!allAnswered}>{summary}</span>
			<b class="total">{formatAmount(total)}</b>
			<button type="button" data-action="save-reply" disabled={check.mode === "blocked"} onclick={save}>
				{label}
			</button>
		</div>
		{@render side?.()}
	</div>
</div>

{#if sheetView}
	<ModalPanel bind:this={sheetRef} heading={panelLabel(sheetView.cardId)} onclose={() => onsheet(null)}>
		{#snippet lead()}
			<span
				class="mini"
				data-g={groupColor(sheetView.card, groups) ?? undefined}
				data-p={groupPattern(sheetView.card, groups)}
				aria-hidden="true"
				>{sheetView.card?.last4 ?? ""}</span
			>
		{/snippet}
		{#snippet trail()}
			{#if sheetHolder}
				<span class="holder">{sheetHolder}</span>
			{/if}
		{/snippet}
		{@render cardStep(sheetView)}
	</ModalPanel>
{/if}

<style>
	/* The layout, the side panel and the bar (with its summary, total and button) are app.css's; the
	   card chip is its `.card-panel` and `.mini`, and the rows sit in its `.row-panel`, as on the
	   builder (`ListAmounts`). What follows is what the reply adds on top. */

	/* On a phone the step's gap is tighter than app.css's `.list-layout`; from 900px it takes
	   app.css's grid gap. */
	@media (max-width: 899px) {
		.list-layout {
			gap: var(--cc-space-4);
		}
	}

	.list-reply p {
		margin: 0;
	}

	/* The receipt's head: how many lines are answered, a bar of it, and what to do. */
	.reply-head {
		display: grid;
		gap: var(--cc-space-2);
		padding-block: var(--cc-space-3);
	}

	.progress {
		block-size: var(--cc-space-2);
		overflow: hidden;
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-pill);
	}

	.progress i {
		display: block;
		block-size: 100%;
		background: var(--cc-accent);
		border-radius: inherit;
		transition: inline-size 0.2s ease;
	}

	@media (prefers-reduced-motion: reduce) {
		.progress i {
			transition: none;
		}
	}

	.reply-head .note {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	/* The list: one row panel, a row per card. The card's chip and words open its sheet; its own
	   Made / Not made and what it adds up to sit at the end. */
	.lines {
		display: flex;
		flex-direction: column;
		overflow: clip;
	}

	/* Two lines beside the card's words: its toggle by the name, its sum by the muted line. */
	.lines > .line {
		display: grid;
		grid-template-areas:
			"open toggle"
			"open sum";
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0 var(--cc-space-3);
		padding: var(--cc-space-3) 0;
	}

	.line > .open {
		grid-area: open;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: var(--cc-space-3);
		padding: 0;
		font-size: var(--cc-text-md);
		font-weight: 400;
		line-height: var(--cc-leading);
		white-space: normal;
		text-align: start;
		color: var(--cc-text);
		cursor: pointer;
		background: transparent;
		border: 0;
		border-radius: 0;
	}

	/* Hover is a quiet ground across the row and the panel's side padding (DD-105, DD-109). */
	.lines > .line:has(> .open:hover) {
		background: var(--cc-surface-sunken);
		box-shadow:
			calc(var(--cc-space-4) * -1) 0 0 var(--cc-surface-sunken),
			var(--cc-space-4) 0 0 var(--cc-surface-sunken);
	}

	.line > .open:focus-visible {
		box-shadow: var(--cc-focus-ring-inset);
	}

	/* A row with a real amount that is not money: an amber bar at its start, beside the words (UI-07). */
	.lines > .line[data-warn] {
		box-shadow: inset var(--cc-rule-width) 0 0 var(--cc-warning);
		padding-inline-start: var(--cc-space-2);
	}

	.answer {
		display: contents;
	}

	.what {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-inline-size: 0;
		line-height: 1.35;
	}

	.what b,
	.what :global(.card-label) {
		font-weight: 650;
	}

	.what small {
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
	}

	.what small[data-tone="warn"] {
		font-weight: 600;
		color: var(--cc-warning);
	}

	.sum {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	/* Not every order answered: the planned sum, muted. */
	.sum[data-pending] {
		font-weight: 400;
		color: var(--cc-text-muted);
	}

	/* Nothing made: the planned sum, struck through. */
	.sum[data-unmade] {
		font-weight: 400;
		color: var(--cc-text-muted);
		text-decoration: line-through;
	}

	/* The sum on the muted line's line: its size and height. */
	.answer .sum {
		grid-area: sum;
		justify-self: end;
		align-self: start;
		font-size: var(--cc-text-xs);
		line-height: 1.35;
	}

	/* One card in the sheet: where it is on the list, its orders, and Done at the foot. One track
	   that shrinks to the sheet, so a long unspaced Thai run never widens it past a phone's edge. */
	.card-step {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-3);
	}

	.nav {
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-3);
	}

	.position {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.steps {
		flex: none;
		gap: var(--cc-space-1);
	}

	.steps button {
		display: inline-grid;
		place-items: center;
		padding: var(--cc-space-1);
		line-height: 0;
	}

	.steps :global(.icon),
	.toggle :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	/* After the icon sizes above: the one arrow turned to point forward. */
	.steps button[data-action="next-card"] :global(.icon) {
		transform: scaleX(-1);
	}

	/* An order: the answer, the figures, the note, a line before the next. */
	.order {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--cc-space-2);
	}

	.order + .order {
		padding-block-start: var(--cc-space-3);
		border-top: var(--cc-border-width) solid var(--cc-border);
	}

	.order-head {
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	/* Made / Not made: one segmented toggle on a sunken track, the picked half raised and tinted,
	   so it never reads as the sheet's primary button. */
	.toggle {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--cc-space-1);
		min-inline-size: 0;
		padding: var(--cc-space-1);
		margin: 0;
		background: var(--cc-surface-sunken);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-md);
	}

	.toggle button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--cc-space-2);
		padding-block: var(--cc-space-1);
		color: var(--cc-text-muted);
		background: transparent;
		border-color: transparent;
	}

	.toggle button[data-answer="made"][aria-pressed="true"] {
		color: var(--cc-accent);
		background: var(--cc-accent-surface);
		border-color: var(--cc-accent);
	}

	.toggle button[data-answer="not-made"][aria-pressed="true"] {
		color: var(--cc-danger);
		background: var(--cc-danger-surface);
		border-color: var(--cc-danger);
	}

	/* What the order is (or _Amount paid_) with its small toggle, then the amount the width of the
	   sheet, then the plan and how the amount compares on one line under it (option A). */
	.order-top {
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-2);
	}

	.amount-label {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.amount-big {
		display: flex;
		flex-direction: row;
		align-items: center;
		block-size: calc(var(--cc-amount-height) + 2 * var(--cc-border-width));
		padding: 0 var(--cc-space-3);
		font-size: var(--cc-text-xl);
		font-variant-numeric: tabular-nums;
		color: var(--cc-text-muted);
		background: var(--cc-surface-sunken);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.amount-big[data-unmade] {
		font-weight: 600;
	}

	.under {
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-1) var(--cc-space-2);
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.plan {
		display: inline-flex;
		flex-direction: row;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--cc-space-2);
	}

	/* A link on the plan's line: no button box, so its words sit on the plan's baseline. */
	.plan button {
		min-block-size: 0;
		block-size: auto;
		padding: 0;
		font-size: var(--cc-text-sm);
		font-weight: 600;
		line-height: inherit;
		color: var(--cc-accent);
		background: none;
		border: 0;
	}

	.badge {
		padding: calc(var(--cc-space-1) / 2) var(--cc-space-2);
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-accent);
		background: var(--cc-accent-surface);
		border-radius: var(--cc-radius-pill);
	}

	.badge.diff {
		color: var(--cc-warning);
		background: var(--cc-warning-surface);
	}

	/* A row's message spans it, under the card's words and its toggle. */
	.row-problem {
		grid-column: 1 / -1;
		padding-block-start: var(--cc-space-1);
	}

	/* An unanswered line: its toggle's edge in the danger colour. */
	.toggle[data-problem="error"] {
		border-color: var(--cc-danger);
	}

	/* Where to buy, read only: a muted line above the note. */
	.line-shop {
		font-size: var(--cc-text-sm);
		font-weight: 600;
		color: var(--cc-text-muted);
	}

	.line-note {
		gap: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.line-note input {
		min-inline-size: 0;
		padding-block: var(--cc-space-1);
		font-size: var(--cc-text-md);
		color: var(--cc-text);
	}

	.step-actions {
		gap: var(--cc-space-2);
		padding-block-start: var(--cc-space-1);
	}

	.step-actions button {
		flex: 1 1 0;
		justify-content: center;
		padding-block: var(--cc-space-2);
	}

	/* The move checkbox closes the receipt, beside its words, not above them. */
	.move {
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-2);
		padding-block: var(--cc-space-3);
		font-size: var(--cc-text-sm);
		color: var(--cc-text);
	}

	.move input {
		inline-size: auto;
	}

	/* Button states come after every plain `button` rule above. */
	.toggle button:hover {
		color: var(--cc-text);
		background: var(--cc-surface);
	}

	.steps button:disabled {
		cursor: default;
		opacity: 0.4;
	}

	/* The row's toggle: the sheet's, small, with icons only, as tall as the name's line. */
	.toggle.quick {
		grid-area: toggle;
		justify-self: end;
		align-self: end;
		gap: 0;
		padding: calc(var(--cc-space-1) / 2);
		border-radius: var(--cc-radius-pill);
	}

	.toggle.quick button {
		block-size: calc(var(--cc-text-md) * 1.35);
		padding: 0 var(--cc-space-2);
		border-radius: var(--cc-radius-pill);
	}

	.toggle.quick button :global(.icon) {
		inline-size: var(--cc-text-sm);
		block-size: var(--cc-text-sm);
	}

	/* The sheet's toggle: worded, a control's height, and the picked half filled solid, so the
	   answer reads at a glance. */
	.toggle.small {
		gap: calc(var(--cc-space-1) / 2);
		padding: calc(var(--cc-space-1) / 2);
		border-radius: var(--cc-radius-pill);
	}

	.toggle.small button {
		block-size: calc(var(--cc-text-sm) * 2);
		padding: 0 var(--cc-space-2);
		font-size: var(--cc-text-sm);
		font-weight: 600;
		border-radius: var(--cc-radius-pill);
	}

	.toggle.small button :global(.icon) {
		inline-size: var(--cc-text-sm);
		block-size: var(--cc-text-sm);
	}

	.toggle.small button[data-answer="made"][aria-pressed="true"] {
		color: var(--cc-accent-text);
		background: var(--cc-accent);
		border-color: var(--cc-accent);
	}

	.toggle.small button[data-answer="not-made"][aria-pressed="true"] {
		color: var(--cc-accent-text);
		background: var(--cc-danger);
		border-color: var(--cc-danger);
	}

	/* The open card's holder beside its name in the sheet's heading. */
	.holder {
		flex: none;
		padding: 0 var(--cc-space-2);
		font-size: var(--cc-text-xs);
		font-weight: 600;
		color: var(--cc-text-muted);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-pill);
	}

	/* Made: the amount field the sheet's width, its figure taking what the ฿ leaves. */
	.order > [data-figure="real"] {
		inline-size: 100%;
	}

	.order > [data-figure="real"] input {
		flex: 1 1 auto;
	}
</style>
