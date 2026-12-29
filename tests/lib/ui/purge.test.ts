import { afterEach, expect, test } from "vitest"

import { setLocale } from "#lib/i18n/index"
import { purgedMessage } from "#lib/ui/purge"

afterEach(() => setLocale("en"))

test("names each kind that went, skipping the ones that didn't, with the day they were before", () => {
	setLocale("en")
	expect(purgedMessage({ before: "2025-12-29", purchases: 2, payments: 1, lists: 0 })).toBe(
		"Deleted 2 purchases and 1 payment from before 29 Dec 2025.",
	)
	expect(purgedMessage({ before: "2026-06-29", purchases: 0, payments: 41, lists: 12 })).toBe(
		"Deleted 41 payments and 12 purchase lists from before 29 Jun 2026.",
	)
})

test("at any date, says no day", () => {
	setLocale("en")
	expect(purgedMessage({ before: null, purchases: 1, payments: 2, lists: 1 })).toBe(
		"Deleted 1 purchase, 2 payments and 1 purchase list.",
	)
})

test("Thai joins the kinds in Thai", () => {
	setLocale("th")
	expect(purgedMessage({ before: "2025-12-29", purchases: 2, payments: 1, lists: 0 })).toBe(
		"ลบรายการซื้อ 2 รายการ และการชำระ 1 รายการ ก่อนวันที่ 29 ธ.ค. 2025 แล้ว",
	)
})
