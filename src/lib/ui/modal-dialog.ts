import { afterExit } from "#lib/ui/motion"

/**
 * How a modal panel's `<dialog>` behaves (DD-247), whichever frame draws it (`PopupPanel` from
 * 900px, `SheetPanel` below): it opens itself (`showModal()`) the moment it is attached, so a page
 * shows one by rendering it and hides it by rendering it away. Escape, the backdrop and the worded
 * Close never close it directly: each plays the exit (`leave`) and then calls `onclose`, leaving
 * the page to take it away, and each does nothing while `held`. Made once per panel by
 * `ModalPanel` and attached to the frame's dialog, so a frame swapped at the breakpoint keeps the
 * same opener to hand focus back to.
 */
export type ModalDialog = {
	/** The attachment for the frame's `<dialog>`. */
	attach: (node: HTMLDialogElement) => () => void
	/**
	 * Plays the exit (marking the dialog `data-closing`) and runs `then` once it has ended -- at
	 * once when nothing animates. A second call while it is leaving does nothing.
	 */
	leave: (then: () => void) => void
	/** Escape, the backdrop or Close: leaves, then asks the page to close, unless held. */
	request: () => void
}

export function modalDialog(options: { held: () => boolean; onclose: () => void }): ModalDialog {
	/** The dialog attached now: the frame showing. */
	let current: HTMLDialogElement | null = null
	/** Set once the panel is being taken away, so a held one is not re-opened on its way out. */
	let gone = false

	// Whatever had focus when this opened. A dialog that is close()d hands focus back itself, but
	// this one is rendered away instead, which skips that step and drops focus onto <body>. Walked
	// down through shadow roots: `document.activeElement` names only the outermost host.
	const opener = (() => {
		if (typeof document === "undefined") return null
		let active = document.activeElement
		while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
		return active instanceof HTMLElement ? active : null
	})()

	const leave = (then: () => void) => {
		const target = current
		if (!target) {
			then()
			return
		}
		if (target.hasAttribute("data-closing")) return
		target.toggleAttribute("data-closing", true)
		afterExit(target, then)
	}

	const request = () => {
		if (options.held()) return
		leave(options.onclose)
	}

	const attach = (node: HTMLDialogElement) => {
		current = node
		gone = false
		const onCancel = (event: Event) => {
			event.preventDefault()
			request()
		}
		// The padding lives on the frame's `.body`, so only a click on the backdrop lands on the dialog.
		const onClick = (event: MouseEvent) => {
			if (event.target === node) request()
		}
		// A second Escape closes a dialog with no cancel to refuse; a held one opens again.
		const onClose = () => {
			if (options.held() && !gone && current === node && node.isConnected) node.showModal()
		}
		node.addEventListener("cancel", onCancel)
		node.addEventListener("click", onClick)
		node.addEventListener("close", onClose)
		node.showModal()
		return () => {
			node.removeEventListener("cancel", onCancel)
			node.removeEventListener("click", onClick)
			node.removeEventListener("close", onClose)
			if (node.open) node.close()
			// A frame swapped for another at the breakpoint leaves the focus to the new one.
			if (current !== node) return
			current = null
			gone = true
			if (opener?.isConnected) opener.focus()
		}
	}

	return { attach, leave, request }
}
