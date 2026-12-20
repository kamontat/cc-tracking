<script lang="ts">
	/**
	 * The message under a field with a problem (UI-23): an error in the danger colour, a warning
	 * in amber, each led by its words, never colour alone (UI-07). Inside a `<label>` it is kept
	 * out of the field's name (`aria-hidden`) and read as its description through the field's
	 * `aria-describedby`; outside one it is read where it stands.
	 */
	interface Props {
		/** The id the field's `aria-describedby` names (`FormCheck.id`). */
		id: string
		level: "error" | "warning"
		/** The message, already in the reader's language. */
		text: string
		/** Sits inside the field's label. */
		inLabel?: boolean
	}

	const { id, level, text, inLabel = true }: Props = $props()
</script>

<p class="field-problem" {id} data-level={level} aria-hidden={inLabel ? "true" : undefined}>{text}</p>

<style>
	.field-problem {
		margin: 0;
		font-size: var(--cc-text-sm);
		font-weight: 400;
		line-height: var(--cc-leading);
		color: var(--cc-danger);
		text-transform: none;
		letter-spacing: normal;
	}

	.field-problem[data-level="warning"] {
		color: var(--cc-warning);
	}
</style>
