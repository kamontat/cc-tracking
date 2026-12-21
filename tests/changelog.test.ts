import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { describe, expect, test } from "vitest"

/**
 * The changelog is written for the app's users, with the developer detail in each entry's last
 * section, Technical (`project-changelog`). `CHANGELOG_TH.md` is the same history in Thai (PRD
 * DD-218): About links a Thai reader to it, so an entry written in one file and not the other
 * leaves one reader behind.
 */
const SECTIONS: Record<string, string> = {
	"BREAKING CHANGES": "การเปลี่ยนแปลงที่ต้องรู้",
	Features: "ฟีเจอร์ใหม่",
	Improvements: "การปรับปรุง",
	"Bug fixes": "แก้ไขข้อผิดพลาด",
	Decisions: "การตัดสินใจ",
	Technical: "รายละเอียดทางเทคนิค",
}

const FILES = { en: "CHANGELOG.md", th: "CHANGELOG_TH.md" } as const

const read = (path: string) => readFile(path, "utf8")

/** Each entry's date, in file order. */
const dates = (text: string) => [...text.matchAll(/^## (\d{4}-\d{2}-\d{2}): /gm)].map(([, date]) => date)

/** Each entry, its heading line dropped. */
const entries = (text: string) =>
	text
		.split(/^## /m)
		.slice(1)
		.map((entry) => entry.slice(entry.indexOf("\n") + 1))

/** Each entry's `###` headings, in file order. */
const headings = (entry: string) => [...entry.matchAll(/^### (.+)$/gm)].map(([, heading = ""]) => heading.trim())

/** An entry's text before its Technical section: what a user reads. */
const userPart = (entry: string, technical: string) => entry.split(new RegExp(`^### ${technical}$`, "m"))[0] ?? ""

test("the Thai changelog has every entry, newest first, as the English one does", async () => {
	const [english, thai] = await Promise.all([read(FILES.en), read(FILES.th)])

	expect(dates(english).length).toBeGreaterThan(0)
	expect(dates(thai)).toEqual(dates(english))
})

test("each entry's sections are the fixed ones, in order, and the same in both languages", async () => {
	const [english, thai] = await Promise.all([read(FILES.en), read(FILES.th)])
	const order = Object.keys(SECTIONS)
	const thaiEntries = entries(thai)

	entries(english).forEach((entry, index) => {
		const found = headings(entry)
		expect(
			found.every((heading) => heading in SECTIONS),
			`entry ${index + 1}: ${found}`,
		).toBe(true)
		expect(found, `entry ${index + 1} order`).toEqual([...found].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
		expect(headings(thaiEntries[index] ?? ""), `entry ${index + 1} in Thai`).toEqual(
			found.map((heading) => SECTIONS[heading]),
		)
	})
})

describe.each(Object.entries(FILES))("%s keeps developer detail in Technical", (locale, path) => {
	const technical = locale === "en" ? "Technical" : "รายละเอียดทางเทคนิค"

	test("no PRD ID outside Technical", async () => {
		const leaks = entries(await read(path)).flatMap((entry) =>
			[...userPart(entry, technical).matchAll(/\b(?:DD|RD|FR|DC|UI|CD|NFR)-\d+/g)].map(([id]) => id),
		)
		expect(leaks).toEqual([])
	})

	test("no code name outside Technical", async () => {
		const leaks = entries(await read(path)).flatMap((entry) =>
			[...userPart(entry, technical).matchAll(/`[^`\n]*\b[a-z]+[A-Z]\w*[^`\n]*`/g)].map(([code]) => code),
		)
		expect(leaks).toEqual([])
	})
})

test("each changelog links the other", async () => {
	expect(await read(FILES.en)).toContain("(CHANGELOG_TH.md)")
	expect(await read(FILES.th)).toContain("(CHANGELOG.md)")
})

/** Every image a changelog shows: Markdown `![alt](path)` and HTML `<img src="path">`. */
const images = (text: string) =>
	[...text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)|<img\b[^>]*\bsrc="([^"]+)"/g)].map(([, md, html]) => md ?? html ?? "")

describe.each(Object.entries(FILES))("%s screenshots", (locale, path) => {
	test("every image it shows is in the repo, under docs/changelog/<date>/", async () => {
		for (const image of images(await read(path))) {
			expect(image, image).toMatch(/^docs\/changelog\/\d{4}-\d{2}-\d{2}\/[\w-]+\.png$/)
			expect(existsSync(image), image).toBe(true)
		}
	})

	test("every image is the screenshot in its own language", async () => {
		const other = locale === "en" ? "th" : "en"
		const wrong = images(await read(path)).filter(
			(image) => !image.endsWith(`-${locale}.png`) || image.endsWith(`-${other}.png`),
		)
		expect(wrong).toEqual([])
	})

	test("every image has alt text", async () => {
		const bare = [...(await read(path)).matchAll(/!\[\]\(|<img\b(?![^>]*\balt="[^"]+")[^>]*>/g)].map(([tag]) => tag)
		expect(bare).toEqual([])
	})

	test("every image folds away under the bullet it shows, one per fold", async () => {
		const summary = locale === "en" ? "Screenshot" : "ภาพหน้าจอ"
		const fold = new RegExp(
			`^- [^\\n]*(?:\\n  [^\\n]+)*\\n\\n  <details>\\n  <summary>${summary}</summary>\\n\\n  (!\\[[^\\n]+|<img [^\\n]+)\\n\\n  </details>$`,
			"gm",
		)
		const text = await read(path)
		const folded = [...text.matchAll(fold)].map(([, image = ""]) => images(image)[0])
		expect(folded).toEqual(images(text))
	})
})

/**
 * A heading names the entry's theme, not every change in it, so it stays short: about two lines
 * on GitHub, never a paragraph. Thai vowel and tone marks take no width, so they don't count.
 */
const SUMMARY_MAX = 140

describe.each(Object.entries(FILES))("%s headings", (_locale, path) => {
	test(`each entry's summary is at most ${SUMMARY_MAX} characters`, async () => {
		const long = [...(await read(path)).matchAll(/^## (\d{4}-\d{2}-\d{2}): (.+)$/gm)]
			.map(([, date, summary = ""]) => ({ date, width: summary.replace(/\p{M}/gu, "").length }))
			.filter(({ width }) => width > SUMMARY_MAX)
		expect(long).toEqual([])
	})
})
