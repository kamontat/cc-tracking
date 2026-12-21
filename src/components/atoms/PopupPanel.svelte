<script lang="ts">
	import type { Snippet } from "svelte"
	import type { Attachment } from "svelte/attachments"

	/**
	 * The modal panel's frame from 900px (DD-247): a dialog centred over a dimmed page, above any side
	 * panel. It grows in and, once marked `data-closing`, shrinks and fades out. Its behaviour
	 * (opening itself, Escape, the backdrop, held, the exit) is `#lib/ui/modal-dialog`, which
	 * `ModalPanel` attaches through `dialog`; its head and body come in from `ModalPanel` too.
	 */
	interface Props {
		/** The id of the heading, which names the dialog. */
		labelledby: string
		/** The wide dialog (`--cc-sheet-wide-max`) rather than the payment sheet's width. */
		wide?: boolean
		/** The dialog's behaviour, from `ModalPanel`. */
		dialog: Attachment<HTMLDialogElement>
		head: Snippet
		children: Snippet
	}

	const { labelledby, wide = false, dialog, head, children }: Props = $props()
</script>

<dialog aria-labelledby={labelledby} data-wide={wide || undefined} {@attach dialog}>
	<!-- The padding lives here, not on the dialog, so a click anywhere inside the visible box lands
	     on this element and only a click on the backdrop lands on the dialog itself. -->
	<div class="body">
		{@render head()}
		{@render children()}
	</div>
</dialog>

<style>
	dialog {
		inline-size: min(100% - 2 * var(--cc-space-4), var(--cc-sheet-max));
		max-inline-size: 100%;
		max-block-size: calc(100dvh - 2 * var(--cc-space-4));
		margin: auto;
		padding: 0;
		color: inherit;
		background: var(--cc-bg);
		border: 0;
		border-radius: var(--cc-radius-md);
		box-shadow: var(--cc-shadow-lg);
	}

	dialog[data-wide] {
		inline-size: min(100% - 2 * var(--cc-space-4), var(--cc-sheet-wide-max));
	}

	dialog::backdrop {
		background: var(--cc-backdrop);
	}

	.body {
		gap: var(--cc-space-4);
		padding: var(--cc-space-4) var(--cc-space-4) var(--cc-space-5);
	}

	/* What every button in a dialog needs beyond app.css's `.page button`: one line, a pointer, and a
	   dimmed, still look while it waits. */
	dialog :global(button) {
		white-space: nowrap;
		cursor: pointer;
	}

	dialog :global(button:disabled) {
		cursor: default;
		opacity: 0.55;
	}

	/* The dialog grows into view, and its backdrop fades in under it. */
	@keyframes sheet-grow {
		from {
			opacity: 0;
			transform: scale(var(--cc-sheet-scale-from));
		}
	}

	@keyframes backdrop-in {
		from {
			opacity: 0;
		}
	}

	dialog[open] {
		animation: sheet-grow var(--cc-sheet-motion) var(--cc-sheet-ease);
	}

	dialog[open]::backdrop {
		animation: backdrop-in var(--cc-sheet-motion) var(--cc-sheet-ease);
	}

	/* Closing plays it backwards: it shrinks and fades and the backdrop fades out, and only then
	   does the page take it away. `data-closing` is set from script, so it is marked global. */
	@keyframes sheet-shrink {
		to {
			opacity: 0;
			transform: scale(var(--cc-sheet-scale-from));
		}
	}

	@keyframes backdrop-out {
		to {
			opacity: 0;
		}
	}

	dialog[open]:global([data-closing]) {
		animation: sheet-shrink var(--cc-sheet-motion) var(--cc-sheet-ease) forwards;
	}

	dialog[open]:global([data-closing])::backdrop {
		animation: backdrop-out var(--cc-sheet-motion) var(--cc-sheet-ease) forwards;
	}

	@media (prefers-reduced-motion: reduce) {
		dialog[open],
		dialog[open]::backdrop,
		dialog[open]:global([data-closing]),
		dialog[open]:global([data-closing])::backdrop {
			animation: none;
		}
	}
</style>
