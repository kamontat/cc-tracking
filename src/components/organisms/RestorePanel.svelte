<script lang="ts">
	import type { DataKind } from "#lib/domain/data-scope"
	import type { PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { MergeSnapshot } from "#lib/storage/merge-plan"
	import type { Repository } from "#lib/storage/repository"
	import type { Backup } from "#lib/storage/transfer-backup"
	import type { PeriodPreset } from "#lib/ui/data-panels"
	import type { RestoredDetail, RestoreStep } from "#lib/ui/restore"
	import type { RestoreStrategy } from "#lib/ui/restore-preview"

	import { onMount } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import FilterChips from "#components/molecules/FilterChips.svelte"
	import PeriodChoices from "#components/molecules/PeriodChoices.svelte"
	import RestorePreview from "#components/organisms/RestorePreview.svelte"
	import { DATA_KINDS } from "#lib/domain/data-scope"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { ensureUnknownLocation } from "#lib/storage/ensure-unknown-location"
	import { linkSavedLists } from "#lib/storage/link-saved-lists"
	import { planRestore, snapshotOf } from "#lib/storage/merge-plan"
	import { migrateLocations } from "#lib/storage/migrate-locations"
	import { migrateOwners } from "#lib/storage/migrate-owners"
	import { seedLocations } from "#lib/storage/seed-locations"
	import { seedOwners } from "#lib/storage/seed-owners"
	import {
		applyRestore,
		backupCounts,
		backupScope,
		countRecords,
		importBackup,
		onlySeededDefaults,
		onlySeededOwners,
		parseAnyBackup,
		scopeBackup,
	} from "#lib/storage/transfer-backup"
	import { PERIOD_PRESETS, periodProblems, periodScope } from "#lib/ui/data-panels"
	import { FormCheck } from "#lib/ui/form-check.svelte"
	import { countsText } from "#lib/ui/record-counts"
	import {
		canReadClipboard,
		fetchBackupText,
		linkedFailure,
		linkHintParts,
		linkName,
		linkProblem,
		pasteProblem,
		restoreFailureText,
	} from "#lib/ui/restore"
	import { restorePreview } from "#lib/ui/restore-preview"

	/**
	 * *Restore a copy* (FR-30, DD-253), clipboard first, in the detail panel beside Settings. The
	 * start offers *Paste from clipboard*, *Choose a file*, *From a link* and *Paste by hand*; a
	 * browser that cannot read the clipboard opens on the text area instead, with *From a link*
	 * under it. *From a link* fetches the address typed in and names the copy by the link's file.
	 * Into an empty browser (no records, and locations and owners only the untouched starting
	 * ones) the copy goes in straight away. Otherwise the panel asks, as a filter sheet: *Kinds*
	 * (each the copy holds, all ticked; a kind a partial copy lacks is off), *Period* (any date to
	 * start) and *Strategy* (*Merge*, the newer side wins, or *Replace*, the copy wins), then what
	 * that does (`RestorePreview`, recounted on each change), then *Reset* and the way's
	 * button. Replace asks a second time. The filter reaches both ways: a record out of it is not
	 * touched. After any write the starting locations and owners are seeded and every card is
	 * pointed at a stored location; the panel stays open, says what went in, and goes back to its
	 * start, and `onrestored` runs. The text box and the link field are
	 * checked through `FormCheck` (UI-23).
	 */
	interface Props {
		repo: Repository
		/** Where the location and payments markers live. */
		storage?: Storage
		/** The day a period counts back from. */
		today: PlainDate
		/** The copy is in; the page reads the store again. The panel says so itself and stays. */
		onrestored: (detail: RestoredDetail) => void
	}

	const { repo, storage = globalThis.localStorage, today, onrestored }: Props = $props()

	/** A parsed copy waiting on the answer, with what is stored now. No `file` means it was pasted. */
	type Pending = { file: string | undefined; backup: Backup; here: MergeSnapshot }

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	/** Whether the start step is on offer; without it the panel opens on the text area. */
	const clipboard = canReadClipboard()
	let step = $state<RestoreStep>(clipboard ? "start" : "paste")
	/** Which way the step last slid: in going forward, out on *Back*. None for the first step. */
	let slide = $state<"in" | "out" | undefined>()
	let text = $state("")
	let link = $state("")
	/** The clipboard read was refused, so the text area says to paste by hand. */
	let refused = $state(false)
	/** Why the last parse or write failed, kept raw so a language switch re-translates it. */
	let failure = $state.raw<unknown>(null)
	let pending = $state.raw<Pending | null>(null)
	/** The question's filter and way; nothing is written until the foot's button. */
	let strategy = $state<RestoreStrategy>("merge")
	let kinds = $state<DataKind[]>([...DATA_KINDS])
	let preset = $state<PeriodPreset>("")
	let from = $state("")
	let to = $state("")
	/** Replace pressed once: its button asks again before anything is written. */
	let asking = $state(false)
	/** A read or write is under way: buttons wait. */
	let busy = $state(false)
	/** What the last restore wrote, for the banner; the panel goes back to its start for another. */
	let restored = $state<RestoredDetail | null>(null)
	const restoredText = $derived.by(() => {
		void lang
		if (!restored) return ""
		return restored.file === undefined
			? t("backup.importedText", { counts: countsText(restored) })
			: t("backup.imported", { counts: countsText(restored), file: restored.file })
	})

	const uid = $props.id()
	/** The step on screen, where its field's message is found to scroll to. */
	let stepRoot: HTMLElement | undefined = $state()
	/** The paste step's text box and the link step's field: one shows at a time. */
	const check = new FormCheck<"text" | "link">(uid, () => stepRoot)

	/** The link step's hint, with where to keep a copy as links. */
	const hintParts = $derived.by(() => {
		void lang
		return linkHintParts()
	})

	/** The kinds the copy holds: a partial copy's scope, or every kind. */
	const held = $derived(pending ? backupScope(pending.backup).kinds : DATA_KINDS)
	/** A dated kind is picked and in the copy, so the period applies. */
	const dated = $derived(kinds.some((kind) => kind !== "cards" && held.includes(kind)))
	/** What is wrong with a custom period, on its date (UI-23); the preview waits until it is right. */
	const problems = $derived.by(() => {
		void lang
		return dated ? periodProblems(preset, from, to) : {}
	})
	const blocked = $derived(Object.keys(problems).length > 0)
	const many = (count: number, one: MessageKey, more: MessageKey) => (count === 1 ? tr(one) : tr(more, { count }))

	const scope = $derived(
		periodScope(
			kinds.filter((kind) => held.includes(kind)),
			dated ? preset : "",
			from,
			to,
			today,
		),
	)
	const plan = $derived(pending && !blocked ? planRestore(pending.here, pending.backup, { scope, strategy }) : null)

	/** What the picked filter and way would do, in the reader's language. */
	const preview = $derived.by(() => {
		void lang
		return plan ? restorePreview(plan, strategy) : null
	})
	/** How many records the way writes. */
	const writes = $derived(
		preview ? preview.counts.add + preview.counts.update + preview.counts.archive + preview.counts.delete : 0,
	)

	const kindOptions = $derived.by(() => {
		void lang
		return DATA_KINDS.map((kind) => ({ value: kind, label: t(`data.kind.${kind}`) }))
	})
	const periodOptions = $derived.by(() => {
		void lang
		return PERIOD_PRESETS.map((value) => ({ value, label: t(`data.period.${value}`) }))
	})
	const strategyOptions = $derived.by(() => {
		void lang
		return (["merge", "replace"] as const).map((value) => ({ value, label: t(`backup.strategy.${value}`) }))
	})

	const applyLabel = $derived.by(() => {
		void lang
		if (writes === 0) return t("restore.nothing")
		const many = writes !== 1
		if (strategy === "merge") return t(many ? "restore.merge.many" : "restore.merge.one", { count: writes })
		if (asking) return t(many ? "restore.replaceYes.many" : "restore.replaceYes.one", { count: writes })
		return t(many ? "restore.replace.many" : "restore.replace.one", { count: writes })
	})

	const failureText = $derived.by(() => {
		void lang
		return failure === null ? "" : restoreFailureText(failure)
	})

	/** Any change of filter or way takes back Replace's second ask. */
	const changed = () => {
		asking = false
	}

	const toggleKind = (value: string) => {
		const kind = value as DataKind
		kinds = kinds.includes(kind)
			? kinds.filter((k) => k !== kind)
			: DATA_KINDS.filter((k) => k === kind || kinds.includes(k))
		changed()
	}

	/** *Reset*: every kind the copy holds, any date, Merge. */
	const reset = () => {
		kinds = [...DATA_KINDS]
		preset = ""
		from = ""
		to = ""
		strategy = "merge"
		changed()
	}

	/** Runs `work` with the buttons waiting, keeping any failure to show in the panel. */
	const run = async (work: () => Promise<void>) => {
		if (busy) return
		busy = true
		failure = null
		restored = null
		try {
			await work()
		} catch (caught) {
			failure = caught
			asking = false
		} finally {
			busy = false
		}
	}

	/**
	 * Writes the copy, then makes sure every card has a stored location to point at (a copy can
	 * bring cards without their records), then says what went in, goes back to the start for
	 * another copy, and calls `onrestored` so the page reads the store again.
	 */
	const finish = async (file: string | undefined, written: Backup, write: (repo: Repository) => Promise<void>) => {
		await write(repo)
		await seedLocations(repo, storage)
		await ensureUnknownLocation(repo)
		await migrateLocations(repo, storage)
		await seedOwners(repo, storage)
		await migrateOwners(repo)
		await linkSavedLists(repo)
		const counts = backupCounts(written)
		const detail: RestoredDetail = file === undefined ? counts : { file, ...counts }
		pending = null
		asking = false
		text = ""
		slide = undefined
		step = clipboard ? "start" : "paste"
		restored = detail
		onrestored(detail)
	}

	/** Parses `text`, then restores it at once into an empty browser or asks first otherwise. */
	const start = async (file: string | undefined, source: string) => {
		const backup = parseAnyBackup(source)
		const existing = await countRecords(repo)
		const empty =
			Object.values(existing).every((count) => count === 0) &&
			onlySeededDefaults(await repo.listLocations()) &&
			onlySeededOwners(await repo.listOwners())
		if (empty) {
			await finish(file, backup, (store) => importBackup(store, backup, { overSeeded: true }))
		} else {
			pending = { file, backup, here: await snapshotOf(repo) }
			step = "question"
		}
	}

	const onClipboard = () =>
		run(async () => {
			let read: string
			try {
				read = await navigator.clipboard.readText()
			} catch {
				refused = true
				slide = "in"
				step = "paste"
				return
			}
			await start(undefined, read)
		})

	const onFile = (event: Event) => {
		const input = event.currentTarget as HTMLInputElement
		const file = input.files?.[0]
		if (!file) return
		input.value = ""
		return run(async () => start(file.name, await file.text()))
	}

	const onLink = () =>
		run(async () => {
			const source = await fetchBackupText(link)
			try {
				await start(linkName(link), source)
			} catch (caught) {
				throw linkedFailure(caught, link)
			}
		})

	/** Moves to `next`, sliding it in from the end, or from the start on `back`, leaving the last failure behind. */
	const goTo = (next: RestoreStep, back = false) => {
		failure = null
		restored = null
		check.reset()
		slide = back ? "out" : "in"
		step = next
	}

	/** The foot's button: writes the plan shown. Replace asks once more first. */
	const apply = () => {
		const waiting = pending
		const chosen = plan
		if (!waiting || !chosen) return
		if (strategy === "replace" && !asking) {
			asking = true
			return
		}
		return run(() => finish(waiting.file, scopeBackup(waiting.backup, scope), (store) => applyRestore(store, chosen)))
	}

	/** *Restore* on the text box: blank, it is named and held; else the text is restored. */
	const onPaste = () => {
		const problem = pasteProblem(text)
		if (!check.submit(problem ? { text: problem } : {})) return
		return run(() => start(undefined, text))
	}

	/** *Restore* on the link: not a web address, it is named and held; else it is fetched. */
	const onLinkSubmit = (event: SubmitEvent) => {
		event.preventDefault()
		const problem = linkProblem(link)
		if (!check.submit(problem ? { link: problem } : {})) return
		return onLink()
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<!-- The message under a field with a problem; inside the field's label it is the field's description. -->
{#snippet problem(field: "text" | "link")}
	{@const found = check.problems[field]}
	{#if found}
		<FieldProblem id={check.id(field)} level={found.level} text={tr(found.key, found.params)} />
	{/if}
{/snippet}

{#if step === "question" && pending}
	<div class="filter-panel" data-step="question">
		<p class="ask">
			{pending.file === undefined ? tr("backup.question.pasted") : tr("backup.question.file", { file: pending.file })}
		</p>
		<FilterChips
			legend={tr("data.kinds")}
			name="kind"
			options={kindOptions}
			selected={kinds.filter((kind) => held.includes(kind))}
			disabled={DATA_KINDS.filter((kind) => !held.includes(kind))}
			ontoggle={toggleKind} />
		{#if dated}
			<PeriodChoices
				legend={tr("data.period")}
				name="period"
				options={periodOptions}
				value={preset}
				{from}
				{to}
				{problems}
				labels={{ from: tr("tx.filter.from"), to: tr("tx.filter.to"), before: tr("data.before") }}
				onchange={(patch) => {
					if (patch.value !== undefined) preset = patch.value as PeriodPreset
					if (patch.from !== undefined) from = patch.from
					if (patch.to !== undefined) to = patch.to
					changed()
				}} />
		{/if}
		<FilterChips
			legend={tr("data.strategy")}
			name="strategy"
			options={strategyOptions}
			selected={[strategy]}
			ontoggle={(value) => {
				strategy = value as RestoreStrategy
				changed()
			}} />
		{#if preview}
			<RestorePreview {preview} {tr} />
		{/if}
	</div>
	<div class="data-foot">
		<div class="data-banner" role="status">
			{#if failure !== null}
				<p role="alert" class="data-note" data-tone="bad">{failureText}</p>
			{/if}
			{#if preview?.nothing && !blocked}
				<p class="data-note" data-note="nothing">{tr("backup.preview.nothing")}</p>
			{/if}
			{#if preview && strategy === "replace" && (preview.deletes > 0 || preview.overwrites > 0)}
				<p class="data-note" data-tone="bad" data-note="loss">
					{#if preview.deletes > 0}
						<span>{many(preview.deletes, "backup.loss.deleted.one", "backup.loss.deleted.many")}</span>
					{/if}
					{#if preview.overwrites > 0}
						<span>{many(preview.overwrites, "backup.loss.overwritten.one", "backup.loss.overwritten.many")}</span>
					{/if}
				</p>
			{/if}
			{#if asking}
				<p class="data-note" data-tone="bad" data-note="ask">{tr("restore.ask")}</p>
			{/if}
		</div>
		<div class="filter-footer">
			{#if asking}
				<button type="button" data-variant="quiet" data-action="keep" disabled={busy} onclick={changed}>
					{tr("restore.keep")}
				</button>
			{:else}
				<button type="button" data-variant="quiet" data-action="reset" disabled={busy} onclick={reset}>
					{tr("data.reset")}
				</button>
			{/if}
			<button
				type="button"
				data-action="apply"
				data-variant={strategy === "replace" ? "danger" : undefined}
				disabled={busy || writes === 0}
				onclick={apply}>
				{applyLabel}
			</button>
		</div>
	</div>
{:else if step === "paste"}
	<div class="step" data-step="paste" data-slide={slide} bind:this={stepRoot}>
		{#if refused}
			<p class="hint">{tr("backup.clipboardRefused")}</p>
		{/if}
		<label>
			{tr("backup.pasteLabel")}
			<!-- Live once touched: emptied again, it is named at once; text clears it. -->
			<textarea
				rows="6"
				spellcheck="false"
				bind:value={text}
				oninput={() => check.set("text", pasteProblem(text))}
				{...check.attrs("text")}></textarea>
			{@render problem("text")}
		</label>
		<div class="foot">
			{#if clipboard}
				<button
					type="button"
					data-variant="quiet"
					data-action="back"
					disabled={busy}
					onclick={() => goTo("start", true)}>
					<SvgIcon name="back" />
					{tr("common.back")}
				</button>
			{/if}
			<button
				type="button"
				data-variant="quiet"
				data-action="import-text"
				disabled={busy || check.mode === "blocked"}
				onclick={onPaste}>
				<SvgIcon name="restore" />
				{tr("backup.importText")}
			</button>
		</div>
		{#if !clipboard}
			<button type="button" data-variant="quiet" data-action="from-link" disabled={busy} onclick={() => goTo("link")}>
				<SvgIcon name="link" />
				{tr("backup.fromLink")}
			</button>
		{/if}
	</div>
{:else if step === "link"}
	<form class="step" data-step="link" data-slide={slide} novalidate bind:this={stepRoot} onsubmit={onLinkSubmit}>
		<label>
			{tr("backup.linkLabel")}
			<!-- Live: something typed that is not a web address is named at once; blank waits for a press. -->
			<input
				type="url"
				inputmode="url"
				autocomplete="off"
				spellcheck="false"
				bind:value={link}
				oninput={() => check.set("link", link.trim() === "" ? null : linkProblem(link))}
				{...check.attrs("link")}>
			{@render problem("link")}
		</label>
		<p class="hint">
			{#each hintParts as part, index (index)}
				{#if part.href}
					<a href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>
				{:else}
					{part.text}
				{/if}
			{/each}
		</p>
		<div class="foot">
			<button
				type="button"
				data-variant="quiet"
				data-action="back"
				disabled={busy}
				onclick={() => goTo(clipboard ? "start" : "paste", true)}>
				<SvgIcon name="back" />
				{tr("common.back")}
			</button>
			<button type="submit" data-variant="quiet" data-action="import-link" disabled={busy || check.mode === "blocked"}>
				<SvgIcon name="restore" />
				{tr("backup.importText")}
			</button>
		</div>
	</form>
{:else}
	<div class="step" data-step="start" data-slide={slide}>
		<button type="button" data-variant="quiet" data-action="paste-clipboard" disabled={busy} onclick={onClipboard}>
			<SvgIcon name="clipboard" />
			{tr("backup.fromClipboard")}
		</button>
		<label class="file">
			<SvgIcon name="file" />
			{tr("backup.import")}
			<input type="file" accept="application/json" data-action="choose-file" disabled={busy} onchange={onFile}>
		</label>
		<button type="button" data-variant="quiet" data-action="from-link" disabled={busy} onclick={() => goTo("link")}>
			<SvgIcon name="link" />
			{tr("backup.fromLink")}
		</button>
		<button
			type="button"
			class="by-hand"
			data-variant="quiet"
			data-action="paste-by-hand"
			disabled={busy}
			onclick={() => goTo("paste")}>
			<SvgIcon name="keyboard" />
			{tr("backup.paste")}
		</button>
	</div>
{/if}
{#if step !== "question" && (failure !== null || restored)}
	<div class="data-foot">
		<div class="data-banner" role="status">
			{#if failure !== null}
				<p role="alert" class="data-note" data-tone="bad">{failureText}</p>
			{:else}
				<p class="data-note" data-tone="good" data-note="done">{restoredText}</p>
			{/if}
		</div>
	</div>
{/if}

<style>
	.step {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-3);
	}

	/* A step slides in from the end, as a page pushed on; *Back* brings the step before in from the
	   start. The same motion as the detail panel's form (DD-205). */
	.step[data-slide="in"] {
		animation: restore-forward var(--cc-sheet-motion) var(--cc-sheet-ease);
	}

	.step[data-slide="out"] {
		animation: restore-backward var(--cc-sheet-motion) var(--cc-sheet-ease);
	}

	@keyframes restore-forward {
		from {
			opacity: 0;
			transform: translateX(var(--cc-space-7));
		}
	}

	@keyframes restore-backward {
		from {
			opacity: 0;
			transform: translateX(calc(var(--cc-space-7) * -1));
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.step[data-slide] {
			animation: none;
		}
	}

	/* Every way in, Back and Restore are the same quiet button, an icon before the words. */
	.step > button,
	.foot > button,
	.file {
		display: flex;
		/* A label is a column app-wide; the icon sits before the words. */
		flex-direction: row;
		gap: var(--cc-space-2);
		align-items: center;
		justify-content: center;
		align-self: stretch;
		padding: var(--cc-space-3) var(--cc-space-4);
		font-size: var(--cc-text-md);
		font-weight: 650;
		text-align: center;
	}

	/* The file picker, dressed as a quiet button. The input is clipped out of sight but kept in
	   the layout and the tab order, so the label's focus ring follows the keyboard. */
	.file {
		position: relative;
		/* A label takes the body's leading; a button's is tighter, so match it or the file
		   choice stands taller than the buttons around it. */
		line-height: 1.2;
		color: var(--cc-text);
		cursor: pointer;
		background: var(--cc-surface-sunken);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	.file:hover {
		background: var(--cc-border);
	}

	.file:focus-within {
		box-shadow: var(--cc-focus-ring);
	}

	.file input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		padding: 0;
		cursor: pointer;
		opacity: 0;
	}

	/* Back and Restore share a line, Restore taking the room Back leaves. */
	.foot {
		display: flex;
		/* The reset makes every div a column. */
		flex-direction: row;
		gap: var(--cc-space-2);
	}

	.foot > [data-action^="import"] {
		flex: 1;
	}

	/* *Paste by hand* reads as a text link, the least of the ways in. */
	.step > .by-hand {
		gap: var(--cc-space-1);
		align-self: center;
		padding: var(--cc-space-1);
		font-size: var(--cc-text-sm);
		font-weight: 400;
		color: var(--cc-link);
		text-decoration: underline;
		background: transparent;
		border-color: transparent;
	}

	.step > .by-hand:hover {
		background: transparent;
	}

	.step :global(.icon) {
		flex: none;
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	.step textarea,
	.step input[type="url"] {
		inline-size: 100%;
		padding: var(--cc-space-2);
		font-family: var(--cc-font-mono);
		font-size: var(--cc-text-xs);
		color: var(--cc-text);
		resize: vertical;
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-sm);
	}

	/* A field with an error: its border in the danger colour. */
	.step textarea[data-problem="error"],
	.step input[type="url"][data-problem="error"] {
		border-color: var(--cc-danger);
	}

	.hint {
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}

	.ask {
		font-weight: 600;
	}
</style>
