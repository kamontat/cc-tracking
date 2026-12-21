<script lang="ts">
	import type { Snippet } from "svelte"
	import type { Attachment } from "svelte/attachments"

	import { leaveNow, panelLeave } from "#lib/ui/panel-motion"

	/**
	 * Both panel types' frame below 900px (DD-247): a sheet rising from the bottom edge, the screen's
	 * full width, with a grab handle, over a dimmed page. Its head and body come in from the panel
	 * molecule that picked it.
	 *
	 * - `modal` (`ModalPanel`): a `<dialog>` in the top layer, focus held inside it, over any side
	 *   panel. Its behaviour is `#lib/ui/modal-dialog`, attached through `dialog`; once marked
	 *   `data-closing` it drops back down and its backdrop fades.
	 * - not modal (`SidePanel`): the side panel's sheet, `--cc-detail-sheet-height` tall, over a
	 *   backdrop whose click asks to close, as a swipe down on the head does (`onclose`). It rises in,
	 *   and drops while its backdrop fades as it goes (`#lib/ui/panel-motion`; `|global`, since the
	 *   page takes the whole panel away).
	 */
	interface Props {
		/** The id of the heading, which names the sheet. */
		labelledby: string
		/** A modal dialog (`ModalPanel`), or the side panel's sheet (`SidePanel`). */
		modal?: boolean
		/** A modal sheet's dialog behaviour, from `ModalPanel`. */
		dialog?: Attachment<HTMLDialogElement> | undefined
		/** A side sheet's backdrop click or a swipe down on its head. */
		onclose?: (() => void) | undefined
		/** Which way a side sheet's body last slid as a form opened or closed. */
		slide?: "in" | "out" | undefined
		/** A side sheet's element, for the molecule's focus and change listeners. */
		root?: HTMLElement | undefined
		head: Snippet
		children: Snippet
	}

	let {
		labelledby,
		modal = false,
		dialog = () => {},
		onclose = () => {},
		slide,
		root = $bindable(),
		head,
		children,
	}: Props = $props()

	/** How far down (in CSS pixels) a swipe on the head must travel to close the sheet. */
	const SWIPE_CLOSE = 80

	/** The side sheet's way out, and its backdrop's: the reverse of their keyframes below. */
	const leaveSheet = () => panelLeave({ ...leaveNow(), desktop: false })
	const leaveBackdrop = () => {
		const { reduce, ms } = leaveNow()
		return reduce || ms <= 0 ? { duration: 0 } : { duration: ms, css: (t: number) => `opacity: ${t};` }
	}

	/** The head's swipe, as an attachment: its keyboard twin is the head's close button. */
	const swipe = (node: HTMLElement) => {
		let from: number | null = null
		const down = (event: PointerEvent) => {
			from = event.clientY
		}
		const up = (event: PointerEvent) => {
			const start = from
			from = null
			if (start !== null && event.clientY - start >= SWIPE_CLOSE) onclose()
		}
		node.addEventListener("pointerdown", down)
		node.addEventListener("pointerup", up)
		return () => {
			node.removeEventListener("pointerdown", down)
			node.removeEventListener("pointerup", up)
		}
	}

	/** The backdrop's click, as an attachment: its keyboard twin is Escape. */
	const backdrop = (node: HTMLElement) => {
		const click = () => onclose()
		node.addEventListener("click", click)
		return () => node.removeEventListener("click", click)
	}
</script>

