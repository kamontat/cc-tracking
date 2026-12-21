<script lang="ts" module>
	/** Which open column set `--cc-detail-panel` on `<html>` last (one at a time, RD-23). */
	const widthOwner: { current: symbol | null } = { current: null }
</script>

<script lang="ts">
	import type { Snippet } from "svelte"

	import { onMount } from "svelte"

	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import {
		clampDetailWidth,
		DETAIL_WIDTH,
		type DetailSize,
		detailSizeWidth,
		maxDetailWidth,
	} from "#lib/ui/detail-width"
	import { leaveNow, panelLeave } from "#lib/ui/panel-motion"

	/**
	 * The side panel's frame from 900px (DD-245, DD-247): a column docked to the screen's end edge,
	 * from under the header to the bottom, beside the list (the page's `.panel-layout` makes room for
	 * it). Non-modal: the list stays usable. It draws no controls of its own beyond its divider; its
	 * head and body come in from `SidePanel`, which picks this frame on a wide screen.
	 *
	 * It opens at its kind's width (`size`: a filter `sm`, a record `md`, a list `lg`), stamped on
	 * `<html>` as `--cc-detail-panel` so the page makes room for it. Its start edge is a handle (a
	 * focusable separator) that drags it wider, until the list is down to its least, or narrower
	 * (arrows step it, Home and End go to the ends, a double click puts it back). `expanded` spreads
	 * it across the screen, growing and shrinking with the panel's motion; a drag sets the width with
	 * none. It slides in and leaves sliding and fading (`#lib/ui/panel-motion`; `|global`, since the
	 * page takes the whole panel away). Nothing is remembered: closing the panel forgets both.
	 */
	interface Props {
		/** The id of the panel's title, which names it. */
		labelledby: string
		/** How wide the column opens: `sm` a filter, `md` a record, `lg` a list. */
		size?: DetailSize | undefined
		/** The width the reader dragged the column to (null: the kind's); bindable, kept by the panel. */
		width?: number | null
		/** Whether the column takes the screen's full width. */
		expanded?: boolean
		/** Which way the body last slid as a form opened or closed. */
		slide?: "in" | "out" | undefined
		/** The panel's element, for the molecule's focus and change listeners. */
		root?: HTMLElement | undefined
		head: Snippet
		children: Snippet
	}

	let {
		labelledby,
		size = "md",
		width = $bindable(null),
		expanded = false,
		slide,
		root = $bindable(),
		head,
		children,
	}: Props = $props()

	/** The column's way out: the reverse of its keyframe. */
	const leave = () => panelLeave({ ...leaveNow(), desktop: true })

	let lang = $state(getLocale())
	const tr = (key: "panel.resize") => {
		void lang
		return t(key)
	}

	/** The screen's width, which bounds how wide the column may go. */
	let viewport = $state(globalThis.innerWidth || 1280)
	/** The page's root font size, which turns the kind's rem width into pixels. */
	let rootPx = $state(16)
	const widest = $derived(maxDetailWidth(viewport))
	const shown = $derived(clampDetailWidth(width ?? detailSizeWidth(size, rootPx), viewport))
	/** Each kind's width token, named in full so the tokens' check finds them. */
	const SIZE_TOKENS: Record<DetailSize, string> = {
		sm: "var(--cc-detail-panel-sm)",
		md: "var(--cc-detail-panel-md)",
		lg: "var(--cc-detail-panel-lg)",
	}
	/** What the page reads as `--cc-detail-panel`: the kind's token, or the dragged width. */
	const cssWidth = $derived(width === null ? SIZE_TOKENS[size] : `${width}px`)

	const resize = (to: number) => {
		width = clampDetailWidth(to, viewport)
	}

	// The column's width lives on `<html>`, so the page beside it (app.css) makes the same room.
	// The column that set it last owns it: one swapped in before another goes keeps its own.
	const me = Symbol("side-bar-panel")
	$effect(() => {
		const style = document.documentElement.style
		style.setProperty("--cc-detail-panel", cssWidth)
		widthOwner.current = me
		return () => {
			if (widthOwner.current !== me) return
			style.removeProperty("--cc-detail-panel")
			widthOwner.current = null
		}
	})

	const onResizeKey = (event: KeyboardEvent) => {
		const to =
			event.key === "ArrowLeft"
				? shown + DETAIL_WIDTH.step
				: event.key === "ArrowRight"
					? shown - DETAIL_WIDTH.step
					: event.key === "Home"
						? DETAIL_WIDTH.min
						: event.key === "End"
							? widest
							: undefined
		if (to === undefined) return
		event.preventDefault()
		resize(to)
	}

	/** Where a drag started: the pointer's x and the column's width then. */
	let dragFrom: { x: number; width: number } | null = null
	/** A drag is under way: the width follows the pointer, with no motion of its own. */
	let dragging = $state(false)

	const onResizeDown = (event: PointerEvent) => {
		event.preventDefault()
		dragFrom = { x: event.clientX, width: shown }
		dragging = true
		;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
	}

	// The column sits at the screen's right, so a drag to the left widens it.
	const onResizeMove = (event: PointerEvent) => {
		if (dragFrom) resize(dragFrom.width + dragFrom.x - event.clientX)
	}

	const onResizeUp = () => {
		dragFrom = null
		dragging = false
	}

	const onResizeReset = () => {
		width = null
	}

	/** The divider's listeners, as an attachment: its keys and its pointer. */
	const divider = (node: HTMLElement) => {
		const handlers: [string, (event: never) => void][] = [
			["keydown", onResizeKey],
			["pointerdown", onResizeDown],
			["pointermove", onResizeMove],
			["pointerup", onResizeUp],
			["pointercancel", onResizeUp],
			["dblclick", onResizeReset],
		]
		for (const [type, handler] of handlers) node.addEventListener(type, handler as EventListener)
		return () => {
			for (const [type, handler] of handlers) node.removeEventListener(type, handler as EventListener)
		}
	}

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
		const onViewport = () => {
			viewport = globalThis.innerWidth
		}
		globalThis.addEventListener("resize", onViewport)
		return () => {
			unsubscribe()
			globalThis.removeEventListener("resize", onViewport)
		}
	})
