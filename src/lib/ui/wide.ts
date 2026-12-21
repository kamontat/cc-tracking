/**
 * The app's one breakpoint (900px, as tokens.css and app.css use), read live in script: the panel
 * molecules (`SidePanel`, `ModalPanel`, DD-247) pick their frame by it and swap as the window
 * crosses it.
 */
export const WIDE_QUERY = "(min-width: 900px)"

/** Whether the screen is wide now; a page with no `matchMedia` counts as wide. */
export const isWide = (): boolean => globalThis.matchMedia?.(WIDE_QUERY).matches ?? true

/**
 * Runs `run` whenever the screen may have crossed the breakpoint: the query's own change, and
 * every resize (some engines only report the one). Returns the remover.
 */
export function onWideChange(run: () => void): () => void {
	const query = globalThis.matchMedia?.(WIDE_QUERY)
	query?.addEventListener?.("change", run)
	globalThis.addEventListener?.("resize", run)
	return () => {
		query?.removeEventListener?.("change", run)
		globalThis.removeEventListener?.("resize", run)
	}
}
