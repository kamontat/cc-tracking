<script lang="ts">
	import type { Snippet } from "svelte"
	import type { LocationRecord, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { BackupCounts } from "#lib/storage/transfer-backup"
	import type { AddressBar } from "#lib/ui/address-bar"
	import type { PurgedDetail } from "#lib/ui/purge"
	import type { RestoredDetail } from "#lib/ui/restore"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, untrack } from "svelte"

	import StorageMeter from "#components/atoms/StorageMeter.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import SidePanel from "#components/molecules/SidePanel.svelte"
	import LocationsEditor from "#components/organisms/LocationsEditor.svelte"
	import OwnersEditor from "#components/organisms/OwnersEditor.svelte"
	import PurgeSheet from "#components/organisms/PurgeSheet.svelte"
	import RestoreSheet from "#components/organisms/RestoreSheet.svelte"
	import { today } from "#lib/domain/date"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { forceRefresh } from "#lib/offline/register"
	import { ensureUnknownLocation } from "#lib/storage/ensure-unknown-location"
	import { SEED_KEY, seedLocations } from "#lib/storage/seed-locations"
	import { OWNERS_SEED_KEY, seedOwners } from "#lib/storage/seed-owners"
	import { countRecords, exportBackup } from "#lib/storage/transfer-backup"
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
	import { backupFilename, locationsSummary, ownersSummary, prepareBackupFile } from "#lib/ui/settings"
	import { openRepository } from "#lib/ui/startup"

	/**
	 * The Settings page's island (RD-19): its sections in `.set` panels, Your data, Display,
	 * Locations and owners, Experiments and Developer in the main column, Backup, Reset and About
	 * beside them from 900px (CD-11). The
	 * Locations and Owners rows each open their editor in the detail panel beside the page
	 * (`?panel=locations`, `?panel=owners`, RD-17, RD-30), whose writes sum the rows up again; the
	 * Data summary row opens what the store holds (`?panel=data`, RD-31). Display and About come in as slots, since they need none of the reader's data; the rest reads or writes the store,
	 * so it renders in the browser (PRD DD-172). app.css draws its markup.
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
	const PANELS = ["locations", "owners", "data"] as const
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

	/** Which sheet is open; closing one forgets its steps, so the next opens fresh. */
	let openSheet = $state<"restore" | "purge" | null>(null)
	let copied = $state(false)
	// Counts and names rather than sentences, so each message follows a language switch.
	let imported = $state<RestoredDetail | null>(null)
	let resetCounts = $state<BackupCounts | null>(null)
	let resetDone = $state(false)
	let purged = $state<PurgedDetail | null>(null)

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
	const guard = (action: (repo: Repository) => Promise<void>, messageKey: MessageKey) => {
		const store = repo
		return store ? page.guard(() => action(store), messageKey) : Promise.resolve()
	}

	/** Turns Developer mode on or off (DD-224) for this visit only: nothing is stored (DD-229). */
	const onDeveloper = () => setDeveloperMode(!developerMode.on)

	const onExport = () =>
		guard(async (store) => {
			const { filename, text } = await prepareBackupFile(store)
			const url = URL.createObjectURL(new Blob([text], { type: "application/json" }))
			const link = document.createElement("a")
			link.href = url
			link.download = filename
			link.click()
			// Revoking synchronously after click() risks revoking before the browser has started
			// reading the blob (a long-standing source of dropped downloads); a tick later is safe.
			setTimeout(() => URL.revokeObjectURL(url), 0)
		}, "backup.error.export")

	const onCopy = () => {
		copied = false
		return guard(async (store) => {
			// Compact, unlike the file: pasted text is carried around, not read, so skip the indent.
			await navigator.clipboard.writeText(JSON.stringify(await exportBackup(store, new Date())))
			copied = true
		}, "backup.error.copy")
	}

	/** Only offered where the browser exposes it: older Firefox and plain-http pages do not. */
	const canWriteClipboard = typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function"

	const toggleSheet = (sheet: "restore" | "purge") => {
		openSheet = openSheet === sheet ? null : sheet
	}

	/** The restore sheet wrote a copy: show its counts, and read the locations again. */
	const onRestored = (detail: RestoredDetail) => {
		imported = detail
		resetDone = false
		purged = null
		openSheet = null
		rewritten++
		void page.load()
	}

	/** The purge sheet deleted old purchases: say how many in the Reset panel. */
	const onPurged = (detail: PurgedDetail) => {
		purged = detail
		resetDone = false
		openSheet = null
		void page.load()
	}

	const onStartReset = () => {
		resetDone = false
		purged = null
		return guard(async (store) => {
			resetCounts = await countRecords(store)
		}, "reset.error")
	}

	const onConfirmReset = () => {
		imported = null
		purged = null
		return guard(async (store) => {
			resetCounts = null
			await store.clearAll()
			// Seed the starting places again, so Home and the Locations page are not empty. The
			// marker goes first: an in-memory repository's clearAll leaves storage alone.
			storage.removeItem(SEED_KEY)
			await seedLocations(store, storage)
			await ensureUnknownLocation(store)
			// Likewise the starting owners, so a new limit group has someone to belong to.
			storage.removeItem(OWNERS_SEED_KEY)
			await seedOwners(store, storage)
			owners = await store.listOwners()
			setDeveloperMode(false)
			await countData(store)
			rewritten++
			resetDone = true
		}, "reset.error")
	}

	const importedMessage = $derived.by(() => {
		void lang
		if (!imported) return ""
		return imported.file === undefined
			? t("backup.importedText", { counts: countsText(imported) })
			: t("backup.imported", { counts: countsText(imported), file: imported.file })
	})

	const resetMessage = $derived.by(() => {
		void lang
		if (resetDone) return t("reset.done")
		if (!purged) return ""
		return purgedMessage(purged)
	})

	/** What *Delete all data* would delete, kind by kind, following a language switch. */
	const askText = (counts: BackupCounts) => {
		void lang
		return t("reset.ask", { counts: countsText(counts) })
	}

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
		data: "settings.data.title",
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
				</div>
			</section>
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
			<section class="set-section" data-section="backup">
				<h2>{tr("backup.title")}</h2>
				<div class="set">
					<button class="set-row" type="button" data-row="download" onclick={onExport}>
						<span class="set-row__text"
							>{tr("settings.backup.download")}<small class="set-row__sub">{backupFilename(new Date())}</small></span
						>
						<span class="set-row__action">{tr("settings.backup.downloadAction")}</span>
					</button>
					{#if canWriteClipboard}
						<button class="set-row" type="button" data-row="copy" onclick={onCopy}>
							<span class="set-row__text"
								>{tr("settings.backup.copy")}<small class="set-row__sub">{tr("settings.backup.copyHint")}</small></span
							>
							<span class="set-row__action" data-variant="quiet" aria-live="polite"
								>{copied ? tr("settings.backup.copied") : tr("settings.backup.copyAction")}</span
							>
						</button>
					{/if}
					<button
						class="set-row"
						type="button"
						data-row="restore"
						aria-haspopup="dialog"
						aria-expanded={openSheet === "restore"}
						onclick={() => toggleSheet("restore")}>
						<span class="set-row__text"
							>{tr("backup.restore.title")}<small class="set-row__sub">{tr("settings.backup.restoreHint")}</small></span
						>
						<span class="set-row__action" data-variant="quiet">{tr("settings.backup.restoreAction")}</span>
					</button>
				</div>
				<p class="set-note">{tr("backup.warning")}</p>
				<p class="import-status" role="status">{importedMessage}</p>
				{#if openSheet === "restore" && repo}
					<RestoreSheet
						{repo}
						{storage}
						onrestored={onRestored}
						onclose={() => {
							openSheet = null
						}} />
				{/if}
			</section>
			<section class="set-section" data-section="reset">
				<h2>{tr("reset.title")}</h2>
				<div class="set">
					<button
						class="set-row"
						type="button"
						data-row="purge"
						aria-haspopup="dialog"
						aria-expanded={openSheet === "purge"}
						onclick={() => toggleSheet("purge")}>
						<span class="set-row__text"
							>{tr("settings.reset.purge")}<small class="set-row__sub">{tr("settings.reset.purgeHint")}</small></span
						>
						<span class="set-row__action" data-variant="quiet">{tr("settings.reset.purgeAction")}</span>
					</button>
					{#if resetCounts === null}
						<button class="set-row" type="button" data-row="delete-all" onclick={onStartReset}>
							<span class="set-row__text"
								>{tr("settings.reset.all")}<small class="set-row__sub">{tr("settings.reset.allHint")}</small></span
							>
							<span class="set-row__action" data-variant="danger">{tr("settings.reset.allAction")}</span>
						</button>
					{:else}
						{@const counts = resetCounts}
						<div class="set-ask">
							<p class="set-ask__note">{askText(counts)}</p>
							<div class="set-ask__actions">
								<button
									type="button"
									data-action="keep-data"
									onclick={() => {
										resetCounts = null
									}}>
									{tr("reset.keep")}
								</button>
								<button data-variant="danger" type="button" data-action="delete-everything" onclick={onConfirmReset}>
									{tr("reset.deleteEverything")}
								</button>
							</div>
						</div>
					{/if}
				</div>
				<p class="reset-status" role="status">{resetMessage}</p>
				{#if openSheet === "purge" && repo}
					<PurgeSheet
						{repo}
						today={today()}
						onpurged={onPurged}
						onclose={() => {
							openSheet = null
						}} />
				{/if}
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
				{:else if current === "locations"}
					<LocationsEditor open={openOnce} onchange={() => void page.load()} />
				{:else}
					<OwnersEditor open={openOnce} onchange={() => void page.load()} />
				{/if}
			{/key}
		</SidePanel>
	{/if}
</div>
