import { glob, readFile } from "node:fs/promises"
import { expect, test } from "vitest"

import { GROUP_COLORS } from "#lib/domain/group-color"

const read = (path: string) => readFile(`src/styles/${path}`, "utf8")

test("app.css inks each of the twelve colours from its tokens", async () => {
	const app = await read("./app.css")
	for (const name of GROUP_COLORS) {
		expect(app).toContain(`[data-g="${name}"]`)
		expect(app).toContain(`--g-bg: var(--cc-group-${name})`)
		expect(app).toContain(`--g-fg: var(--cc-group-${name}-text)`)
		expect(app).toContain(`--g-soft: var(--cc-group-${name}-soft)`)
	}
})

test("no stylesheet still names the four old group colours or a numbered data-g", async () => {
	const root = "src/"
	for await (const file of glob("**/*.{ts,css,svelte,astro}", { cwd: root })) {
		if (file.endsWith(".test.ts")) continue
		const body = await readFile(`${root}${file}`, "utf8")
		expect(body, file).not.toMatch(/--cc-group-[1-4]\b/)
		expect(body, file).not.toMatch(/data-g="[1-4]"/)
	}
})
