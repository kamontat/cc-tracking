import { flushSync } from "svelte"
import { afterEach, expect, test } from "vitest"

import { RecordPanel } from "#lib/ui/record-panel.svelte"
import { SidePanels } from "#lib/ui/side-panels.svelte"
import { inEffectRoot } from "./effect-root.svelte"
import { fakeHistory } from "./fake-history"

/**
 * One side panel at a time (DD-194): the record panel and the filter panel share one column, so
 * opening one takes the other away, and `open` says whether the column is taken.
 */
let stops: (() => void)[] = []

afterEach(() => {
	for (const stop of stops) stop()
	stops = []
})

const card = (id: string) => ({ kind: "card" as const, id })

const setup = (start = "/cards", answer = true) => {
	const history = fakeHistory(start)
	let asked = 0
	const panel = new RecordPanel({
		address: history.bar,
		path: "/cards",
		kinds: ["card"],
		ask: () => {
			asked++
			return answer
		},
	})
	stops.push(panel.start())
	const { value: side, stop } = inEffectRoot(() => new SidePanels(panel))
	stops.push(stop)
	flushSync()
	return { history, panel, side, asked: () => asked }
}

test("starts with neither panel, and the column free", () => {
	const { side } = setup()
	expect(side.filter).toBe(false)
	expect(side.open).toBe(false)
})

test("openFilter shows the filter and takes the column; closeFilter frees it", () => {
	const { side, panel } = setup()
	side.openFilter()
	flushSync()
	expect(side.filter).toBe(true)
	expect(side.open).toBe(true)
	expect(panel.open).toBe(false)
	side.closeFilter()
	flushSync()
	expect(side.filter).toBe(false)
	expect(side.open).toBe(false)
	expect(panel.open).toBe(false)
})

test("a record takes the column while it shows", () => {
	const { side, panel } = setup()
	panel.show(card("12.3"))
	flushSync()
	expect(side.open).toBe(true)
	expect(side.filter).toBe(false)
})

test("opening the filter closes an open record, stepping back over its entry, then shows the filter", () => {
	const { side, panel, history } = setup()
	panel.show(card("12.3"))
	flushSync()
	side.openFilter()
	flushSync()
	expect(history.calls.at(-1)).toBe("go -1")
	expect(panel.open).toBe(false)
	expect(side.filter).toBe(true)
	expect(side.open).toBe(true)
})

test("the filter never shows on top of a record, even while it is asked for", () => {
	const { side, panel } = setup()
	side.openFilter()
	flushSync()
	panel.show(card("7"))
	flushSync()
	expect(panel.open).toBe(true)
	expect(side.filter).toBe(false)
})

test("opening a record drops the filter: once the record closes, the filter does not come back", () => {
	const { side, panel } = setup()
	side.openFilter()
	flushSync()
	panel.show(card("7"))
	flushSync()
	panel.close()
	flushSync()
	expect(panel.open).toBe(false)
	expect(side.filter).toBe(false)
	expect(side.open).toBe(false)
})

test("a blank form drops the filter too", () => {
	const { side, panel } = setup()
	side.openFilter()
	flushSync()
	panel.blank("card")
	flushSync()
	expect(panel.open).toBe(true)
	expect(side.filter).toBe(false)
	panel.close()
	flushSync()
	expect(side.filter).toBe(false)
	expect(side.open).toBe(false)
})

test("closing the filter leaves the record closed", () => {
	const { side, panel, history } = setup()
	panel.show(card("12.3"))
	flushSync()
	side.openFilter()
	flushSync()
	const calls = history.calls.length
	side.closeFilter()
	flushSync()
	expect(panel.open).toBe(false)
	expect(side.open).toBe(false)
	// Closing the filter writes nothing to the address.
	expect(history.calls).toHaveLength(calls)
})

test("closing the record leaves the filter closed", () => {
	const { side, panel } = setup()
	panel.show(card("12.3"))
	flushSync()
	panel.close()
	flushSync()
	expect(side.filter).toBe(false)
	expect(side.open).toBe(false)
})

test("a changed form the reader keeps stays open, and the filter does not open", () => {
	const { side, panel, asked } = setup("/cards", false)
	panel.show(card("12.3"))
	panel.openForm({ name: "edit" })
	panel.touch()
	flushSync()
	side.openFilter()
	flushSync()
	expect(asked()).toBe(1)
	expect(panel.open).toBe(true)
	expect(panel.view?.form?.name).toBe("edit")
	expect(side.filter).toBe(false)
	// The record still holds the column alone.
	expect(side.open).toBe(true)
})

test("a changed form the reader lets go closes, and the filter shows", () => {
	const { side, panel, asked } = setup("/cards", true)
	panel.show(card("12.3"))
	panel.openForm({ name: "edit" })
	panel.touch()
	flushSync()
	side.openFilter()
	flushSync()
	expect(asked()).toBe(1)
	expect(panel.open).toBe(false)
	expect(side.filter).toBe(true)
})

test("a record opened from a pasted address does not count as the reader opening one", () => {
	const { side, panel } = setup("/cards?card=12.3")
	expect(panel.open).toBe(true)
	side.openFilter()
	flushSync()
	expect(panel.open).toBe(false)
	expect(side.filter).toBe(true)
})

test("the browser's Forward back onto a record's entry drops the filter in its favour", () => {
	const { side, panel, history } = setup()
	panel.show(card("12.3"))
	flushSync()
	side.openFilter()
	flushSync()
	expect(side.filter).toBe(true)
	history.userForward()
	flushSync()
	expect(panel.record).toEqual(card("12.3"))
	expect(side.filter).toBe(false)
	// Back off it again: the filter stays dropped, the column free.
	history.userBack()
	flushSync()
	expect(panel.open).toBe(false)
	expect(side.filter).toBe(false)
	expect(side.open).toBe(false)
})

test("toggleFilter: the same control again closes the filter; another tab's keeps it open", () => {
	const { side } = setup()
	side.toggleFilter(true)
	expect(side.filter).toBe(true)
	side.toggleFilter(false)
	expect(side.filter).toBe(true)
	side.toggleFilter(true)
	expect(side.filter).toBe(false)
})
