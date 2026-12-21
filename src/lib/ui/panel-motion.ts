import type { TransitionConfig } from "svelte/transition"

import { cubicIn } from "svelte/easing"

/**
 * How the detail panel leaves (DD-245), mirroring how it comes in (`SideBarPanel`'s and `SheetPanel`'s keyframes):
 * from 900px the column slides back toward the screen's edge as it fades; on a phone the sheet
 * drops back down. Reduced motion, or no motion token (a test page without `tokens.css`), leaves
 * at once.
 */
export type LeaveOptions = { desktop: boolean; reduce: boolean; ms: number }

/** How far the column travels as it fades, in pixels: `--cc-space-5`, as its keyframe. */
const COLUMN_SHIFT = 24

/** `--cc-panel-motion` (`160ms`, `0.3s`) in milliseconds; anything else is no motion. */
export function motionMs(value: string): number {
	const text = value.trim()
	const number = Number.parseFloat(text)
	if (!Number.isFinite(number)) return 0
	return text.endsWith("ms") ? number : text.endsWith("s") ? number * 1000 : 0
}

export function panelLeave({ desktop, reduce, ms }: LeaveOptions): TransitionConfig {
	// No motion is no animation at all, so nothing is left to run (or to cancel) as it goes.
	if (reduce || ms <= 0) return { duration: 0 }
	return {
		duration: ms,
		easing: cubicIn,
		css: desktop
			? (t, u) => `opacity: ${t}; transform: translateX(${u * COLUMN_SHIFT}px);`
			: (_t, u) => `transform: translateY(${u * 100}%);`,
	}
}

const matches = (query: string) => globalThis.matchMedia?.(query).matches === true

/** The page's own leave, read from the screen and the tokens as the panel closes. */
export const leaveNow = (): LeaveOptions => ({
	desktop: matches("(min-width: 900px)"),
	reduce: matches("(prefers-reduced-motion: reduce)"),
	ms: motionMs(getComputedStyle(document.documentElement).getPropertyValue("--cc-panel-motion")),
})
