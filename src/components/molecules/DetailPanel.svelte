<script lang="ts" module>
	/** Which open panel set `--cc-detail-panel` on `<html>` last (one at a time, RD-23). */
	const widthOwner: { current: symbol | null } = { current: null }
</script>

<script lang="ts">
	import type { Snippet } from "svelte"

	import { onMount } from "svelte"

	import SvgIcon from "#components/atoms/SvgIcon.svelte"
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
	 * The detail panel (PRD RD-23, DD-196) around whatever record or form is passed in: from 900px a
	 * column docked to the screen's end edge, under the header, beside the list (the page's
	 * `.panel-layout` centres the list in the room it leaves), which stays usable;
	 * below 900px a sheet that slides up over the list, with a backdrop. Its head is the `lead`
	 * (a card's chip), the title over a muted `detail` line, the `actions` (_Edit_, a `MoreMenu`),
	 * then the window's controls (full width and ×) as one group; with `onback`, a ‹ before the title
	 * (a form back to its record).
	 *
	 * The panel opens and closes by being rendered: it never closes itself. ×, Escape, the backdrop
	 * and a swipe down on the head each call `onclose`, and the page decides (`RecordPanel.close`,
	 * which asks first about a changed form). Escape is left alone while a sheet or a menu is open
	 * over the panel. Typing or picking in the body (`input`, `change`, a pressed choice or a picked
	 * radio in a form) calls `ontouch`, so the page knows a form changed. The panel takes focus as it
	 * opens, and again when its head changes and takes the focused button with it. Every head button
	 * is one size. With `form` (a form is open) the sheet keeps its height and the body slides in from
	 * the side; ‹ back slides the record in again.
	 *
	 * From 900px the column opens at its kind's width (`size`: a filter `sm`, a record `md`, a list
	 * `lg`), stamped on `<html>` as `--cc-detail-panel` so the page makes room for it. Its start edge
	 * is a handle (a focusable separator) that drags it wider, until the list is down to its least,
	 * or narrower (arrows step it, Home and End go to the ends, a double click puts it back), and
	 * the full-width toggle spreads it across the screen. It leaves as it came: the column slides
	 * and fades, the sheet drops and its backdrop fades (`#lib/ui/panel-motion`; `|global`, since
	 * the page takes the whole panel away). Nothing is remembered: closing the panel
	 * forgets both (DD-245).
	 */
	interface Props {
		/** The record's name, or the form's; it names the panel. */
		title: string
		/** A muted line under the title: the card's id and place. */
		detail?: string | undefined
		/** Before the title: the record's chip. */
		lead?: Snippet | undefined
		/** After the title: the header actions. */
		actions?: Snippet | undefined
		/** Shows ‹ before the title, which runs it: back from a form to its record. */
		onback?: (() => void) | undefined
		/** The ‹'s accessible name; _Back_ when left out. */
		backLabel?: string | undefined
		/** ×, Escape, the backdrop or a swipe down asked to close. */
		onclose: () => void
		/** A field in the body changed. */
		ontouch?: (() => void) | undefined
		/** A form is open: the body slides in when it opens and back when it closes. */
		form?: boolean | undefined
		/** How wide the column opens from 900px: `sm` a filter, `md` a record, `lg` a list. */
		size?: DetailSize | undefined
		/**
		 * The width the reader dragged the column to (null: the kind's). Bindable, so a panel that
		 * swaps one `DetailPanel` for another (a list and its forms) keeps it.
		 */
		width?: number | null
		/** Whether the column takes the screen's full width; bindable, as `width`. */
		expanded?: boolean
		children: Snippet
	}

	let {
		title,
		detail,
		lead,
		actions,
		onback,
		backLabel,
		onclose,
		ontouch,
		form = false,
		size = "md",
		width = $bindable(null),
		expanded = $bindable(false),
		children,
	}: Props = $props()

	/** The panel's way out, and its backdrop's: the reverse of their keyframes below. */
	const leaveAside = () => panelLeave(leaveNow())
	const leaveBackdrop = () => {
		const { reduce, ms } = leaveNow()
		return reduce || ms <= 0 ? { duration: 0 } : { duration: ms, css: (t: number) => `opacity: ${t};` }
	}

	/** How far down (in CSS pixels) a swipe on the head must travel to close the sheet. */
	const SWIPE_CLOSE = 80

	const uid = $props.id()
	const titleId = `${uid}-title`

	let lang = $state(getLocale())
	const tr = (key: "common.close" | "common.back" | "panel.resize" | "panel.fullWidth") => {
		void lang
		return t(key)
	}

	let aside: HTMLElement | undefined = $state()
	let swipeFrom: number | null = null

	/** The screen's width, which bounds how wide the column may go. */
	let viewport = $state(globalThis.innerWidth || 1280)
	/** The page's root font size, which turns the kind's rem width into pixels. */
	let rootPx = $state(16)
	/** The width the reader dragged the column to; none until they do, so the kind's width holds. */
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
	// The panel that set it last owns it: one swapped in before another goes keeps its own.
	const me = Symbol("detail-panel")
	$effect(() => {
		const root = document.documentElement.style
		root.setProperty("--cc-detail-panel", cssWidth)
		widthOwner.current = me
		return () => {
			if (widthOwner.current !== me) return
			root.removeProperty("--cc-detail-panel")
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

	const toggleExpanded = () => {
		expanded = !expanded
	}

	/** Which way the body last slid: in as a form opens, out as it goes. None while it opens. */
	let slide = $state<"in" | "out" | undefined>()
	let hadForm: boolean | undefined
	$effect(() => {
		if (hadForm !== undefined && form !== hadForm) slide = form ? "in" : "out"
		hadForm = form
	})

	/** Whether something drawn over the panel (a sheet, a menu) owns Escape now. */
	const covered = () =>
		document.querySelector("dialog[open]") !== null || document.querySelector(":popover-open") !== null

	const onKey = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || event.defaultPrevented || covered()) return
		onclose()
	}

	const onTouch = (event: Event) => {
		if (event.type === "click") {
			const target =
				event.target instanceof Element ? event.target.closest('button[aria-pressed], [role="radio"]') : null
			if (!target?.closest("form")) return
		}
		ontouch?.()
	}

	/**
	 * Listens on the element for each event named, as an attachment: the backdrop's click (whose
	 * keyboard twin is Escape), the head's swipe (whose twin is the close button) and the body's
	 * changes, which no control of its own stands for.
	 */
	const listen =
		(handlers: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void }) =>
		(node: HTMLElement) => {
			const entries = Object.entries(handlers) as [string, (event: Event) => void][]
			for (const [type, handler] of entries) node.addEventListener(type, handler)
			return () => {
				for (const [type, handler] of entries) node.removeEventListener(type, handler)
			}
		}

	const onPointerDown = (event: PointerEvent) => {
		swipeFrom = event.clientY
	}

	const onPointerUp = (event: PointerEvent) => {
		const from = swipeFrom
		swipeFrom = null
		if (from !== null && event.clientY - from >= SWIPE_CLOSE) onclose()
	}

	// A head that changes (a form opening from *Edit*, ‹ back to the record) can take the focused
	// control with it; focus stays in the panel rather than dropping to the page.
	$effect(() => {
		void title
		if (document.activeElement === document.body) aside?.focus({ preventScroll: true })
	})

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		// Whatever had focus as the panel opened (the tile tapped), to hand it back as it closes.
		const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
		aside?.focus({ preventScroll: true })
		rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
		const onViewport = () => {
			viewport = globalThis.innerWidth
		}
		document.addEventListener("keydown", onKey)
		globalThis.addEventListener("resize", onViewport)
		return () => {
			unsubscribe()
			document.removeEventListener("keydown", onKey)
			globalThis.removeEventListener("resize", onViewport)
			if (opener?.isConnected) opener.focus({ preventScroll: true })
		}
	})
