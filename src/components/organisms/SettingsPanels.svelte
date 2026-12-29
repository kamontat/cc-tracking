<script lang="ts">
	import type { Snippet } from "svelte"
	import type { LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { AddressBar } from "#lib/ui/address-bar"
	import type { PurgedDetail } from "#lib/ui/purge"
	import type { RestoredDetail } from "#lib/ui/restore"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, untrack } from "svelte"

	import StorageMeter from "#components/atoms/StorageMeter.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import SidePanel from "#components/molecules/SidePanel.svelte"
	import DeletePanel from "#components/organisms/DeletePanel.svelte"
	import ExportPanel from "#components/organisms/ExportPanel.svelte"
	import LocationsEditor from "#components/organisms/LocationsEditor.svelte"
	import OwnersEditor from "#components/organisms/OwnersEditor.svelte"
	import RestorePanel from "#components/organisms/RestorePanel.svelte"
	import { today } from "#lib/domain/date"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { forceRefresh } from "#lib/offline/register"
	import { exportBackup } from "#lib/storage/transfer-backup"
	import { browserBar } from "#lib/ui/address-bar"
	import {
		type DataSummary,
		meterLabel,
		storageUse,
		storedBytes,
		summariseData,
		summaryLine,
		summaryRows,
	} from "#lib/ui/data-summary"
	import { developerMode, setDeveloperMode } from "#lib/ui/developer-mode.svelte"
	import { applyExperiments, EXPERIMENTS, experiments, setExperiment } from "#lib/ui/experiments.svelte"
	import { createPageState } from "#lib/ui/page-state"
	import { purgedMessage } from "#lib/ui/purge"
	import { countsText } from "#lib/ui/record-counts"
	import { RecordPanel } from "#lib/ui/record-panel.svelte"
	import { locationsSummary, ownersSummary } from "#lib/ui/settings"
	import { openRepository } from "#lib/ui/startup"

	/**
	 * The Settings page's island (RD-19): its sections in `.set` panels, Data, Experiments and
	 * Developer in the main column, Display, Locations and owners and About beside them from 900px;
	 * in one column Data, Display, Locations and owners, Experiments, Developer, About (CD-11). The Locations and Owners rows each open their editor in the detail panel
	 * beside the page (`?panel=locations`, `?panel=owners`, RD-17, RD-30), whose writes sum the
	 * rows up again; the Data section's rows open what the store holds (`?panel=data`, RD-31) and
	 * Export, Restore and Delete (`?panel=export`, `restore`, `delete`, DD-253), each a filter
	 * sheet in the panel, which closes when it has done its work and the section says what it did.
	 * Display and About come in as slots, since they need none of the reader's data; the rest reads
	 * or writes the store, so it renders in the browser (PRD DD-172). app.css draws its markup.
	 */
	interface Props {
		/** Opens the store; tests pass one over an in-memory repository. */
		open?: () => Promise<Opened>
		/** Holds the location and payments markers, for Delete all and the restore sheet alike. */
		storage?: Storage
		/** The address bar; tests pass one that records and plays Back and Forward. */
		address?: AddressBar
		/** The Display section's rows. */
		display?: Snippet
		/** The About section's rows. */
		about?: Snippet
		/** *Force refresh*: drops the offline copy and reloads; tests pass one that records. */
		refresh?: () => void
		/** Unused: Astro names each slotted child, but its type check still counts them as children. */
		children?: Snippet
	}

	const {
		open = () => openRepository(),
		storage = globalThis.localStorage,
		address = browserBar(),
		display,
		about,
		refresh = () =>
			void forceRefresh({
				container: navigator.serviceWorker,
				caches: globalThis.caches,
				reload: () => location.reload(),
			}),
	}: Props = $props()

	/** The panels a row opens, by the name the address gives them. */
	const PANELS = ["locations", "owners", "data", "export", "restore", "delete"] as const
	type PanelName = (typeof PANELS)[number]
	const isPanel = (id: string): id is PanelName => (PANELS as readonly string[]).includes(id)

	/** The open panel in the address and history (RD-23): Back closes it, as on every other page. */
	const panel = untrack(() => new RecordPanel({ address, path: "/settings", kinds: ["panel"] }))
	const current = $derived.by((): PanelName | null => {
		const id = panel.record?.id
		return id !== undefined && isPanel(id) ? id : null
	})

	// An address naming no panel of ours (a typo, an old link) opens nothing, and its key goes.
	$effect(() => {
		if (panel.open && current === null) panel.drop()
	})

	/** A row's plain click opens its panel in place; its link still opens a new tab. */
	const onRow = (name: PanelName) => (event: MouseEvent) => {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
		event.preventDefault()
		panel.toggle({ kind: "panel", id: name })
	}

	/** One opening of the store, shared with the panel's editor. */
	let opening: Promise<Opened> | null = null
	const openOnce = () => {
		opening ??= open()
		return opening
	}

	/** Bumped when a restore or a reset rewrites the records, so an open editor reads them again. */
	let rewritten = $state(0)

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	/** *Force refresh* was pressed: the row says so and holds until the page reloads. */
	let refreshing = $state(false)
	const onRefresh = () => {
		if (refreshing) return
		refreshing = true
		refresh()
	}

	let repo = $state<Repository | null>(null)
	let locations = $state<LocationRecord[]>([])
	let owners = $state<OwnerRecord[]>([])
	/** What the store holds, counted afresh after every load, reset and purge. */
	let data = $state<DataSummary | null>(null)
	/** Why the store would not open, re-read in the reader's language. */
	let startupFailure = $state<(() => string) | null>(null)
	/** Bumped after every load, so the banner re-reads the page state's error. */
	let painted = $state(0)

	/**
	 * What the last Export, Restore or Delete did, for the Data section's line; counts and names
	 * rather than sentences, so the line follows a language switch.
	 */
	type Done =
		| { kind: "exported"; file: string }
		| { kind: "copied" }
		| { kind: "restored"; detail: RestoredDetail }
		| { kind: "deleted"; detail: PurgedDetail }
		| { kind: "reset" }
	let done = $state<Done | null>(null)

	const countData = async (store: Repository) => {
		data = summariseData(await exportBackup(store, new Date()), storedBytes(storage))
	}

	const page = createPageState({
		fetch: async () => {
			if (!repo) return
			const [stored, ownerRecords] = await Promise.all([repo.listLocations(), repo.listOwners()])
			locations = stored
			owners = ownerRecords
			await countData(repo)
		},
		fallbackKey: "settings.error.read",
		paint: () => {
			painted++
		},
	})

	const bannerMessage = $derived.by(() => {
		void lang
		void painted
		return startupFailure ? startupFailure() : page.error
	})

	/** Runs `action` against the store through the page state's guard. */
	const _guard = (action: (repo: Repository) => Promise<void>, messageKey: MessageKey) => {
		const store = repo
		return store ? page.guard(() => action(store), messageKey) : Promise.resolve()
	}

	/** Turns Developer mode on or off (DD-224) for this visit only: nothing is stored (DD-229). */
	const onDeveloper = () => setDeveloperMode(!developerMode.on)

	/** A data panel did its work: say what in the Data section, close the panel, read the store again. */
	const finished = (next: Done) => {
		done = next
		panel.close()
		if (next.kind === "restored" || next.kind === "deleted" || next.kind === "reset") {
			rewritten++
			void page.load()
		}
	}

	const onDeleted = (detail: PurgedDetail | { everything: true }) => {
		if ("everything" in detail) {
			setDeveloperMode(false)
			finished({ kind: "reset" })
		} else finished({ kind: "deleted", detail })
	}

	const doneMessage = $derived.by(() => {
		void lang
		if (!done) return ""
		switch (done.kind) {
			case "exported":
				return t("export.downloaded", { file: done.file })
			case "copied":
				return t("export.copied")
			case "restored":
				return done.detail.file === undefined
					? t("backup.importedText", { counts: countsText(done.detail) })
					: t("backup.imported", { counts: countsText(done.detail), file: done.detail.file })
			case "deleted":
				return purgedMessage(done.detail)
			default:
				return t("reset.done")
		}
	})

	const summary = $derived.by(() => {
		void lang
		return locationsSummary(locations)
	})

	const ownersLine = $derived(ownersSummary(owners))

	const dataRows = $derived.by(() => {
		void lang
		return data ? summaryRows(data) : []
	})

	const dataLine = $derived.by(() => {
		void lang
		return data ? summaryLine(data) : ""
	})

	/** How full storage is, for the bar under the _Data summary_ row's line. */
	const dataUse = $derived(data ? storageUse(data.bytes) : null)

	const dataMeterLabel = $derived.by(() => {
		void lang
		return dataUse ? meterLabel(dataUse) : ""
	})

	const PANEL_TITLES: Record<PanelName, MessageKey> = {
		locations: "settings.locations.title",
		owners: "settings.owners.title",
		data: "settings.data.summaryTitle",
		export: "settings.export.title",
		restore: "backup.restore.title",
		delete: "settings.delete.title",
	}

	const onRetry = () => {
		if (startupFailure) location.reload()
		else void page.load()
	}

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		// The switch as stored now: another tab may have changed it since this module loaded.
		applyExperiments()
		const stopPanel = panel.start()
		void (async () => {
			const opened = await openOnce()
			if (!opened.ok) {
				startupFailure = opened.message
				return
			}
			repo = opened.repo
			await page.load()
		})()
		return () => {
			unsubscribe()
			stopPanel()
		}
	})
