import type { RuleProgress } from "#lib/domain/annual-fee"

import { afterEach, expect, test } from "vitest"

import { setLocale } from "#lib/i18n/index"
import { ruleWords } from "#lib/ui/fee-words"

afterEach(() => setLocale("en"))

const progress = (rule: RuleProgress["rule"] & { shop?: string }, done: number): RuleProgress => {
	const { shop, ...plain } = rule
	return {
		rule: shop ? { ...plain, shopId: "s1" } : plain,
		count: 0,
		total: 0,
		done,
		met: done >= rule.target,
		...(shop ? { shop } : {}),
	}
}

test("a rule reads its progress, then where and how much each, as given", () => {
	expect(ruleWords(progress({ goal: "times", target: 10 }, 3))).toBe("Used 3 of 10 times")
	expect(ruleWords(progress({ goal: "spend", target: 1_000_000 }, 250_000))).toBe("Spent ฿2,500.00 of ฿10,000.00")
	expect(ruleWords(progress({ goal: "spend", target: 100_000, shop: "Shop A" }, 0))).toBe(
		"Spent ฿0.00 of ฿1,000.00 · at Shop A",
	)
	expect(ruleWords(progress({ goal: "times", target: 5, minEach: 100_000 }, 2))).toBe(
		"Used 2 of 5 times · each ฿1,000.00 or more",
	)
	expect(ruleWords(progress({ goal: "times", target: 10, shop: "Shop B", minEach: 5_000 }, 1))).toBe(
		"Used 1 of 10 times · at Shop B · each ฿50.00 or more",
	)
})

test("in Thai", () => {
	setLocale("th")
	expect(ruleWords(progress({ goal: "times", target: 10, shop: "Shop B", minEach: 5_000 }, 1))).toBe(
		"ใช้ไป 1 จาก 10 ครั้ง · ที่ Shop B · ครั้งละ ฿50.00 ขึ้นไป",
	)
})
