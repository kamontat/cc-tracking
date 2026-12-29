import { afterEach, expect, test } from "vitest"

import { setLocale } from "#lib/i18n/index"
import { purgedMessage } from "#lib/ui/purge"

afterEach(() => setLocale("en"))

test("names each kind that went, skipping the ones that didn't, with the age", () => {
	setLocale("en")
	expect(purgedMessage({ age: "1y", purchases: 2, payments: 1, lists: 0 })).toBe(
		"Deleted 2 purchases and 1 payment older than 1 year.",
	)
	expect(purgedMessage({ age: "6m", purchases: 0, payments: 41, lists: 12 })).toBe(
		"Deleted 41 payments and 12 purchase lists older than 6 months.",
	)
	expect(purgedMessage({ age: "all", purchases: 1, payments: 2, lists: 1 })).toBe(
		"Deleted 1 purchase, 2 payments and 1 purchase list older than now.",
	)
})

test("Thai joins the kinds in Thai", () => {
	setLocale("th")
	expect(purgedMessage({ age: "1y", purchases: 2, payments: 1, lists: 0 })).toBe(
		"ลบรายการซื้อ 2 รายการ และการชำระ 1 รายการ ที่เก่ากว่า 1 ปีแล้ว",
	)
})
