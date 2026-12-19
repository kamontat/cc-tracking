// @vitest-environment node
import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Orca (orca.dev) reads orca.yaml from the repository root when it creates a worktree.
// It rejects the whole file on a duplicate key and ignores keys it does not know.
const ACCEPTED = ["scripts", "setupAgentStartupPolicy", "issueCommand", "defaultTabs", "worktree", "environmentRecipes"]

const source = () => readFileSync("orca.yaml", "utf8")
const topLevelKeys = () => [...source().matchAll(/^([A-Za-z]\w*):/gm)].map(([, key]) => key)

describe("orca.yaml", () => {
	it("sits at the repository root", () => {
		expect(existsSync("orca.yaml")).toBe(true)
	})

	it("uses only keys Orca accepts, each once", () => {
		const keys = topLevelKeys()
		for (const key of keys) expect(ACCEPTED, key).toContain(key)
		expect(new Set(keys).size).toBe(keys.length)
	})

	// A new worktree has no node_modules; setup installs the pinned tools, then the locked packages.
	it("installs the mise tools and the pnpm dependencies on setup", () => {
		const text = source()
		expect(text).toMatch(/^scripts:\n {2}setup: \|\n/m)
		expect(text).toContain("mise install")
		expect(text).toContain("pnpm install --frozen-lockfile")
	})

	// Agents run pnpm scripts straight away, so they start only once setup has finished.
	it("starts the agent after setup", () => {
		expect(source()).toMatch(/^setupAgentStartupPolicy: wait-for-setup$/m)
	})

	// Orca opens the agent on its own; the only default tab is the dev server, once setup installed Astro.
	it("opens only a dev server tab that waits for setup", () => {
		const text = source()
		expect(text).toMatch(/^defaultTabs:\n {2}- title: Dev\n {4}command: /m)
		expect(text).not.toMatch(/- title: Agent$/m)
		expect(text).toMatch(/command: until \[ -x node_modules\/\.bin\/astro \];.*pnpm run dev$/m)
	})
})

describe("AGENTS.md", () => {
	it("points agents at orca.yaml", () => {
		expect(readFileSync("AGENTS.md", "utf8")).toContain("orca.yaml")
	})
})
