<script lang="ts">
	import type { Snippet } from "svelte"
	import type { DetailSize } from "#lib/ui/detail-width"

	import { onMount } from "svelte"

	import SheetPanel from "#components/atoms/SheetPanel.svelte"
	import SideBarPanel from "#components/atoms/SideBarPanel.svelte"
	import SvgIcon from "#components/atoms/SvgIcon.svelte"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { isWide, onWideChange } from "#lib/ui/wide"

	/**
	 * The side panel (PRD RD-23, DD-196, DD-245, DD-247) around whatever record or form is passed in:
	 * from 900px the docked column beside the list (`SideBarPanel`), non-modal, so the list stays
	 * usable; below 900px a sheet that slides up over the list, with a backdrop (`SheetPanel`). It
	 * picks the frame live by the breakpoint and swaps it as the window crosses it, which draws the
	 * content again (what was typed in an open form and not saved is lost: the user took that over a
	 * frame that serves both widths, 2026-12-21).
	 *
	 * Its head is drawn here, the same in either frame: ‹ (with `onback`, a form back to its record),
	 * the `lead` (a card's chip), the title over a muted `detail` line, the `actions` (a `MoreMenu`),
	 * then the window's controls as one group: _Full width_ (wide screens only) and ×.
	 *
	 * The panel opens and closes by being rendered: it never closes itself. ×, Escape, the backdrop
	 * and a swipe down on the sheet's head each call `onclose`, and the page decides
	 * (`RecordPanel.close`, which asks first about a changed form). Escape is left alone while a
	 * dialog or a menu is open over the panel. Typing or picking in the body (`input`, `change`, a
	 * pressed choice or a picked radio in a form) calls `ontouch`, so the page knows a form changed.
	 * The panel takes focus as it opens, and again when its head changes and takes the focused button
	 * with it, and hands it back as it closes. With `form` (a form is open) the body slides in from
	 * the side; ‹ back slides the record in again. `width` and `expanded` are bindable, so a panel
	 * that swaps one `SidePanel` for another (a list and its forms) keeps them.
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
		/** The width the reader dragged the column to (null: the kind's); bindable. */
		width?: number | null
		/** Whether the column takes the screen's full width; bindable. */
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

	const uid = $props.id()
	const titleId = `${uid}-title`

	let lang = $state(getLocale())
	const tr = (key: "common.close" | "common.back" | "panel.fullWidth") => {
		void lang
		return t(key)
	}

	/** Whether the screen is wide now: the docked column, else the sheet. */
	let wide = $state(isWide())
	/** The frame's element, for focus and the body's change listeners. */
	let root = $state<HTMLElement | undefined>()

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

	/** Whether something drawn over the panel (a dialog, a menu) owns Escape now. */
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

	// The body's changes, which no control of its own stands for, on whichever frame shows.
	$effect(() => {
		const node = root
		if (!node) return
		for (const type of ["input", "change", "click"]) node.addEventListener(type, onTouch)
		return () => {
			for (const type of ["input", "change", "click"]) node.removeEventListener(type, onTouch)
		}
	})

	// A head that changes (a form opening from *Edit*, ‹ back to the record) can take the focused
	// control with it, and a frame swapped at the breakpoint takes all of them; focus stays in the
	// panel rather than dropping to the page.
	$effect(() => {
		void title
		const node = root
		if (node && document.activeElement === document.body) node.focus({ preventScroll: true })
	})

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		// Whatever had focus as the panel opened (the tile tapped), to hand it back as it closes.
		const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
		root?.focus({ preventScroll: true })
		const stopWide = onWideChange(() => {
			wide = isWide()
		})
		document.addEventListener("keydown", onKey)
		return () => {
			unsubscribe()
			stopWide()
			document.removeEventListener("keydown", onKey)
			if (opener?.isConnected) opener.focus({ preventScroll: true })
		}
	})
</script>

{#snippet head()}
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
			{#if wide}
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
			{/if}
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
{/snippet}

{#if wide}
	<SideBarPanel labelledby={titleId} {size} bind:width {expanded} {slide} bind:root {head} {children} />
{:else}
	<SheetPanel labelledby={titleId} {onclose} {slide} bind:root {head} {children} />
{/if}

<style>
	.detail-panel__bar {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: var(--cc-space-2);
		padding: var(--cc-space-3) var(--cc-space-4);
	}

	/* The column's head lines up with its body's wider padding. */
	@media (min-width: 900px) {
		.detail-panel__bar {
			padding-inline: var(--cc-space-5) var(--cc-space-4);
		}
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

	/* Every button in the head (‹, ⋯, full width, ×) is one set: the same height and radius, its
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
	.detail-panel__bar .detail-panel__icon {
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
</style>