</script>

<aside
	bind:this={root}
	class="detail-panel"
	aria-labelledby={labelledby}
	tabindex="-1"
	data-expanded={expanded || undefined}
	data-dragging={dragging || undefined}
	out:leave|global>
	<!-- The window-splitter pattern: a focusable separator (an `<hr>`) whose arrows are its keyboard
	     twin. ARIA counts a separator with a value as a control, which Svelte's check does not know. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<hr
		class="detail-panel__resize"
		aria-orientation="vertical"
		aria-label={tr("panel.resize")}
		aria-valuemin={DETAIL_WIDTH.min}
		aria-valuemax={widest}
		aria-valuenow={shown}
		tabindex="0"
		{@attach divider}>
	<div class="detail-panel__head">{@render head()}</div>
	<div class="detail-panel__body" data-slide={slide}>{@render children()}</div>
</aside>

<style>
	/* A column docked to the screen's end edge, from under the header to the bottom, beside the
	   list, which ends where it starts (app.css). */
	.detail-panel {
		position: fixed;
		top: var(--cc-header-height);
		bottom: 0;
		inset-inline-start: auto;
		inset-inline-end: 0;
		z-index: 2;
		display: flex;
		flex-direction: column;
		inline-size: min(var(--cc-detail-panel), var(--cc-detail-panel-max));
		block-size: auto;
		overflow: visible;
		color: var(--cc-text);
		background: var(--cc-surface);
		border: 0;
		border-inline-start: var(--cc-border-width) solid var(--cc-border);
		border-radius: 0;
		outline: none;
		transition: inline-size var(--cc-panel-motion) var(--cc-sheet-ease);
		animation: detail-slide var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	/* Full width: grows to the screen's width (a fixed box's 100% leaves out the scrollbar) and back
	   with the panel's own motion; a drag sets the width with none. The head keeps its padding, so
	   its buttons stay at the screen's edge; the body's content keeps a readable measure. */
	.detail-panel[data-expanded] {
		inline-size: 100%;
		border-inline-start-color: transparent;
	}

	.detail-panel[data-dragging] {
		transition: none;
	}

	/* The head stays put; the body under it is what scrolls. */
	.detail-panel__head {
		display: flex;
		flex: none;
		flex-direction: column;
		background: var(--cc-surface);
		border-bottom: var(--cc-border-width) solid var(--cc-border);
	}

	/* The panel's one scroller, which keeps a scroll that reaches its end from moving the page. */
	.detail-panel__body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--cc-space-4);
		min-block-size: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--cc-space-4) var(--cc-space-5) var(--cc-detail-body-end);
	}

	.detail-panel[data-expanded] .detail-panel__body {
		padding-inline: max(var(--cc-space-5), (100% - var(--cc-page-width)) / 2);
	}

	/* A held action (a form waiting on an error, UI-23) looks held: dimmed and still, as in a sheet. */
	.detail-panel__body :global(button:disabled) {
		cursor: default;
		opacity: 0.55;
	}

	/* A form slides in from the end, as a page pushed on; ‹ back brings the record in from the start. */
	.detail-panel__body[data-slide="in"] {
		animation: detail-forward var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	.detail-panel__body[data-slide="out"] {
		animation: detail-backward var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	/* The divider between the list and the column: a strip astride the column's start edge with a
	   grip at its middle. It takes the accent while hovered, held or focused. */
	.detail-panel__resize {
		position: absolute;
		inset-block: 0;
		inset-inline-start: calc(-1 * var(--cc-space-2));
		z-index: 1;
		display: block;
		inline-size: calc(2 * var(--cc-space-2));
		block-size: auto;
		margin: 0;
		background: transparent;
		border: 0;
		cursor: col-resize;
		touch-action: none;
		outline: none;
	}

	.detail-panel__resize::before {
		position: absolute;
		inset-block: 0;
		inset-inline-start: calc(var(--cc-space-2) - var(--cc-border-width));
		inline-size: var(--cc-border-width);
		content: "";
	}

	.detail-panel__resize::after {
		position: absolute;
		inset-block-start: calc(50% - var(--cc-space-5));
		inset-inline-start: calc(var(--cc-space-2) - var(--cc-space-1));
		inline-size: var(--cc-space-2);
		block-size: calc(2 * var(--cc-space-5));
		content: "";
		background: var(--cc-surface-sunken);
		border: var(--cc-border-width) solid var(--cc-border);
		border-radius: var(--cc-radius-pill);
	}

	.detail-panel__resize:hover::before,
	.detail-panel__resize:focus-visible::before,
	.detail-panel__resize:active::before {
		inline-size: calc(2 * var(--cc-border-width));
		background: var(--cc-accent);
	}

	.detail-panel__resize:hover::after,
	.detail-panel__resize:focus-visible::after,
	.detail-panel__resize:active::after {
		background: var(--cc-accent);
		border-color: var(--cc-accent);
	}

	.detail-panel[data-expanded] .detail-panel__resize {
		display: none;
	}

	@keyframes detail-slide {
		from {
			opacity: 0;
			transform: translateX(var(--cc-space-5));
		}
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
		.detail-panel,
		.detail-panel__body[data-slide] {
			animation: none;
		}

		.detail-panel {
			transition: none;
		}
	}
</style>
