<script lang="ts">
	import type { Card, LocationRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, tick } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { canDeleteLocation, isBuiltInLocation, locationId, renameLocation } from "#lib/domain/locations"
	import { locationName, sortLocations } from "#lib/i18n/format"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { FormCheck, type Problem } from "#lib/ui/form-check.svelte"
	import { locationProblem, nameProblem } from "#lib/ui/location-names"
	import { createPageState } from "#lib/ui/page-state"
	import { openRepository } from "#lib/ui/startup"

	/**
	 * The Locations panel's body (`/settings?panel=locations`, RD-17): one block per location record,
	 * A to Z by shown name, with its card count (archived cards too), *Rename*, *Delete* while no
	 * card is kept there and it is not the reader's last place, and *Takes purchases*. The built-in
	 * Unknown place is pinned last on a sunken ground, with a lock, a *Built in* tag, no buttons and
	 * no tick, only the line saying its cards take no purchases. Then a warning
	 * when nowhere takes purchases, and *Add a location*, whose id comes from `locationId` and
	 * which takes purchases off. Each name field is checked through `FormCheck` (UI-23): an empty name
	 * or one another location goes by is named under the field as it is typed, its button held until
	 * it is fixed; *Add* pressed on the untouched, empty field names it too. Everything here is the reader's data, so it renders in the
	 * browser (PRD DD-172); app.css draws it.
	 */
	interface Props {
		/** Opens the store; tests pass one over an in-memory repository. */
		open?: () => Promise<Opened>
		/** A write went through, so Settings can sum the records up again. */
		onchange?: () => void
	}

	const { open = () => openRepository(), onchange }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let repo: Repository | null = null
	let locations = $state<LocationRecord[]>([])
	let cards = $state<Card[]>([])
	/** The record whose name is being edited, and what is typed. */
	let renaming = $state<{ id: string; text: string } | null>(null)
	/** The record whose *Delete* asks for a second click. */
	let deleting = $state<string | null>(null)
	let addText = $state("")

	const uid = $props.id()
	let records: HTMLElement | undefined = $state()
	let addForm: HTMLFormElement | undefined = $state()
	/** The add field's check, and the open rename's: one per field, so each holds only its own button. */
	const addCheck = new FormCheck<"name">(`${uid}-add`, () => addForm)
	const renameCheck = new FormCheck<"name">(`${uid}-rename`, () =>
		renaming ? records?.querySelector<HTMLElement>(`.record-row[data-location="${CSS.escape(renaming.id)}"]`) : null,
	)
	/** Why the store would not open, re-read in the reader's language. */
	let startupFailure = $state<(() => string) | null>(null)
	/** Bumped after every load, so the banner re-reads the page state's error. */
	let painted = $state(0)

	const page = createPageState({
		fetch: async () => {
			if (!repo) return
			;[locations, cards] = await Promise.all([repo.listLocations(), repo.listCards()])
		},
		fallbackKey: "locations.error.read",
		paint: () => {
			painted++
		},
	})

	const bannerMessage = $derived.by(() => {
		void lang
		void painted
		return startupFailure ? startupFailure() : page.error
	})

	const sorted = $derived.by(() => {
		void lang
		return sortLocations(locations)
	})

	/** The reader's own places: every record but the built-in Unknown. */
	const ownPlaces = $derived(locations.filter((record) => !isBuiltInLocation(record.id)))
	const noneTake = $derived(ownPlaces.length > 0 && !ownPlaces.some((record) => record.takesPurchases))

	/** Runs a write through the page state's guard; true when it went through. */
	const write = async (
		action: (repo: Repository) => Promise<void>,
		messageKey: "locations.error.save" | "locations.error.delete",
	): Promise<boolean> => {
		const store = repo
		if (!store) return false
		let done = false
		await page.guard(async () => {
			await action(store)
			done = true
		}, messageKey)
		if (done) onchange?.()
		return done
	}

	const countAt = (id: string) => cards.filter((card) => card.location === id).length

	/** What is wrong with a typed name, `self` being the location renamed; null when it is fine. */
	const nameCheck = (typed: string, self?: string): Problem | null => {
		const problem = nameProblem(typed, locations, self)
		return problem ? locationProblem(problem) : null
	}

	const nameOf = (record: LocationRecord) => {
		void lang
		return locationName(record)
	}

	const onRename = (record: LocationRecord) => {
		renaming = { id: record.id, text: locationName(record) }
		renameCheck.reset()
		deleting = null
	}

	const onCancelName = () => {
		renaming = null
		renameCheck.reset()
	}

	const onSaveName = async () => {
		if (!renaming) return
		const { id, text } = renaming
		const problem = nameCheck(text, id)
		if (!renameCheck.submit(problem ? { name: problem } : {})) return
		const current = locations.find((record) => record.id === id)
		const next = renameLocation(locations, id, text.trim()).find((record) => record.id === id)
		// Unchanged: a default saved under its Thai name would stop following the language.
		const unchanged = !current || !next || text.trim() === locationName(current)
		// The field stays open with what was typed until the write goes through.
		if (unchanged || (await write((store) => store.saveLocation(next), "locations.error.save"))) renaming = null
	}

	const onNameKey = (event: KeyboardEvent) => {
		if (event.key === "Enter") {
			event.preventDefault()
			void onSaveName()
		} else if (event.key === "Escape") onCancelName()
	}

	/** Focuses the button `action` on record `id`'s row once the swap has drawn (UI-09). */
	const focusOn = async (id: string, action: string) => {
		await tick()
		document
			.querySelector<HTMLElement>(`.record-row[data-location="${CSS.escape(id)}"] [data-action="${action}"]`)
			?.focus()
	}

	/** *Delete* swaps in place for the asking *Delete* and *Cancel*, focus following. */
	const onDelete = (id: string) => {
		deleting = id
		renaming = null
		renameCheck.reset()
		void focusOn(id, "confirm-delete")
	}

	const onCancelDelete = (id: string) => {
		deleting = null
		void focusOn(id, "delete")
	}

	/** The question stays open until the delete goes through. */
	const onConfirmDelete = async (id: string) => {
		if (await write((store) => store.deleteLocation(id), "locations.error.delete")) deleting = null
	}

	const onTakes = (record: LocationRecord, event: Event) => {
		const takesPurchases = (event.currentTarget as HTMLInputElement).checked
		return write((store) => store.saveLocation({ ...record, takesPurchases }), "locations.error.save")
	}

	const onAdd = async (event: Event) => {
		event.preventDefault()
		const problem = nameCheck(addText)
		if (!addCheck.submit(problem ? { name: problem } : {})) return
		const name = addText.trim()
		const record: LocationRecord = { id: locationId(name, locations), name, takesPurchases: false }
		// The typed name stays in the field until the write goes through.
		if (await write((store) => store.saveLocation(record), "locations.error.save")) {
			addText = ""
			addCheck.reset()
		}
	}

	const onRetry = () => {
		if (startupFailure) location.reload()
		else void page.load()
	}

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		void (async () => {
			const opened = await open()
			if (!opened.ok) {
				startupFailure = opened.message
				return
			}
			repo = opened.repo
			await page.load()
		})()
		return unsubscribe
	})
