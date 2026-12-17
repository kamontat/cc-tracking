import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"

const skillsDir = join(import.meta.dirname, "..", ".claude", "skills")

const skills = readdirSync(skillsDir, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name)

test.each(skills)("%s is prefixed with project-", (skill) => {
	expect(skill).toMatch(/^project-/)
})

test.each(skills)("%s has a SKILL.md whose name matches its directory", (skill) => {
	const source = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
	expect(source.match(/^---\n(?:.*\n)*?name: (.+)\n/)?.[1]).toBe(skill)
})

// Orca creates each workspace's worktree and branch, and removes it when archived; the skills
// must not make or delete worktrees themselves.
test.each(skills)("%s leaves worktrees to Orca", (skill) => {
	const source = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
	expect(source).not.toMatch(/EnterWorktree|ExitWorktree|git worktree|\.claude\/worktrees/)
})

// `gh` runs plain so the sandbox's `gh *` exclusion matches it; the account comes from
// `gh auth switch --user kamontat`, not a GH_TOKEN prefix.
test.each(skills)("%s runs gh without a GH_TOKEN prefix", (skill) => {
	const source = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
	expect(source).not.toContain("GH_TOKEN=")
})

test.each(["project-shipping", "project-landing", "project-deploy"])(
	"%s switches gh to the personal account",
	(skill) => {
		const source = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
		expect(source).toContain("gh auth switch --user kamontat")
	},
)