</script>

<ErrorBanner message={bannerMessage} retryLabel={tr("common.reload")} onretry={onRetry} />
<div class="panel-layout settings-layout" data-panel={current ? "" : undefined}>
	<div class="settings-grid">
		<div class="settings-grid__main">
			<section class="set-section" data-section="data">
				<h2>{tr("settings.data.title")}</h2>
				<div class="set">
					<a
						class="set-row"
						data-row="data"
						href="/settings?panel=data"
						aria-current={current === "data" ? "true" : undefined}
						onclick={onRow("data")}>
						<span class="set-row__text set-row__text--grow"
							>{tr("settings.data.open")}<small class="set-row__sub">{dataLine}</small>{#if dataUse}
								<StorageMeter share={dataUse.share} level={dataUse.level} label={dataMeterLabel} />
							{/if}</span
						>
						<span class="set-row__chev" aria-hidden="true">›</span>
					</a>

					<a
						class="set-row"
						data-row="export"
						href="/settings?panel=export"
						aria-current={current === "export" ? "true" : undefined}
						onclick={onRow("export")}>
						<span class="set-row__text"
							>{tr("settings.data.export")}<small class="set-row__sub">{tr("settings.data.exportHint")}</small></span
						>
						<span class="set-row__action">{tr("settings.data.exportAction")}</span>
					</a>
					<a
						class="set-row"
						data-row="restore"
						href="/settings?panel=restore"
						aria-current={current === "restore" ? "true" : undefined}
						onclick={onRow("restore")}>
						<span class="set-row__text"
							>{tr("settings.data.restore")}<small class="set-row__sub">{tr("settings.data.restoreHint")}</small></span
						>
						<span class="set-row__action" data-variant="quiet">{tr("settings.data.restoreAction")}</span>
					</a>
					<a
						class="set-row"
						data-row="delete"
						href="/settings?panel=delete"
						aria-current={current === "delete" ? "true" : undefined}
						onclick={onRow("delete")}>
						<span class="set-row__text"
							>{tr("settings.data.delete")}<small class="set-row__sub">{tr("settings.data.deleteHint")}</small></span
						>
						<span class="set-row__action" data-variant="danger">{tr("settings.data.deleteAction")}</span>
					</a>
				</div>
				<p class="set-note">{tr("settings.data.note")}</p>
				<p class="import-status" role="status">{doneMessage}</p>
			</section>
			<section class="set-section" data-section="experiments">
				<h2>{tr("settings.experiments.title")}</h2>
				<div class="set">
					{#each EXPERIMENTS as name (name)}
						{@const on = experiments.on(name)}
						<button
							class="set-row"
							type="button"
							role="switch"
							data-row="experiment-{name}"
							aria-checked={on ? "true" : "false"}
							onclick={() => setExperiment(name, !on)}>
							<span class="set-row__text"
								>{tr(`settings.experiments.${name}`)}<small class="set-row__sub"
									>{tr(`settings.experiments.${name}.hint`)}</small
								></span
							>
							<span class="set-row__action" data-variant={on ? undefined : "quiet"}
								>{tr(on ? "settings.developer.on" : "settings.developer.off")}</span
							>
						</button>
					{/each}
				</div>
			</section>
			<section class="set-section" data-section="developer">
				<h2>{tr("settings.developer.title")}</h2>
				<div class="set">
					<button
						class="set-row"
						type="button"
						role="switch"
						data-row="developer-mode"
						aria-checked={developerMode.on ? "true" : "false"}
						disabled={!repo}
						onclick={onDeveloper}>
						<span class="set-row__text"
							>{tr("settings.developer.mode")}<small class="set-row__sub">{tr("settings.developer.hint")}</small></span
						>
						<span class="set-row__action" data-variant={developerMode.on ? "danger" : "quiet"}
							>{tr(developerMode.on ? "settings.developer.on" : "settings.developer.off")}</span
						>
					</button>
				</div>
			</section>
		</div>
		<div class="settings-grid__side">
			<section class="set-section" data-section="display">
				<h2>{tr("settings.display.title")}</h2>
				<div class="set">{@render display?.()}</div>
			</section>
			<section class="set-section" data-section="locations">
				<h2>{tr("settings.places.title")}</h2>
				<div class="set">
					<a
						class="set-row"
						data-row="locations"
						href="/settings?panel=locations"
						aria-current={current === "locations" ? "true" : undefined}
						onclick={onRow("locations")}>
						<span class="set-row__text"
							>{tr("settings.locations.manage")}<small class="set-row__sub">{summary}</small></span
						>
						<span class="set-row__chev" aria-hidden="true">›</span>
					</a>
					<a
						class="set-row"
						data-row="owners"
						href="/settings?panel=owners"
						aria-current={current === "owners" ? "true" : undefined}
						onclick={onRow("owners")}>
						<span class="set-row__text"
							>{tr("settings.owners.manage")}<small class="set-row__sub">{ownersLine}</small></span
						>
						<span class="set-row__chev" aria-hidden="true">›</span>
					</a>
				</div>
			</section>
			<section class="set-section" data-section="about">
				<h2>{tr("about.title")}</h2>
				<div class="set">
					{@render about?.()}
					<button
						class="set-row"
						type="button"
						data-row="refresh"
						disabled={refreshing}
						aria-busy={refreshing ? "true" : undefined}
						onclick={onRefresh}>
						<span class="set-row__text"
							>{tr("about.refresh")}<small class="set-row__sub">{tr("about.refreshHint")}</small></span
						>
						<span class="set-row__action" data-variant="quiet"
							>{tr(refreshing ? "about.refreshing" : "about.refreshAction")}</span
						>
					</button>
				</div>
			</section>
		</div>
	</div>
	{#if current}
		<SidePanel
			title={tr(PANEL_TITLES[current])}
			detail={current === "data" ? tr("settings.data.storageSub") : undefined}
			onclose={() => panel.close()}>
			{#key `${current}:${rewritten}`}
				{#if current === "data"}
					<dl class="set">
						{#each dataRows as fact (fact.row)}
							<div class="set-row set-row--fact" data-row={fact.row}>
								<dt class="set-row__text" class:set-row__text--grow={fact.meter}>
									<span class="set-row__label">{fact.label}</span>
									{#if fact.sub}
										<small class="set-row__sub">{fact.sub}</small>
									{/if}
									{#if fact.meter}
										<StorageMeter share={fact.meter.share} level={fact.meter.level} label={meterLabel(fact.meter)} />
									{/if}
								</dt>
								<dd class="set-row__value">{fact.value}</dd>
							</div>
						{/each}
					</dl>
				{:else if current === "export" && repo}
					<ExportPanel
						{repo}
						today={today()}
						ondone={(detail) =>
							finished("file" in detail ? { kind: "exported", file: detail.file } : { kind: "copied" })} />
				{:else if current === "restore" && repo}
					<RestorePanel
						{repo}
						{storage}
						today={today()}
						onrestored={(detail) => finished({ kind: "restored", detail })} />
				{:else if current === "delete" && repo}
					<DeletePanel {repo} {storage} today={today()} ondeleted={onDeleted} />
				{:else if current === "locations"}
					<LocationsEditor open={openOnce} onchange={() => void page.load()} />
				{:else if current === "owners"}
					<OwnersEditor open={openOnce} onchange={() => void page.load()} />
				{/if}
			{/key}
		</SidePanel>
	{/if}
</div>
