import type { Component } from "svelte"

import { flushSync, mount, unmount } from "svelte"

/** Mounts one component in a `.page` for a dashboard test; `clear` takes it down again. */
let mounted: ReturnType<typeof mount> | undefined

export function show<P extends Record<string, unknown>>(component: Component<P>, props: P): HTMLElement {
	clear()
	const target = document.createElement("div")
	target.className = "page"
	document.body.append(target)
	mounted = mount(component, { target, props })
	flushSync()
	return target
}

export function clear(): void {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
}

export const text = (el: Element | null | undefined): string => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""
