<script lang="ts">
	import type { DataKind } from "#lib/domain/data-scope"
	import type { PlainDate } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { Backup } from "#lib/storage/transfer-backup"
	import type { PeriodPreset } from "#lib/ui/data-panels"

	import { onMount } from "svelte"

	import FilterChips from "#components/molecules/FilterChips.svelte"
	import PeriodChoices from "#components/molecules/PeriodChoices.svelte"
	import KindRows from "#components/organisms/KindRows.svelte"
	import { DATA_KINDS, withCards } from "#lib/domain/data-scope"
	import { messageOf } from "#lib/i18n/error"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { exportBackup, scopeBackup } from "#lib/storage/transfer-backup"
	import { exportRows, PERIOD_PRESETS, periodProblems, periodScope } from "#lib/ui/data-panels"
	import { formatBytes } from "#lib/ui/data-summary"
	import { markExported } from "#lib/ui/last-export"
	import { backupFile } from "#lib/ui/settings"

	/**
	 * *Export a copy* (DD-253), in the detail panel beside Settings: what goes in the copy as the
	 * filter sheet's sections, *Kinds* (every kind ticked to start; ticking purchases, payments or
	 * lists ticks *Cards and places* and holds it, since a record needs its card) and *Period*
	 * (any date to start, or the last 3 months, the last year or custom days), then the copy as
	 * Restore's table, a row per kind with its count, its size and its file name. The footer:
	 * *Reset* (back to everything), *Copy* (compact JSON, where the browser can write the
	 * clipboard) and *Download* (indented JSON). Either says so in the panel's banner, which
	 * stays open; any change of filter takes the message back.
	 */
	interface Props {
		repo: Repository
		/** The day a period counts back from. */
		today: PlainDate
		/** Clicks the link that saves the file; tests pass one that records. */
		save?: (filename: string, text: string) => void
	}

	const saveFile = (filename: string, text: string) => {
		const url = URL.createObjectURL(new Blob([text], { type: "application/json" }))
		const link = document.createElement("a")
		link.href = url
		link.download = filename
		link.click()
		// Revoking synchronously after click() risks revoking before the browser has started
		// reading the blob; a tick later is safe.
		setTimeout(() => URL.revokeObjectURL(url), 0)
	}

	const { repo, today, save = saveFile }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let kinds = $state<DataKind[]>([...DATA_KINDS])
	let preset = $state<PeriodPreset>("")
	let from = $state("")
	let to = $state("")
	/** Everything stored, read once; the filter cuts it down as it changes. */
	let full = $state.raw<Backup | null>(null)
	let failure = $state.raw<unknown>(null)
	let busy = $state(false)
	/** What the last Download or Copy did, for the banner; a change of filter takes it back. */
	let done = $state<{ file: string } | { copied: true } | null>(null)
	const doneText = $derived.by(() => {
		void lang
		if (!done) return ""
		return "file" in done ? t("export.downloaded", { file: done.file }) : t("export.copied")
	})

	/** Only offered where the browser exposes it: older Firefox and plain-http pages do not. */
	const canCopy = typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function"

	const records = $derived(kinds.some((kind) => kind !== "cards"))
	/** What is wrong with a custom period, on its date (UI-23). */
	const problems = $derived.by(() => {
		void lang
		return records ? periodProblems(preset, from, to) : {}
	})
	const blocked = $derived(Object.keys(problems).length > 0)
	// Cards are not dated: with no record kind ticked the period does not apply.
	const copy = $derived(
		full && kinds.length > 0 && !blocked
			? scopeBackup(full, periodScope(kinds, records ? preset : "", from, to, today))
			: null,
	)
	const file = $derived(copy ? backupFile(copy) : null)
	const rows = $derived.by(() => {
		void lang
		return copy ? exportRows(copy) : []
	})

	const kindOptions = $derived.by(() => {
		void lang
		return DATA_KINDS.map((kind) => ({ value: kind, label: t(`data.kind.${kind}`) }))
	})
	const periodOptions = $derived.by(() => {
		void lang
		return PERIOD_PRESETS.map((value) => ({ value, label: t(`data.period.${value}`) }))
	})

	const failureText = $derived.by(() => {
		void lang
		return failure === null ? "" : messageOf(failure, "backup.error.export")
	})

	/**
	 * A record needs its card: ticking a record kind ticks *Cards and places* with it, and
	 * unticking cards unticks every record kind.
	 */
	const toggleKind = (value: string) => {
		const kind = value as DataKind
		if (kind === "cards") kinds = kinds.includes("cards") ? [] : ["cards", ...kinds]
		else if (kinds.includes(kind)) kinds = kinds.filter((k) => k !== kind)
		else kinds = withCards([...kinds, kind])
		kinds = DATA_KINDS.filter((k) => kinds.includes(k))
		failure = null
		done = null
	}

	const reset = () => {
		kinds = [...DATA_KINDS]
		preset = ""
		from = ""
		to = ""
		failure = null
		done = null
	}

	/** A full copy saved is the last export (DD-258), for Home's reminder; a part is not. */
	const stamp = () => {
		if (copy && !copy.scope) markExported(today)
	}
	const onDownload = () => {
		if (!file) return
		save(file.filename, file.text)
		stamp()
		failure = null
		done = { file: file.filename }
	}

	const onCopy = async () => {
		if (!copy || busy) return
		busy = true
		failure = null
		done = null
		try {
			// Compact, unlike the file: pasted text is carried around, not read.
			await navigator.clipboard.writeText(JSON.stringify(copy))
			stamp()
			done = { copied: true }
		} catch (caught) {
			failure = caught
		} finally {
			busy = false
		}
	}

	onMount(() => {
		void (async () => {
			try {
				full = await exportBackup(repo, new Date())
			} catch (caught) {
				failure = caught
			}
		})()
		return subscribe(() => {
			lang = getLocale()
		})
	})
</script>

<div class="filter-panel" data-panel="export">
	<FilterChips legend={tr("data.kinds")} name="kind" options={kindOptions} selected={kinds} ontoggle={toggleKind} />
	{#if records}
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
				done = null
			}} />
	{/if}
	{#if copy && file}
		<KindRows name="export-rows" {rows} />
	{/if}
</div>
<div class="data-foot">
	<div class="data-banner" role="status">
		{#if failure !== null}
			<p role="alert" class="data-note" data-tone="bad">{failureText}</p>
		{:else if done}
			<p class="data-note" data-tone="good" data-note="done">{doneText}</p>
		{:else if kinds.length === 0}
			<p class="data-note" data-note="pick">{tr("export.pick")}</p>
		{:else if copy && file}
			<p class="data-note" data-note="file">
				{tr("export.file", { size: formatBytes(new Blob([file.text]).size), file: file.filename })}
				{#if !records}
					{tr("export.cardsOnly")}
				{/if}
			</p>
		{:else if !blocked}
			<p class="data-note">{tr("purge.counting")}</p>
		{/if}
	</div>
	<div class="filter-footer">
		<button type="button" data-variant="quiet" data-action="reset" onclick={reset}>{tr("data.reset")}</button>
		{#if canCopy}
			<button type="button" data-variant="quiet" data-action="copy" disabled={!copy || busy} onclick={onCopy}>
				{tr("export.copy")}
			</button>
		{/if}
		<button type="button" data-action="apply" disabled={!file || busy} onclick={onDownload}>
			{tr("export.download")}
		</button>
	</div>
</div>
