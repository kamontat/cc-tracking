import type { Card } from "#lib/domain/types"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, expect, test } from "vitest"

import TrendsPage from "#components/organisms/TrendsPage.svelte"
import { setLocale } from "#lib/i18n/index"
import { InMemoryRepository, type Repository } from "#lib/storage/repository"
import { fakeHistory } from "../../lib/ui/fake-history"
import { saveLocations } from "./list-support"

/**
 * Transactions' _Trends_ tab (`/transactions/trends`, DD-232): the glance and two charts, month by
 * month; a month opens its cards in the panel (`?period=`), a card its own panel a step deeper. The
 * view is kept in the address (`q`, `f.locations`, `f.owners`, `f.range`, `f.shows`).
 */
let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const settle = async (rounds = 20) => {
	for (let i = 0; i < rounds; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const $ = <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector)
const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""

const card = (id: string, extra: Partial<Card> = {}): Card => ({
	id,
	name: `Card ${id}`,
	last4: "1234",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 25, dueOffsetDays: 20 },
	archived: false,
	limitGroupId: "g1",
	...extra,
})

// Today is 12 Dec 2026.
const seed = async (repo: Repository) => {
	await repo.saveLimitGroup({ id: "g1", name: "G1", limit: 100_000_00, owner: "KC" })
	await repo.saveLimitGroup({ id: "g2", name: "G2", limit: 100_000_00, owner: "NT" })
	for (const c of [card("7"), card("21", { limitGroupId: "g2" })]) await repo.saveCard(c)
	await saveLocations(repo, ["krabi"])
	await repo.savePurchase({ id: "p1", cardId: "7", date: "2026-10-10", amount: 1_000_00, note: "" })
	await repo.savePurchase({ id: "p2", cardId: "21", date: "2026-11-02", amount: 500_00, note: "" })
	await repo.saveCardPayment({ id: "m1", cardId: "7", date: "2026-11-14", amount: 600_00, status: "paid" })
	await repo.saveCardPayment({ id: "m2", cardId: "7", date: "2026-12-20", amount: 400_00, status: "planned" })
}

const open = async (search = "", store?: Repository) => {
	const repo = store ?? new InMemoryRepository()
	if (!store) await seed(repo)
	const history = fakeHistory(`/transactions/trends${search}`)
	const target = document.createElement("main")
	target.className = "page"
	document.body.append(target)
	mounted = mount(TrendsPage, {
		target,
		props: {
			open: async () => ({ ok: true as const, repo }),
			clock: () => new Date("2026-12-12T03:00:00Z"),
			address: history.bar,
			newId: () => "id-1",
		},
	})
	await settle()
	return { repo, history }
}

const figure = (name: string) => text($(`[data-testid="trends-glance"] [data-field="${name}"] b`))

test("sums the last 12 months in the glance", async () => {
	await open()
	expect(text($('[data-testid="trends-glance"] h2'))).toBe("Last 12 months")
	expect(figure("purchases")).toBe("฿1,500.00")
	expect(figure("payments")).toBe("฿600.00")
	expect(figure("net")).toBe("+฿900.00")
	expect(figure("owed")).toBe("฿900.00")
	expect($$('[data-testid="trends-flow"] button.trend__col')).toHaveLength(12)
	expect($$('[data-testid="trends-owed"] button.trend__col')).toHaveLength(12)
})

test("a month opens its cards in the panel, and a card opens a step deeper", async () => {
	const { history } = await open()
	await (async () => {
		$<HTMLButtonElement>('[data-testid="trends-flow"] button[data-period="2026-11"]')?.click()
		await settle()
	})()
	expect(history.now()).toBe("/transactions/trends?period=2026-11")
	expect(text($(".detail-panel h2, [role='dialog'] h2"))).toContain("November 2026")
	const rows = $$(".row-panel [data-card]")
	expect(rows.map((r) => r.dataset["card"])).toEqual(["21", "7"])
	expect(text(rows[1])).toContain("owes ฿400.00")
	expect($<HTMLAnchorElement>('a[href^="/transactions?"]')?.getAttribute("href")).toBe(
		"/transactions?f.range=custom&f.from=2026-11-01&f.to=2026-11-30",
	)
	rows[1]?.click()
	await settle()
	expect(history.now()).toBe("/transactions/trends?card=7")
})

test("the filter is read from the address and written back in place", async () => {
	const { history } = await open("?f.range=3&f.owners=NT&f.shows=purchase")
	expect(text($('[data-testid="trends-glance"] h2'))).toBe("Last 3 months")
	expect(figure("purchases")).toBe("฿500.00")
	expect($('[data-testid="trends-glance"] [data-field="payments"]')).toBeNull()
	expect($$('[data-testid="trends-flow"] i[data-series="payment"]')).toHaveLength(0)
	const chip = $$("button").find((b) => text(b).includes("No payments"))
	chip?.click()
	await settle()
	expect(history.now()).toBe("/transactions/trends?f.owners=NT&f.range=3")
})

test("says so when nothing has been bought or paid", async () => {
	const repo = new InMemoryRepository()
	await repo.saveLimitGroup({ id: "g1", name: "G1", limit: 100_000_00, owner: "KC" })
	await repo.saveCard(card("7"))
	await open("", repo)
	expect(text($(".empty"))).toBe("No purchases or payments yet.")
})
