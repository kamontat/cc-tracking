import { readFile } from "node:fs/promises"
import { expect, test } from "vitest"

const ids = (text: string) => [...text.matchAll(/^- \*\*([A-Z]{2}-\d+)\*\*/gm)].map((m) => m[1])

test("PRD_TH.md lists the same IDs as PRD.md, in the same order", async () => {
	const en = await readFile("PRD.md", "utf8")
	const th = await readFile("PRD_TH.md", "utf8")
	expect(ids(en).length).toBeGreaterThan(0)
	expect(ids(th)).toEqual(ids(en))
})

test("the PRD keeps decisions as list items, not a table Biome pads", async () => {
	for (const file of ["PRD.md", "PRD_TH.md"]) {
		const text = await readFile(file, "utf8")
		expect(text, file).not.toMatch(/^\| (DD|RD|FR|DR|DC|UI|US|BR)-\d+/m)
	}
})
