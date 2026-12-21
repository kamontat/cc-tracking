/**
 * The detail panel's column from 900px (RD-23): how wide the reader dragged it, and whether they
 * set it to the page's full width. Both are this browser's own (`localStorage`), never in a
 * backup. The width is stamped on `<html>` as `--cc-detail-panel`, so the column and the room the
 * page leaves for it (`app.css`) follow it; with none saved, `tokens.css` decides (25rem).
 */

/** In CSS pixels: the least width, the width when none is saved, one arrow key's step, and the
 * room the column always leaves the list beside it. */
export const DETAIL_WIDTH = { min: 320, fallback: 400, step: 32, listRoom: 480 } as const

const WIDTH_KEY = "cc:detail-width"
const EXPANDED_KEY = "cc:detail-expanded"
const PROPERTY = "--cc-detail-panel"

/** The widest the column may be on a screen `viewport` pixels wide. */
export const maxDetailWidth = (viewport: number): number => Math.max(DETAIL_WIDTH.min, viewport - DETAIL_WIDTH.listRoom)

export const clampDetailWidth = (width: number, viewport: number): number =>
	Math.round(Math.min(Math.max(width, DETAIL_WIDTH.min), maxDetailWidth(viewport)))

/** The saved width, or none while the token decides. */
export function detailWidth(): number | undefined {
	try {
		const saved = Number.parseFloat(globalThis.localStorage?.getItem(WIDTH_KEY) ?? "")
		return Number.isFinite(saved) && saved > 0 ? saved : undefined
	} catch {
		// A blocked store must not decide the layout.
		return undefined
	}
}

/** Stamps the saved width on the page, or takes it off when none is saved. */
export function applyDetailWidth(): void {
	if (typeof document === "undefined") return
	const width = detailWidth()
	const { style } = document.documentElement
	if (width === undefined) style.removeProperty(PROPERTY)
	else style.setProperty(PROPERTY, `${width}px`)
}

/** Saves `width` (kept in bounds for the screen) and stamps it; returns what was kept. */
export function saveDetailWidth(width: number, viewport: number): number {
	const kept = clampDetailWidth(width, viewport)
	try {
		globalThis.localStorage?.setItem(WIDTH_KEY, String(kept))
	} catch (failure) {
		console.error(failure)
	}
	if (typeof document !== "undefined") document.documentElement.style.setProperty(PROPERTY, `${kept}px`)
	return kept
}

/** Forgets the width, so the token decides again. */
export function resetDetailWidth(): void {
	try {
		globalThis.localStorage?.removeItem(WIDTH_KEY)
	} catch (failure) {
		console.error(failure)
	}
	applyDetailWidth()
}

export function detailExpanded(): boolean {
	try {
		return globalThis.localStorage?.getItem(EXPANDED_KEY) === "true"
	} catch {
		return false
	}
}

export function saveDetailExpanded(expanded: boolean): void {
	try {
		if (expanded) globalThis.localStorage?.setItem(EXPANDED_KEY, "true")
		else globalThis.localStorage?.removeItem(EXPANDED_KEY)
	} catch (failure) {
		console.error(failure)
	}
}
