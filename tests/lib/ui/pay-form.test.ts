import { expect, test } from "vitest"

import { figureParts, payDetail, payFieldError, readyAmount } from "#lib/ui/pay-form"

test("a figure splits only after the baht sign or a comma", () => {
	expect(figureParts(143_903_96)).toEqual(["฿", "143,", "903.96"])
	expect(figureParts(300_00)).toEqual(["฿", "300.00"])
})

test("an amount is ready only above zero on a real date", () => {
	expect(readyAmount("120.5", "2026-10-31")).toBe(120_50)
	expect(readyAmount("0", "2026-10-31")).toBeNull()
	expect(readyAmount("abc", "2026-10-31")).toBeNull()
	expect(readyAmount("100", "2026-02-31")).toBeNull()
	expect(readyAmount("100", "")).toBeNull()
})

test("each field's own check: an amount above zero, a date that exists", () => {
	expect(payFieldError("amount", "120.5", "")).toBeNull()
	expect(payFieldError("amount", "", "2026-10-31")).toBe("quickAdd.error.badAmount")
	expect(payFieldError("amount", "0", "2026-10-31")).toBe("quickAdd.error.badAmount")
	expect(payFieldError("amount", "abc", "2026-10-31")).toBe("quickAdd.error.badAmount")
	expect(payFieldError("date", "abc", "2026-10-31")).toBeNull()
	expect(payFieldError("date", "100", "2026-02-31")).toBe("quickAdd.error.badDate")
	expect(payFieldError("date", "100", "")).toBe("quickAdd.error.badDate")
})

test("the detail carries the note only when it is not blank, trimmed", () => {
	expect(payDetail(100, "2026-10-31", "  ")).toEqual({ amount: 100, date: "2026-10-31" })
	expect(payDetail(100, "2026-10-31", " savings ")).toEqual({ amount: 100, date: "2026-10-31", note: "savings" })
})
