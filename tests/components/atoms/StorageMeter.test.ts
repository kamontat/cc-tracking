import { mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import StorageMeter from "#components/atoms/StorageMeter.svelte"

/** How full browser storage is: a bar with its share, read out as a meter. */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
})

const show = (props: Record<string, unknown>) => {
	if (mounted) unmount(mounted)
	document.body.innerHTML = ""
	mounted = mount(StorageMeter, { target: document.body, props: props as never })
	return document.body.querySelector<HTMLElement>(".storage-meter")
}

test("is a picture of its share, labelled for screen readers", () => {
	const meter = show({ share: 42.4, level: "within", label: "42% used" })
	expect(meter?.getAttribute("role")).toBe("img")
	expect(meter?.getAttribute("data-share")).toBe("42.4")
	expect(meter?.getAttribute("aria-label")).toBe("42% used")
	expect(meter?.getAttribute("data-level")).toBe("within")
	expect(meter?.querySelector("span")?.style.inlineSize).toBe("42.4%")
})

test("a share too small to see still shows a sliver; none shows no fill", () => {
	expect(show({ share: 0.01, level: "within", label: "" })?.querySelector("span")?.style.inlineSize).toBe("1%")
	expect(show({ share: 0, level: "within", label: "" })?.querySelector("span")?.style.inlineSize).toBe("0%")
})

test("warns from 80% and past the estimate", () => {
	expect(show({ share: 90, level: "high", label: "" })?.getAttribute("data-level")).toBe("high")
	expect(show({ share: 100, level: "over", label: "" })?.getAttribute("data-level")).toBe("over")
})
