/**
 * The detail panel's column from 900px (RD-23, DD-245): how wide each kind of panel opens, and how
 * far the reader may drag it. Nothing is remembered: a panel opens at its kind's width every time,
 * and the reader's drag lasts until it closes. The widths in rem match `tokens.css`
 * (`--cc-detail-panel-sm`, `-md`, `-lg`); the pixel bounds are what the handle's arrows and its
 * `aria-value*` use.
 */

/** How wide each kind of panel opens, in rem: a filter narrow, a record medium, a list wide. */
export const DETAIL_SIZES = { sm: 22, md: 28, lg: 40 } as const

export type DetailSize = keyof typeof DETAIL_SIZES

/** In CSS pixels: the column's least width, one arrow key's step, and the list's least beside it. */
export const DETAIL_WIDTH = { min: 320, step: 32, listMin: 320 } as const

/** The widest the column may be on a screen `viewport` pixels wide: the list keeps its least. */
export const maxDetailWidth = (viewport: number): number => Math.max(DETAIL_WIDTH.min, viewport - DETAIL_WIDTH.listMin)

export const clampDetailWidth = (width: number, viewport: number): number =>
	Math.round(Math.min(Math.max(width, DETAIL_WIDTH.min), maxDetailWidth(viewport)))

/** A kind's width in pixels, at the page's root font size. */
export const detailSizeWidth = (size: DetailSize, rootPx = 16): number => DETAIL_SIZES[size] * rootPx