</script>

<!-- The backdrop is the sheet's on a phone (hidden from 900px); Escape is its keyboard twin. -->
<div class="detail-panel__backdrop" out:leaveBackdrop|global {@attach listen({ click: onclose })}></div>
<aside
	bind:this={aside}
	class="detail-panel"
	aria-labelledby={titleId}
	tabindex="-1"
	data-expanded={expanded || undefined}
	data-dragging={dragging || undefined}
	out:leaveAside|global
	{@attach listen({ input: onTouch, change: onTouch, click: onTouch })}>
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
		{@attach listen({
			keydown: onResizeKey,
			pointerdown: onResizeDown,
			pointermove: onResizeMove,
			pointerup: onResizeUp,
			pointercancel: onResizeUp,
			dblclick: onResizeReset,
		})}>
	<div class="detail-panel__head" {@attach listen({ pointerdown: onPointerDown, pointerup: onPointerUp })}>
		<span class="detail-panel__grab" aria-hidden="true"></span>
		<div class="detail-panel__bar">
			{#if onback}
				<button
					type="button"
					class="detail-panel__icon"
					data-variant="quiet"
					data-action="panel-back"
					aria-label={backLabel ?? tr("common.back")}
					onclick={onback}>
					<SvgIcon name="back" />
				</button>
			{/if}
			{@render lead?.()}
			<div class="detail-panel__title">
				<h2 id={titleId}>{title}</h2>
				{#if detail}
					<small class="detail-panel__detail">{detail}</small>
				{/if}
			</div>
			{#if actions}
				<div class="detail-panel__actions">{@render actions()}</div>
			{/if}
			<div class="detail-panel__window">
				<button
					type="button"
					class="detail-panel__icon detail-panel__expand"
					data-variant="quiet"
					data-action="expand-panel"
					aria-label={tr("panel.fullWidth")}
					aria-pressed={expanded}
					onclick={toggleExpanded}>
					<SvgIcon name={expanded ? "collapse" : "expand"} />
				</button>
				<button
					type="button"
					class="detail-panel__icon"
					data-variant="quiet"
					data-action="close-panel"
					aria-label={tr("common.close")}
					onclick={onclose}>
					<SvgIcon name="close" />
				</button>
			</div>
		</div>
	</div>
	<div class="detail-panel__body" data-slide={slide}>{@render children()}</div>
</aside>

<style>
	/* On a phone: a sheet over the list and the tab bar, with a backdrop under it. */
	.detail-panel__backdrop {
		position: fixed;
		inset: 0;
		z-index: 13;
		background: var(--cc-backdrop);
		animation: detail-fade var(--cc-panel-motion) var(--cc-sheet-ease);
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
		animation: detail-rise var(--cc-panel-motion) var(--cc-sheet-ease);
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
		display: block;
		align-self: center;
		inline-size: calc(var(--cc-space-7) - var(--cc-space-1));
		block-size: var(--cc-space-1);
		margin-block-start: var(--cc-space-2);
		background: var(--cc-border);
		border-radius: var(--cc-radius-pill);
	}

	.detail-panel__bar {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-2);
		padding: var(--cc-space-3) var(--cc-space-4);
	}

	.detail-panel__title {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-inline-size: 0;
	}

	/* Two classes, to outrank app.css's `.page h2` and `.page small`. */
	.detail-panel__title h2 {
		margin: 0;
		overflow: hidden;
		font-size: var(--cc-text-md);
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.detail-panel__title .detail-panel__detail {
		overflow: hidden;
		font-size: var(--cc-text-xs);
		color: var(--cc-text-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.detail-panel__actions {
		display: flex;
		flex-direction: row;
		flex: none;
		align-items: center;
		gap: var(--cc-space-2);
	}

	/* Every button in the head (‹, *Edit*, ⋯, ×) is one set: the same height and radius, its
	   variant's colours from `.page button`. */
	.detail-panel__bar :global(button[data-variant]) {
		display: inline-flex;
		flex: none;
		align-self: center;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		block-size: var(--cc-control-size);
		padding-block: 0;
		line-height: 1;
		border-radius: var(--cc-radius-sm);
	}

	/* ‹ and × are squares, as the sub-header's back control and the menu's ⋯. */
	.detail-panel .detail-panel__icon {
		inline-size: var(--cc-control-size);
		padding: 0;
	}

	/* The window's controls (full width, ×) are one group at the end, apart from the record's
	   actions: a sunken tray as tall as a head button, its buttons flat inside it. */
	.detail-panel__window {
		display: flex;
		flex: none;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-1);
		padding: var(--cc-space-1);
		background: var(--cc-surface-sunken);
		border-radius: var(--cc-radius-sm);
	}

	.detail-panel__window :global(button[data-variant]) {
		block-size: calc(var(--cc-control-size) - 2 * var(--cc-space-1));
		background: transparent;
		border-color: transparent;
		border-radius: var(--cc-radius-xs);
	}

	.detail-panel__window .detail-panel__icon {
		inline-size: calc(var(--cc-control-size) - 2 * var(--cc-space-1));
	}

	.detail-panel__window :global(button[data-variant]:hover),
	.detail-panel__window :global(button[aria-pressed="true"]) {
		background: var(--cc-surface);
		box-shadow: var(--cc-shadow-sm);
	}

	.detail-panel__icon :global(.icon) {
		inline-size: var(--cc-icon-size);
		block-size: var(--cc-icon-size);
		flex: none;
	}

	/* A held action (a form waiting on an error, UI-23) looks held: dimmed and still, as in a sheet. */
	.detail-panel__body :global(button:disabled) {
		cursor: default;
		opacity: 0.55;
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
		padding: var(--cc-space-4) var(--cc-space-4) var(--cc-detail-body-end);
	}

	/* A form slides in from the end, as a page pushed on; ‹ back brings the record in from the start. */
	.detail-panel__body[data-slide="in"] {
		animation: detail-forward var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	.detail-panel__body[data-slide="out"] {
		animation: detail-backward var(--cc-panel-motion) var(--cc-sheet-ease);
	}

	/* From 900px: a column docked to the screen's end edge, from under the header to the bottom,
	   beside the list, which centres itself in the room left (app.css). */
	@media (min-width: 900px) {
		.detail-panel__backdrop {
			display: none;
		}

		.detail-panel {
			position: fixed;
			top: var(--cc-header-height);
			bottom: 0;
			inset-inline-start: auto;
			inset-inline-end: 0;
			z-index: 2;
			inline-size: min(var(--cc-detail-panel), var(--cc-detail-panel-max));
			block-size: auto;
			overflow: visible;
			background: var(--cc-surface);
			border: 0;
			border-inline-start: var(--cc-border-width) solid var(--cc-border);
			border-radius: 0;
			box-shadow: none;
			transition: inline-size var(--cc-panel-motion) var(--cc-sheet-ease);
			animation-name: detail-slide;
		}

		.detail-panel__head {
			background: var(--cc-surface);
			touch-action: auto;
		}

		.detail-panel__bar {
			padding-inline: var(--cc-space-5) var(--cc-space-4);
		}

		.detail-panel__body {
			padding-inline: var(--cc-space-5);
		}

		.detail-panel__grab {
			display: none;
		}

		/* Full width: the column spans the screen; its body's content keeps a readable measure. */
		/* Grows to the screen's width (a fixed box's 100% leaves out the scrollbar) and back with
		   the panel's own motion; a drag sets the width with none. The head keeps its padding, so
		   its buttons stay at the screen's edge. */
		.detail-panel[data-expanded] {
			inline-size: 100%;
			border-inline-start-color: transparent;
		}

		.detail-panel[data-dragging] {
			transition: none;
		}

		.detail-panel[data-expanded] .detail-panel__body {
			padding-inline: max(var(--cc-space-5), (100% - var(--cc-page-width)) / 2);
		}

		/* The divider between the list and the column: a strip astride the column's start edge with
		   a grip at its middle. It takes the accent while hovered, held or focused. */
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
	}

	/* The column's resize and full width are a desktop's; a phone's sheet takes the width already.
	   The toggle's selector outranks the head's `button[data-variant]` rule above. */
	@media (max-width: 899px) {
		.detail-panel__resize,
		.detail-panel__bar button.detail-panel__expand[data-variant] {
			display: none;
		}
	}

	@keyframes detail-rise {
		from {
			transform: translateY(100%);
		}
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

	@keyframes detail-fade {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.detail-panel,
		.detail-panel__backdrop,
		.detail-panel__body[data-slide] {
			animation: none;
		}

		.detail-panel {
			transition: none;
		}
	}
</style>
