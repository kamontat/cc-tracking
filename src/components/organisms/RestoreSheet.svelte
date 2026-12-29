<script lang="ts">
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { MergePlan } from "#lib/storage/merge-plan"
	import type { Repository } from "#lib/storage/repository"
	import type { Backup } from "#lib/storage/transfer-backup"
	import type { RestoredDetail, RestoreStep } from "#lib/ui/restore"
	import type { RestoreStrategy } from "#lib/ui/restore-preview"

	import { onMount } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ModalPanel from "#components/molecules/ModalPanel.svelte"
	import RestorePreview from "#components/organisms/RestorePreview.svelte"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { ensureUnknownLocation } from "#lib/storage/ensure-unknown-location"
	import { linkSavedLists } from "#lib/storage/link-saved-lists"
	import { planMerge, snapshotOf } from "#lib/storage/merge-plan"
	import { migrateLocations } from "#lib/storage/migrate-locations"
	import { migrateOwners } from "#lib/storage/migrate-owners"
	import { seedLocations } from "#lib/storage/seed-locations"
	import { seedOwners } from "#lib/storage/seed-owners"
	import {
		backupCounts,
		countRecords,
		importBackup,
		onlySeededDefaults,
		onlySeededOwners,
		parseAnyBackup,
		replaceWithBackup,
	} from "#lib/storage/transfer-backup"
	import { FormCheck } from "#lib/ui/form-check.svelte"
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
	 * *Restore a copy*, clipboard first, in a sheet. The start offers *Paste from clipboard*
	 * (primary), *Choose a file*, *From a link* and *Paste by hand*; a browser that cannot read the
	 * clipboard opens on the text area instead, with *From a link* under it. *From a link* fetches
	 * the address typed in and names the copy by the link's file. The clipboard and a file are
	 * parsed at once. Into an empty
	 * browser (no records, and locations only the untouched starting places) the copy goes in
	 * straight away, its locations over the seeded ones; otherwise the sheet asks the
	 * question: a *Merge* or *Replace* switch at the top (Merge picked), what the picked way does
	 * under it (`RestorePreview`, the same for both: action tabs over a closed row per kind, DD-250),
	 * then *Cancel* and the picked way's button at the foot. After any
	 * write the starting locations are seeded and every card is pointed at a stored location, then the sheet slides away and `onrestored` runs.
	 * Close, Escape, the backdrop and *Cancel* call `onclose`; the page takes the sheet away, so
	 * a reopened one starts fresh. The text box and the link field are checked through `FormCheck`
	 * (UI-23): *Restore* pressed on a blank box or on a link that is not a web address names it
	 * under the field and holds until it is fixed; the link is judged as it is typed. What the
	 * restore itself met (text that is not a copy, a link that failed) is the alert at the top.
	 */
	interface Props {
		repo: Repository
		/** Where the location and payments markers live. */
		storage?: Storage
		/** The copy is in and the sheet has slid away; the page takes it off screen. */
		onrestored: (detail: RestoredDetail) => void
		/** The reader closed it; the page takes it off screen. */
		onclose: () => void
	}

	const { repo, storage = globalThis.localStorage, onrestored, onclose }: Props = $props()

	/** A parsed copy waiting on the merge-or-replace answer. No `file` means it was pasted. */
	type Pending = { file: string | undefined; backup: Backup; plan: MergePlan }

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let sheet: { leave: (then: () => void) => void } | undefined = $state()
	/** Whether the start step is on offer; without it the sheet opens on the text area. */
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
	/** The question's switch; nothing is written until the foot's button. */
	let strategy = $state<RestoreStrategy>("merge")
	/** A read or write is under way: buttons wait and the sheet holds open. */
	let busy = $state(false)
	/** The copy is in and the sheet is sliding away: it stays busy until it is gone. */
	let leaving = false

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

	/** What the picked way would do, in the reader's language. */
	const preview = $derived.by(() => {
		void lang
		return pending ? restorePreview(pending.plan, strategy) : null
	})

	const failureText = $derived.by(() => {
		void lang
		return failure === null ? "" : restoreFailureText(failure)
	})

	/** Runs `work` with the buttons waiting, keeping any failure to show in the sheet. */
	const run = async (work: () => Promise<void>) => {
		if (busy) return
		busy = true
		failure = null
		try {
			await work()
		} catch (caught) {
			failure = caught
		} finally {
			if (!leaving) busy = false
		}
	}

	/**
	 * Writes the copy, then makes sure every card has a stored location to point at (a copy can
	 * bring cards without their records), and lets the sheet slide away before `onrestored`.
	 */
	const finish = async (
		file: string | undefined,
		backup: Backup,
		write: (repo: Repository, backup: Backup) => Promise<void>,
	) => {
		await write(repo, backup)
		await seedLocations(repo, storage)
		await ensureUnknownLocation(repo)
		await migrateLocations(repo, storage)
		await seedOwners(repo, storage)
		await migrateOwners(repo)
		await linkSavedLists(repo)
		const restored = backupCounts(backup)
		const detail: RestoredDetail = file === undefined ? restored : { file, ...restored }
		leaving = true
		const emit = () => onrestored(detail)
		if (sheet) sheet.leave(emit)
		else emit()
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
			await finish(file, backup, (store, copy) => importBackup(store, copy, { overSeeded: true }))
		} else {
			pending = { file, backup, plan: planMerge(await snapshotOf(repo), backup) }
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
		check.reset()
		slide = back ? "out" : "in"
		step = next
	}

	/** The foot's button: writes the copy the way the switch says. */
	const apply = () => {
		const waiting = pending
		if (!waiting) return
		const replace = strategy === "replace"
		return run(() =>
			finish(waiting.file, waiting.backup, (store, backup) =>
				replace ? replaceWithBackup(store, backup) : importBackup(store, backup),
			),
		)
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

	const onCancel = () => {
		if (sheet) sheet.leave(onclose)
		else onclose()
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

<ModalPanel bind:this={sheet} heading={tr("backup.restore.title")} held={busy} {onclose}>
	{#if failure !== null}
		<p role="alert">{failureText}</p>
	{/if}
	{#if step === "question" && pending}
		<div class="step" data-step="question">
			<p class="ask">
				{pending.file === undefined ? tr("backup.question.pasted") : tr("backup.question.file", { file: pending.file })}
			</p>
			<fieldset class="strategy" aria-label={tr("backup.strategy")} disabled={busy}>
				{#each ["merge", "replace"] as const as option (option)}
					<button
						type="button"
						data-action={`pick-${option}`}
						aria-pressed={strategy === option ? "true" : "false"}
						onclick={() => {
							strategy = option
						}}>
						{tr(option === "merge" ? "backup.merge" : "backup.replace")}
					</button>
				{/each}
			</fieldset>
			<div class="info" data-strategy-info={strategy}>
				{#if preview}
					<RestorePreview {preview} {tr} />
				{/if}
			</div>
			<div class="foot">
				<button type="button" data-variant="quiet" data-action="cancel" disabled={busy} onclick={onCancel}>
					{tr("common.cancel")}
				</button>
				<button
					type="button"
					data-action="apply"
					data-variant={strategy === "replace" ? "danger" : undefined}
					disabled={busy}
					onclick={apply}>
					{tr(strategy === "replace" ? "backup.replace" : "backup.merge")}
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
				<button
					type="submit"
					data-variant="quiet"
					data-action="import-link"
					disabled={busy || check.mode === "blocked"}>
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
</ModalPanel>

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

	.foot > [data-action^="import"],
	.foot > [data-action="apply"] {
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

	/* Merge or Replace, the question's first choice: the segmented look of Settings' choices. A
	   fieldset, so it is named as a group; it keeps none of a fieldset's own frame. */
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

	/* Replace picked, its word turns the danger colour, as its button at the foot does. */
	.strategy button[data-action="pick-replace"][aria-pressed="true"] {
		color: var(--cc-danger);
	}

	/* What the picked way does: it changes with the switch. */
	.info {
		display: flex;
		flex-direction: column;
		gap: var(--cc-space-2);
	}
</style>
