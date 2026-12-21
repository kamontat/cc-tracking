import type { RecordPanel } from "#lib/ui/record-panel.svelte"

/*
 * One side panel at a time (PRD DD-194): a list page's record panel (`RecordPanel`) and its filter
 * panel (`FilterSheet`) are both `DetailPanel`s in the same column, so only one shows.
 *
 * - Opening the filter closes an open record first (`RecordPanel.close`, which asks about a changed
 *   form); when the reader keeps the form, the filter does not open. The record leaves through
 *   history, so the filter shows (`filter`) once the record has gone, never on top of it.
 * - Opening a record (or a blank form) while the filter is open closes the filter, dropping its
 *   draft, as Close would.
 *
 * Build it during the page's setup (it registers an effect), after its `RecordPanel`.
 */
export class SidePanels {
	/** The reader asked for the filter panel and has not closed it. */
	#asked = $state(false)
	readonly #panel: RecordPanel

	constructor(panel: RecordPanel) {
		this.#panel = panel
		let seen = panel.view
		$effect(() => {
			const view = panel.view
			if (view !== seen && view !== null) this.#asked = false
			seen = view
		})
	}

	/** Whether the filter panel shows: asked for, and no record panel in its place. */
	get filter(): boolean {
		return this.#asked && !this.#panel.open
	}

	/** Whether either panel takes the column (the page's `.panel-layout[data-panel]`). */
	get open(): boolean {
		return this.#panel.open || this.filter
	}

	/** The Filter button, the sort chip or the group chip: closes a record first, unless it stays. */
	openFilter(): void {
		if (this.#panel.open) {
			this.#panel.close()
			if (this.#panel.dirty) return
		}
		this.#asked = true
	}

	/**
	 * The Filter button or a sort or group chip: opens the filter, or, when it shows and `same`
	 * (the control for the tab on show), closes it as Close would.
	 */
	toggleFilter(same: boolean): void {
		if (this.filter && same) this.closeFilter()
		else this.openFilter()
	}

	/** The filter panel's Close, Escape, backdrop or apply. */
	closeFilter(): void {
		this.#asked = false
	}
}
