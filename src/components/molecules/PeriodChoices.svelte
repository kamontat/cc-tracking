<script lang="ts">
	import FieldProblem from "#components/atoms/FieldProblem.svelte"

	/**
	 * A data panel's period (DD-253): its presets as pill chips in a filter section, and `custom`
	 * opening dates under them, as the ledger's *Date* does: *From* and *To*, or with `before` the
	 * one day records are older than. By default the picked chip taps off, so none picked means any
	 * date; with `required` one is always picked. A date with a problem says so under itself, in
	 * the danger colour (UI-23). Each change goes to `onchange` as a patch.
	 */
	type Patch = { value?: string; from?: string; to?: string }

	interface Props {
		legend: string
		/** The data attribute each chip carries its value in. */
		name: string
		options: readonly { value: string; label: string }[]
		/** The picked preset, `custom`, or empty for any date. */
		value: string
		from?: string
		to?: string
		/** Custom asks one date, the day records must be older than, under `labels.before`. */
		before?: boolean
		/** A chip always stays picked: tapping the picked one keeps it. */
		required?: boolean
		labels: { from: string; to: string; before: string }
		/** What is wrong with a date, in the reader's language, shown under it. */
		problems?: { from?: string; to?: string }
		onchange: (patch: Patch) => void
	}

	const {
		legend,
		name,
		options,
		value,
		from = "",
		to = "",
		before = false,
		required = false,
		labels,
		problems = {},
		onchange,
	}: Props = $props()

	const uid = $props.id()
	const pick = (option: string) => onchange({ value: value === option && !required ? "" : option })
</script>

{#snippet date(field: "from" | "to", label: string, current: string, input: string)}
	<label
		>{label}
		<input
			type="date"
			name={input}
			value={current}
			data-problem={problems[field] ? "error" : undefined}
			aria-invalid={problems[field] ? "true" : undefined}
			aria-describedby={problems[field] ? `${uid}-${field}` : undefined}
			oninput={(event) => onchange({ [field]: event.currentTarget.value })}>
		{#if problems[field]}
			<FieldProblem id={`${uid}-${field}`} level="error" text={problems[field] ?? ""} />
		{/if}
	</label>
{/snippet}

<fieldset class="filter-group">
	<legend>{legend}</legend>
	<div class="filter-chips">
		{#each options as option (option.value)}
			<button
				type="button"
				data-variant="quiet"
				{...{ [`data-${name}`]: option.value }}
				aria-pressed={value === option.value ? "true" : "false"}
				onclick={() => pick(option.value)}>
				{option.label}
			</button>
		{/each}
	</div>
	{#if value === "custom"}
		<div class="filter-dates">
			{#if before}
				{@render date("to", labels.before, to, "before")}
			{:else}
				{@render date("from", labels.from, from, "from")}
				{@render date("to", labels.to, to, "to")}
			{/if}
		</div>
	{/if}
</fieldset>

<style>
	/* A date with a problem: its border in the danger colour, as a form's field. */
	input[data-problem="error"] {
		border-color: var(--cc-danger);
	}
</style>