{#if modal}
	<dialog aria-labelledby={labelledby} {@attach dialog}>
		<!-- The padding lives here, not on the dialog, so only a click on the backdrop lands on the dialog. -->
		<div class="body">
			<span class="grab" aria-hidden="true"></span>
			{@render head()}
			{@render children()}
		</div>
	</dialog>
{:else}
	<div class="detail-panel__backdrop" out:leaveBackdrop|global {@attach backdrop}></div>
	<aside bind:this={root} class="detail-panel" aria-labelledby={labelledby} tabindex="-1" out:leaveSheet|global>
		<div class="detail-panel__head" {@attach swipe}>
			<span class="detail-panel__grab" aria-hidden="true"></span>
			{@render head()}
		</div>
		<div class="detail-panel__body" data-slide={slide}>{@render children()}</div>
	</aside>
{/if}

<style>
	/* The modal sheet: a dialog from the bottom edge, the screen's full width. */
	dialog {
		inline-size: 100%;
		max-inline-size: 100%;
		max-block-size: calc(100dvh - var(--cc-space-7));
		margin: auto 0 0;
		padding: 0;
		color: inherit;
		background: var(--cc-bg);
		border: 0;
		border-radius: var(--cc-radius-md) var(--cc-radius-md) 0 0;
	}

	dialog::backdrop {
		background: var(--cc-backdrop);
	}

	.body {
		gap: var(--cc-space-4);
		padding: var(--cc-space-2) var(--cc-space-4) calc(var(--cc-space-5) + env(safe-area-inset-bottom, 0px));
	}

	.grab,
	.detail-panel__grab {
		display: block;
		align-self: center;
		inline-size: calc(var(--cc-space-7) - var(--cc-space-1));
		block-size: var(--cc-space-1);
		background: var(--cc-border);
		border-radius: var(--cc-radius-pill);
	}

	/* What every button in a dialog needs beyond app.css's `.page button`: one line, a pointer, and a
	   dimmed, still look while it waits. */
	dialog :global(button) {
		white-space: nowrap;
		cursor: pointer;
	}

	dialog :global(button:disabled),
	.detail-panel__body :global(button:disabled) {
		cursor: default;
		opacity: 0.55;
	}

	@keyframes sheet-rise {
		from {
			transform: translateY(100%);
		}
	}

	@keyframes backdrop-in {
		from {
			opacity: 0;
		}
	}

	dialog[open] {
		animation: sheet-rise var(--cc-sheet-motion) var(--cc-sheet-ease);
	}

	dialog[open]::backdrop {
		animation: backdrop-in var(--cc-sheet-motion) var(--cc-sheet-ease);
	}

	/* Closing plays it backwards: the sheet slides down and the backdrop fades out, and only then
	   does the page take it away. `data-closing` is set from script, so it is marked global. */
	@keyframes sheet-fall {
		to {
			transform: translateY(100%);
		}
	}

	@keyframes backdrop-out {
		to {
			opacity: 0;
		}
	}

	dialog[open]:global([data-closing]) {
		animation: sheet-fall var(--cc-sheet-motion) var(--cc-sheet-ease) forwards;
	}

	dialog[open]:global([data-closing])::backdrop {
		animation: backdrop-out var(--cc-sheet-motion) var(--cc-sheet-ease) forwards;
	}

	/* The side panel's sheet: over the list and the tab bar, with a backdrop under it. */
	.detail-panel__backdrop {
		position: fixed;
		inset: 0;
		z-index: 13;
		background: var(--cc-backdrop);
		animation: backdrop-in var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	.detail-panel {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 14;
		display: flex;
		flex-direction: column;
		block-size: var(--cc-detail-sheet-height);
		overflow: hidden;
		color: var(--cc-text);
		background: var(--cc-bg);
		border-radius: var(--cc-radius-md) var(--cc-radius-md) 0 0;
		box-shadow: var(--cc-shadow-lg);
		outline: none;
		animation: sheet-rise var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	/* The head stays put; the body under it is what scrolls. */
	.detail-panel__head {
		display: flex;
		flex: none;
		flex-direction: column;
		background: var(--cc-bg);
		border-bottom: var(--cc-border-width) solid var(--cc-border);
		touch-action: none;
	}

	.detail-panel__grab {
		margin-block-start: var(--cc-space-2);
	}

	/* The sheet's one scroller, which keeps a scroll that reaches its end from moving the page. */
	.detail-panel__body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--cc-space-4);
		min-block-size: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--cc-space-4) var(--cc-space-4) var(--cc-detail-body-end);
	}

	/* A form slides in from the end, as a page pushed on; ‹ back brings the record in from the start. */
	.detail-panel__body[data-slide="in"] {
		animation: detail-forward var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	.detail-panel__body[data-slide="out"] {
		animation: detail-backward var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	@keyframes detail-forward {
		from {
			opacity: 0;
			transform: translateX(var(--cc-space-7));
		}
	}

	@keyframes detail-backward {
		from {
			opacity: 0;
			transform: translateX(calc(var(--cc-space-7) * -1));
		}
	}

	@media (prefers-reduced-motion: reduce) {
		dialog[open],
		dialog[open]::backdrop,
		dialog[open]:global([data-closing]),
		dialog[open]:global([data-closing])::backdrop,
		.detail-panel,
		.detail-panel__backdrop,
		.detail-panel__body[data-slide] {
			animation: none;
		}
	}
</style>
