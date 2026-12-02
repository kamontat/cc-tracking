import { expect, test } from "vitest"

import { th } from "#lib/i18n/th"

// A purchase list is "รายการรูดบัตร" in Thai; the older "ใบรายการซื้อ" is retired.
test("the Thai catalog calls a purchase list รายการรูดบัตร", () => {
	const values = Object.values(th) as string[]
	expect(values.filter((value) => value.includes("ใบรายการซื้อ"))).toEqual([])
	expect(th["purchaseList.title"]).toBe("รายการรูดบัตร")
})
