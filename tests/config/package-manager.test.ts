// @vitest-environment node
import { existsSync, globSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

const json = async (path: string) => JSON.parse(await readFile(path, "utf8"))

// The project runs on Node.js with pnpm, as ktemplates/astro does (PRD DD-219).
describe("package manager", () => {
	it("pins pnpm and Node.js through devEngines", async () => {
		const { devEngines } = await json("package.json")
		expect(devEngines.packageManager.name).toBe("pnpm")
		expect(devEngines.runtime.name).toBe("node")
	})

	it("keeps a pnpm lockfile and no Bun files", () => {
		expect(existsSync("pnpm-lock.yaml")).toBe(true)
		expect(existsSync("pnpm-workspace.yaml")).toBe(true)
		for (const file of ["bun.lock", "bun.lockb", "bunfig.toml"]) expect(existsSync(file), file).toBe(false)
	})

	it("runs no script through Bun", async () => {
		const { scripts } = await json("package.json")
		for (const [name, command] of Object.entries(scripts)) expect(command, name).not.toMatch(/\bbunx?\b/)
	})

	it("builds on Cloudflare with pnpm", async () => {
		expect(await readFile("wrangler.jsonc", "utf8")).toContain('"command": "pnpm run build"')
	})

	it("sets up pnpm in every workflow", async () => {
		for (const path of globSync(".github/workflows/*.yml")) {
			const workflow = await readFile(path, "utf8")
			expect(workflow, path).toMatch(/uses: pnpm\/setup@/)
			expect(workflow, path).not.toMatch(/setup-bun|\bbun (install|run)\b/)
		}
	})

	// Node.js runs TypeScript by stripping types only, so `pnpm run mock` needs erasable syntax.
	it("allows only erasable TypeScript syntax", async () => {
		const { compilerOptions } = await json("tsconfig.json")
		expect(compilerOptions.erasableSyntaxOnly).toBe(true)
	})

	it("uses no Bun API in the code or tests", async () => {
		for (const path of globSync("{src,scripts,tests}/**/*.{ts,svelte,astro}")) {
			if (path.endsWith("package-manager.test.ts")) continue
			expect(await readFile(path, "utf8"), path).not.toMatch(/\bBun\.|from "bun"/)
		}
	})
})
