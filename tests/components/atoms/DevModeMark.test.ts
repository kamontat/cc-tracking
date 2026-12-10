import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import DevModeMark from "#components/atoms/DevModeMark.svelte"
import { setLocale } from "#lib/i18n/index"
import { setDeveloperMode } from "#lib/ui/developer-mode.svelte"

/** The header's mark that Developer mode is on, for this visit only. */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const show = () => {
	mounted = mount(DevModeMark, { target: document.body })
	flushSync()
	return () => document.querySelector<HTMLAnchorElement>("[data-testid='dev-mark']")
}

test("shows nothing while Developer mode is off", () => {
	const mark = show()
	expect(mark()).toBeNull()
})

test("shows a link to Settings while on, and goes when turned off", () => {
	const mark = show()
	setDeveloperMode(true)
	flushSync()
	expect(mark()?.textContent).toBe("Dev mode")
	expect(mark()?.getAttribute("href")).toBe("/settings")
	expect(mark()?.getAttribute("title")).toBe("Developer mode is on until the page reloads")
	setDeveloperMode(false)
	flushSync()
	expect(mark()).toBeNull()
})

test("follows a change of language", () => {
	setDeveloperMode(true)
	const mark = show()
	setLocale("th")
	flushSync()
	expect(mark()?.textContent).toBe("โหมดนักพัฒนา")
})
