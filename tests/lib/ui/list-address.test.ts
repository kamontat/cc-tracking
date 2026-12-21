import { expect, test } from "vitest"

import { listPanelAddress, NEW_LIST, newListAddress } from "#lib/ui/list-address"

test("a new list is its panel's builder on the Lists tab, under the reserved `list=new`", () => {
	expect(NEW_LIST).toBe("new")
	expect(newListAddress([])).toBe("/transactions/lists?list=new")
})

test("a new list carries its cards in `cards`, one each, in order", () => {
	expect(newListAddress(["12.3", "7", "k1.2"])).toBe("/transactions/lists?list=new&cards=12.3&cards=7&cards=k1.2")
})

test("every stored list opens in its panel, on the Lists tab", () => {
	expect(listPanelAddress("d1")).toBe("/transactions/lists?list=d1")
	expect(listPanelAddress("s1")).toBe("/transactions/lists?list=s1")
})