</script>

<!-- The message under a name field with a problem; it sits outside the field's label. -->
{#snippet problem(check: FormCheck<"name">)}
	{@const found = check.problems.name}
	{#if found}
		<FieldProblem id={check.id("name")} level={found.level} text={tr(found.key, found.params)} inLabel={false} />
	{/if}
{/snippet}

<ErrorBanner message={bannerMessage} retryLabel={tr("common.reload")} onretry={onRetry} />
{#if !startupFailure}
	<div class="records" bind:this={records}>
		{#if sorted.length > 0}
			<div class="set">
				{#each sorted as record (record.id)}
					{@const name = nameOf(record)}
					{@const count = countAt(record.id)}
					{@const cardCount = count === 1 ? tr("cards.page.count.one") : tr("cards.page.count.many", { count })}
					{#if isBuiltInLocation(record.id)}
						<div class="record-row record-row--builtin" data-location={record.id} data-builtin>
							<div class="record-row__line">
								<span class="record-row__text">
									<strong
										><span class="record-row__lock"><SvgIcon name="lock" /></span>{name}</strong
									>
									<small>{cardCount}</small>
								</span>
								<span class="record-row__tag">{tr("locations.builtIn")}</span>
							</div>
							<p class="record-row__fixed">{tr("locations.unknownNote")}</p>
						</div>
					{:else}
						<div class="record-row" data-location={record.id}>
							{#if renaming?.id === record.id}
								<div class="record-row__line">
									<input
										class="record-row__field"
										value={renaming.text}
										oninput={(event) => {
											if (!renaming) return
											renaming.text = event.currentTarget.value
											renameCheck.set("name", nameCheck(renaming.text, renaming.id))
										}}
										aria-label={tr("locations.renameLabel", { name })}
										onkeydown={onNameKey}
										{...renameCheck.attrs("name")}>
									<button
										type="button"
										data-action="save-name"
										disabled={renameCheck.mode === "blocked"}
										onclick={onSaveName}>
										{tr("locations.save")}
									</button>
									<button type="button" data-variant="quiet" data-action="cancel-name" onclick={onCancelName}>
										{tr("common.cancel")}
									</button>
								</div>
								{@render problem(renameCheck)}
							{:else}
								<div class="record-row__line">
									<span class="record-row__text">
										<strong>{name}</strong>
										<small>{cardCount}</small>
									</span>
									{#if deleting === record.id}
										<button
											type="button"
											data-variant="danger"
											data-action="confirm-delete"
											aria-label={tr("locations.deleteAsk", { name })}
											onclick={() => onConfirmDelete(record.id)}>
											{tr("common.delete")}
										</button>
										<button
											type="button"
											data-variant="quiet"
											data-action="cancel-delete"
											onclick={() => onCancelDelete(record.id)}>
											{tr("common.cancel")}
										</button>
									{:else}
										<button type="button" data-variant="quiet" data-action="rename" onclick={() => onRename(record)}>
											{tr("locations.rename")}
										</button>
										{#if ownPlaces.length > 1 && canDeleteLocation(record.id, cards)}
											<button
												type="button"
												data-variant="danger"
												data-action="delete"
												onclick={() => onDelete(record.id)}>
												{tr("common.delete")}
											</button>
										{/if}
									{/if}
								</div>
							{/if}
							<label class="record-row__takes">
								<input
									type="checkbox"
									data-action="takes-purchases"
									checked={record.takesPurchases}
									onchange={(event) => onTakes(record, event)}>
								<span>{tr("locations.takes")}</span>
							</label>
						</div>
					{/if}
				{/each}
			</div>
		{/if}
		{#if noneTake}
			<p class="record-warning" role="status">{tr("locations.noneTake")}</p>
		{/if}
		<p class="set-note">{tr("locations.deleteNote")}</p>
		<form class="record-add" data-action="add-location" bind:this={addForm} onsubmit={onAdd} novalidate>
			<label>
				{tr("locations.add")}
				<span class="record-add__control">
					<input
						name="name"
						bind:value={addText}
						placeholder={tr("locations.addPlaceholder")}
						oninput={() => addCheck.set("name", nameCheck(addText))}
						{...addCheck.attrs("name")}>
					<button type="submit" disabled={addCheck.mode === "blocked"}>{tr("locations.addAction")}</button>
				</span>
			</label>
			{@render problem(addCheck)}
		</form>
	</div>
{/if}

<style>
	/* A name with an error: its border in the danger colour. */
	input[data-problem="error"] {
		border-color: var(--cc-danger);
	}

	/* The built-in Unknown place: the panel's last row, on a sunken ground to its edges. */
	.record-row--builtin {
		margin-inline: calc(-1 * var(--cc-space-4));
		padding-inline: var(--cc-space-4);
		background: var(--cc-surface-sunken);
		border-end-start-radius: var(--cc-radius-md);
		border-end-end-radius: var(--cc-radius-md);
	}

	.record-row__text strong {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-1);
	}

	.record-row__lock {
		display: inline-flex;
		color: var(--cc-text-muted);
	}

	.record-row__lock :global(.icon) {
		inline-size: var(--cc-icon-size-sm);
		block-size: var(--cc-icon-size-sm);
	}

	.record-row__tag {
		padding: 0 var(--cc-space-2);
		font-size: var(--cc-text-2xs);
		font-weight: 600;
		letter-spacing: var(--cc-tracking-caps);
		text-transform: uppercase;
		color: var(--cc-text-muted);
		background: var(--cc-surface);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-pill);
	}

	.record-row__fixed {
		margin: 0;
		font-size: var(--cc-text-sm);
		color: var(--cc-text-muted);
	}
</style>
