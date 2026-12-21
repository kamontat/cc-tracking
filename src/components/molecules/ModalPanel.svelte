<script lang="ts">
	import type { Snippet } from "svelte"

	import { onMount } from "svelte"

	import PopupPanel from "#components/atoms/PopupPanel.svelte"
	import SheetPanel from "#components/atoms/SheetPanel.svelte"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { modalDialog } from "#lib/ui/modal-dialog"
	import { isWide, onWideChange } from "#lib/ui/wide"

	/**
	 * The modal panel (DD-247) around whatever is passed in as children: a question or a picker to
	 * finish first, above everything, an open side panel included. From 900px a dialog centred over
	 * the page (`PopupPanel`), below it a sheet rising from the bottom edge (`SheetPanel`, `modal`),
	 * picked live by the breakpoint and swapped as the window crosses it (the content is drawn again).
	 * Its head is drawn here: the heading (with a `lead` before its words and a `trail` after) and a
	 * worded, quiet _Close_.
	 *
	 * It opens itself the moment it is mounted, so a page shows one by rendering it and hides it by
	 * rendering it away -- there is no `open` to keep in step. Escape, the backdrop and Close never
	 * close it directly: each plays the exit and then calls `onclose`, leaving the page to take it
	 * away, and each does nothing while `held` (`#lib/ui/modal-dialog`). A page that closes it itself
	 * (an apply button, a finished write) takes the instance with `bind:this` and calls `leave(then)`:
	 * it slides (or fades) out, then `then` runs and should render it away.
	 */
	interface Props {
		heading: string
		/** Drawn inside the heading before its words: a card's chip, say. */
		lead?: Snippet
		/** Drawn inside the heading after its words: a card's holder, say. */
		trail?: Snippet
		/**
		 * Held open: Escape, the backdrop and Close do nothing, so a page that would refuse to close
		 * (a save in flight) never sees its panel slide away first.
		 */
		held?: boolean
		/** From 900px, the wide dialog (`--cc-sheet-wide-max`) rather than the payment sheet's width. */
		wide?: boolean
		/** Asked once the exit has played; the page renders the panel away. */
		onclose: () => void
		children: Snippet
	}

	const { heading, lead, trail, held = false, wide = false, onclose, children }: Props = $props()

	const uid = $props.id()
	const headingId = `${uid}-heading`

	/** The reader's language; reading it makes a translation follow a switch. */
	let lang = $state(getLocale())
	const tr = (key: "common.close") => {
		void lang
		return t(key)
	}

	/** Whether the screen is wide now: the centred dialog, else the sheet. */
	let screenWide = $state(isWide())

	// Made once, so a frame swapped at the breakpoint keeps the same opener to hand focus back to.
	const modal = modalDialog({ held: () => held, onclose: () => onclose() })

	/**
	 * Plays the exit (marking the dialog `data-closing`) and runs `then` once it has ended -- at once
	 * when nothing animates (reduced motion, a test DOM). A second call while it is leaving does nothing.
	 */
	export function leave(then: () => void): void {
		modal.leave(then)
	}

	onMount(() => {
		const unsubscribe = subscribe(() => {
			lang = getLocale()
		})
		const stopWide = onWideChange(() => {
			screenWide = isWide()
		})
		return () => {
			unsubscribe()
			stopWide()
		}
	})
</script>

{#snippet head()}
	<header>
		{#if lead || trail}
			<h2 id={headingId} data-lead="">
				{@render lead?.()}<span class="words">{heading}</span>{#if trail}
					{" "}{@render trail()}
				{/if}
			</h2>
		{:else}
			<h2 id={headingId}>{heading}</h2>
		{/if}
		<button type="button" data-variant="quiet" data-action="close" onclick={modal.request}>
			{tr("common.close")}
		</button>
	</header>
{/snippet}

{#if screenWide}
	<PopupPanel labelledby={headingId} {wide} dialog={modal.attach} {head} {children} />
{:else}
	<SheetPanel labelledby={headingId} modal dialog={modal.attach} {head} {children} />
{/if}

<style>
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--cc-space-3);
	}

	h2 {
		margin: 0;
		font-size: var(--cc-text-lg);
		font-weight: 700;
	}

	/* A lead sits beside the words on their line, centred on it. */
	h2[data-lead] {
		display: flex;
		align-items: center;
		gap: var(--cc-space-2);
		min-inline-size: 0;
	}

	.words {
		min-inline-size: 0;
	}
</style>
