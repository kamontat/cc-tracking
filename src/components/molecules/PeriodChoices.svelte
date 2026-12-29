<script lang="ts">
	/**
	 * A data panel's period (DD-253): its presets as pill chips in a filter section (the picked one
	 * taps off, so none picked means any date), and `custom` opening dates under them, as the
	 * ledger's *Date* does: *From* and *To*, or with `before` the one day records are older than.
	 * Each change goes to `onchange` as a patch.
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
		labels: { from: string; to: string; before: string }
		onchange: (patch: Patch) => void
	}

	const { legend, name, options, value, from = "", to = "", before = false, labels, onchange }: Props = $props()
</script>

<fieldset class="filter-group">
	<legend>{legend}</legend>
	<div class="filter-chips">
		{#each options as option (option.value)}
			<button
				type="button"
				data-variant="quiet"
				{...{ [`data-${name}`]: option.value }}
				aria-pressed={value === option.value ? "true" : "false"}
				onclick={() => onchange({ value: value === option.value ? "" : option.value })}>
				{option.label}
			</button>
		{/each}
	</div>
	{#if value === "custom"}
		<div class="filter-dates">
			{#if before}
				<label
					>{labels.before}
					<input
						type="date"
						name="before"
						value={to}
						oninput={(event) => onchange({ to: event.currentTarget.value })}></label
				>
			{:else}
				<label
					>{labels.from}
					<input
						type="date"
						name="from"
						value={from}
						oninput={(event) => onchange({ from: event.currentTarget.value })}></label
				>
				<label
					>{labels.to}
					<input
						type="date"
						name="to"
						value={to}
						oninput={(event) => onchange({ to: event.currentTarget.value })}></label
				>
			{/if}
		</div>
	{/if}
</fieldset>
