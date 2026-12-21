/**
 * The screen's size in a test (happy-dom). Every test starts on the default wide screen
 * (`tests/setup.ts` puts it back), where the panel molecules draw their desktop frames
 * (`SideBarPanel`, `PopupPanel`); `phone()` narrows it past the 900px breakpoint, so they draw
 * `SheetPanel` instead. happy-dom fires `resize` as it changes, which the molecules follow.
 */
type HappyWindow = { happyDOM?: { setViewport: (size: { width: number; height: number }) => void } }

const set = (width: number, height: number) =>
	(globalThis as unknown as HappyWindow).happyDOM?.setViewport({ width, height })

/** happy-dom's own default screen: wide, past 900px. */
export const desktop = () => set(1024, 768)

/** A phone's screen: under 900px. */
export const phone = () => set(390, 844)
