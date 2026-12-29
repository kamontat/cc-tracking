<script lang="ts">
	import type { MessageKey, Params } from "#lib/i18n/index"
	import type { GroupOption } from "#lib/ui/group-choices"

	import { onMount } from "svelte"

	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { groupChoices } from "#lib/ui/group-choices"

	/**
	 * The Cards filter sheet's *Limit group* section (DD-257): a pill chip per group, each a toggle
	 * handed to `ontoggle`. Past ten groups it folds (`groupChoices`): only the first ten show, plus
	 * any group picked when the sheet opened or tapped since, with *Show all N groups* / *Show
	 * fewer*. Past fifteen a *Find a limit group* box narrows the chips by name or holder.
	 */
	interface Props {
		legend: string
		options: readonly GroupOption[]
		selected: readonly string[]
		ontoggle: (id: string) => void
	}

	const { legend, options, selected, ontoggle }: Props = $props()

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	let query = $state("")
	let expanded = $state(false)
	// The groups picked when the sheet opened, and every group tapped since, stay past the fold.
	// svelte-ignore state_referenced_locally
	let pinned = $state.raw<string[]>([...selected])

	const choices = $derived(groupChoices(options, pinned, query, expanded))
	const finding = $derived(choices.findable && query.trim() !== "")

	const toggle = (id: string) => {
		if (!pinned.includes(id)) pinned = [...pinned, id]
		ontoggle(id)
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<fieldset class="filter-group">
	<legend>{legend}</legend>
	{#if choices.findable}
		<label class="tx-search filter-find"
			><SvgIcon name="search" />
			<input
				type="search"
				name="groupq"
				value={query}
				aria-label={tr("filter.groups.find")}
				placeholder={tr("filter.groups.find")}
				oninput={(event) => {
					query = event.currentTarget.value
				}}></label
		>
	{/if}
	<div class="filter-chips">
		{#each choices.shown as option (option.value)}
			<button
				type="button"
				data-variant="quiet"
				data-group={option.value}
				aria-pressed={selected.includes(option.value) ? "true" : "false"}
				onclick={() => toggle(option.value)}>
				{option.label}
			</button>
		{/each}
		{#if choices.foldable && !finding && choices.hidden > 0}
			<button
				type="button"
				class="filter-more"
				data-variant="quiet"
				data-action="more-groups"
				onclick={() => {
					expanded = true
				}}>
				{tr("filter.groups.more", { count: options.length })}
			</button>
		{:else if choices.foldable && !finding && expanded}
			<button
				type="button"
				class="filter-more"
				data-variant="quiet"
				data-action="more-groups"
				onclick={() => {
					expanded = false
				}}>
				{tr("filter.groups.less")}
			</button>
		{/if}
	</div>
	{#if choices.shown.length === 0}
		<p class="filter-none">{tr("filter.groups.none")}</p>
	{/if}
</fieldset>
