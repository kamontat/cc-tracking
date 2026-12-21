<script lang="ts">
	import type { Card, LimitGroup, OwnerRecord } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { Repository } from "#lib/storage/repository"
	import type { Opened } from "#lib/ui/startup"

	import { onMount, tick } from "svelte"

	import FieldProblem from "#components/atoms/FieldProblem.svelte"
	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { canDeleteOwner, ownerId, ownerOf, renameOwner, sortOwners } from "#lib/domain/owner"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { FormCheck, type Problem } from "#lib/ui/form-check.svelte"
	import { ownerNameProblem, ownerProblem } from "#lib/ui/owner-names"
	import { createPageState } from "#lib/ui/page-state"
	import { openRepository } from "#lib/ui/startup"

	/**
	 * The Owners panel's body (`/settings?panel=owners`, RD-30): one block per owner record, A to Z by
	 * name, with how many limit groups and supplementary cards (archived too) it holds, *Rename*,
	 * and *Delete* while nothing names it and it is not the last record. Then *Add an owner*,
	 * whose id comes from `ownerId`. Each name field is checked through `FormCheck` (UI-23): an empty
	 * name or one another owner has is named under the field as it is typed, its button held until it
	 * is fixed; *Add* pressed on the untouched, empty field names it too. The markup is the Locations panel's (`.record-row`), so
	 * app.css draws both alike.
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
	let owners = $state<OwnerRecord[]>([])
	let groups = $state<LimitGroup[]>([])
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
		renaming ? records?.querySelector<HTMLElement>(`.record-row[data-owner="${CSS.escape(renaming.id)}"]`) : null,
	)
	/** Why the store would not open, re-read in the reader's language. */
	let startupFailure = $state<(() => string) | null>(null)
	/** Bumped after every load, so the banner re-reads the page state's error. */
	let painted = $state(0)

	const page = createPageState({
		fetch: async () => {
			if (!repo) return
			;[owners, groups, cards] = await Promise.all([repo.listOwners(), repo.listLimitGroups(), repo.listCards()])
		},
		fallbackKey: "owners.error.read",
		paint: () => {
			painted++
		},
	})

	const bannerMessage = $derived.by(() => {
		void lang
		void painted
		return startupFailure ? startupFailure() : page.error
	})

	const sorted = $derived(sortOwners(owners))

	/** Runs a write through the page state's guard; true when it went through. */
	const write = async (
		action: (repo: Repository) => Promise<void>,
		messageKey: "owners.error.save" | "owners.error.delete",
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

	/** What the owner holds: its limit groups, then its supplementary cards when it has any. */
	const holds = (id: string): string => {
		void lang
		const groupCount = groups.filter((group) => ownerOf(group) === id).length
		const subCount = cards.filter((card) => card.supplementary && card.owner === id).length
		const parts = [t(groupCount === 1 ? "owners.groups.one" : "owners.groups.many", { count: groupCount })]
		if (subCount > 0) parts.push(t(subCount === 1 ? "owners.subs.one" : "owners.subs.many", { count: subCount }))
		return parts.join(" · ")
	}

	/** What is wrong with a typed name, `self` being the owner renamed; null when it is fine. */
	const nameCheck = (typed: string, self?: string): Problem | null => {
		const problem = ownerNameProblem(typed, owners, self)
		return problem ? ownerProblem(problem) : null
	}

	const onRename = (record: OwnerRecord) => {
		renaming = { id: record.id, text: record.name }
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
		const current = owners.find((record) => record.id === id)
		const next = renameOwner(owners, id, text.trim()).find((record) => record.id === id)
		const unchanged = !current || !next || next.name === current.name
		// The field stays open with what was typed until the write goes through.
		if (unchanged || (await write((store) => store.saveOwner(next), "owners.error.save"))) renaming = null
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
			.querySelector<HTMLElement>(`.record-row[data-owner="${CSS.escape(id)}"] [data-action="${action}"]`)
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
		if (await write((store) => store.deleteOwner(id), "owners.error.delete")) deleting = null
	}

	const onAdd = async (event: Event) => {
		event.preventDefault()
		const problem = nameCheck(addText)
		if (!addCheck.submit(problem ? { name: problem } : {})) return
		const name = addText.trim()
		const record: OwnerRecord = { id: ownerId(name, owners), name }
		// The typed name stays in the field until the write goes through.
		if (await write((store) => store.saveOwner(record), "owners.error.save")) {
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
					<div class="record-row" data-owner={record.id}>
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
									aria-label={tr("owners.renameLabel", { name: record.name })}
									onkeydown={onNameKey}
									{...renameCheck.attrs("name")}>
								<button
									type="button"
									data-action="save-name"
									disabled={renameCheck.mode === "blocked"}
									onclick={onSaveName}>
									{tr("owners.save")}
								</button>
								<button type="button" data-variant="quiet" data-action="cancel-name" onclick={onCancelName}>
									{tr("common.cancel")}
								</button>
							</div>
							{@render problem(renameCheck)}
						{:else}
							<div class="record-row__line">
								<span class="record-row__text">
									<strong>{record.name}</strong>
									<small>{holds(record.id)}</small>
								</span>
								{#if deleting === record.id}
									<button
										type="button"
										data-variant="danger"
										data-action="confirm-delete"
										aria-label={tr("owners.deleteAsk", { name: record.name })}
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
										{tr("owners.rename")}
									</button>
									{#if owners.length > 1 && canDeleteOwner(record.id, groups, cards)}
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
					</div>
				{/each}
			</div>
		{/if}
		<p class="set-note">{tr("owners.deleteNote")}</p>
		<form class="record-add" data-action="add-owner" bind:this={addForm} onsubmit={onAdd} novalidate>
			<label>
				{tr("owners.add")}
				<span class="record-add__control">
					<input
						name="name"
						bind:value={addText}
						placeholder={tr("owners.addPlaceholder")}
						oninput={() => addCheck.set("name", nameCheck(addText))}
						{...addCheck.attrs("name")}>
					<button type="submit" disabled={addCheck.mode === "blocked"}>{tr("owners.addAction")}</button>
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
</style>
