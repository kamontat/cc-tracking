/*
 * Developer mode (DD-224) for this visit only (DD-229): the switch lives in this module's memory
 * and nowhere else, so it survives moving between pages (the client router keeps the modules)
 * but a reload, a new tab or quitting the browser starts with it off again. The header's mark
 * and every screen that unlocks a saved list read it from here.
 */

let on = $state(false)

/** Whether a saved list and its purchases may be edited and deleted this visit. */
export const developerMode = {
	get on(): boolean {
		return on
	},
}

/** Turns Developer mode on or off until the page next loads. */
export function setDeveloperMode(next: boolean): void {
	on = next
}
