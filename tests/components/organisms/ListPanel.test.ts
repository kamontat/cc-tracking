import type { Card, PurchaseList } from "#lib/domain/types"
import type { ShareApi, ShareTable } from "#lib/ui/list-share"

import { flushSync, mount, unmount } from "svelte"
import { afterEach, describe, expect, test } from "vitest"

import ListPanel from "#components/organisms/ListPanel.svelte"
import { setLocale } from "#lib/i18n/index"
import { InMemoryRepository } from "#lib/storage/repository"
import { seedLocations } from "#lib/storage/seed-locations"
import { setDeveloperMode } from "#lib/ui/developer-mode.svelte"
import { shareTable, shareText } from "#lib/ui/list-share"
import { RecordPanel } from "#lib/ui/record-panel.svelte"
import { fakeHistory } from "../../lib/ui/fake-history"

/**
 * The list panel (RD-23, RD-26): a purchase list's status, date, lines and total, each line
 * opening its card's panel a step deeper, and the actions its status allows: _Continue_ for a
 * draft and _Record reply_ for a waiting list (to the edit page), _Merge_, a draft's _Delete_ and
 * a waiting list's two-step _Confirm_.
 */
let mounted: ReturnType<typeof mount> | undefined
let stop: (() => void) | undefined

afterEach(() => {
	if (mounted) unmount(mounted)
	mounted = undefined
	stop?.()
	stop = undefined
	document.body.innerHTML = ""
	setLocale("en")
})

const settle = async (rounds = 20) => {
	for (let i = 0; i < rounds; i++) {
		await new Promise<void>((resolve) => setTimeout(resolve, 0))
		flushSync()
	}
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim() ?? ""
const $ = <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector)
const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]

const card = (id: string, name: string): Card => ({
	id,
	name,
	last4: "4821",
	location: "krabi",
	cycle: { kind: "offset", closeDay: 18, dueOffsetDays: 15 },
	archived: false,
	limitGroupId: "g1",
})

const DRAFT: PurchaseList = {
	id: "d1",
	date: "2026-10-31",
	status: "draft",
	lines: [
		{ cardId: "7", amount: 1_000_00, note: "toner" },
		{ cardId: "12.3", amount: 0 },
	],
}

const WAITING: PurchaseList = {
	id: "w1",
	date: "2026-10-30",
	status: "sent",
	sentAt: "2026-10-30T05:00:00Z",
	lines: [{ cardId: "7", amount: 200_00 }],
}

const SAVED: PurchaseList = {
	id: "s1",
	date: "2026-10-29",
	status: "saved",
	movedTo: "d1",
	lines: [
		{ cardId: "7", amount: 100_00, made: true, actual: 90_00 },
		{ cardId: "12.3", amount: 200_00, made: false },
	],
}

const stocked = async (lists: PurchaseList[] = [DRAFT, WAITING, SAVED]) => {
	const repo = new InMemoryRepository()
	await seedLocations(repo, { getItem: () => null, setItem: () => {} })
	await repo.saveLimitGroup({ id: "g1", name: "Pool", limit: 100_000_00 })
	await repo.saveCard(card("7", "KTC Visa"))
	await repo.saveCard(card("12.3", "KBank Visa"))
	for (const list of lists) await repo.savePurchaseList(list)
	return repo
}

type ShareCalls = { copy: string[]; saveImage: [ShareTable, string][] }

const recordingShare = (calls: ShareCalls): ShareApi => ({
	copy: async (text) => {
		calls.copy.push(text)
	},
	saveImage: async (table, filename) => {
		calls.saveImage.push([table, filename])
		return "saved"
	},
})

const show = async (repo: InMemoryRepository, start: string, share?: ShareApi) => {
	const calls: ShareCalls = { copy: [], saveImage: [] }
	const history = fakeHistory(start)
	const panel = new RecordPanel({ address: history.bar, path: "/transactions/lists", kinds: ["card", "list"] })
	stop = panel.start()
	let changes = 0
	mounted = mount(ListPanel, {
		target: document.body,
		props: {
			panel,
			open: async () => ({ ok: true as const, repo }),
			clock: () => new Date("2026-10-31T03:00:00Z"),
			onchange: () => {
				changes++
			},
			newId: () => "copy1",
			share: share ?? recordingShare(calls),
		},
	})
	await settle()
	return { history, panel, changes: () => changes, calls }
}

const press = async (selector: string) => {
	const target = $(selector)
	if (!target) throw new Error(`no ${selector}`)
	target.click()
	await settle()
}

const title = () => text($(".detail-panel__head h2"))
const detail = () => text($(".detail-panel__head .detail-panel__detail"))
const actions = () => $$(".list-actions > *").map((el) => el.getAttribute("data-action"))
const menu = () => $$(".more-menu button").map((el) => el.getAttribute("data-action"))
const openMenu = () => press(".detail-panel__head .more")

test("nothing opens without a list in the address, nor over another kind", async () => {
	await show(await stocked(), "/transactions/lists")
	expect($(".detail-panel")).toBeNull()
	await show(await stocked(), "/transactions/lists?card=7")
	expect($(".detail-panel")).toBeNull()
})

test("a list's panel opens wide, as a list holds more than a record (DD-245)", async () => {
	await show(await stocked(), "/transactions/lists?list=d1")
	expect(document.documentElement.style.getPropertyValue("--cc-detail-panel")).toBe("var(--cc-detail-panel-lg)")
})

test("a draft: its date, status and cards in the head; its lines and total; Edit, and ⋯ with Duplicate and Delete", async () => {
	await show(await stocked(), "/transactions/lists?list=d1")
	expect(title()).toBe("List for Sat, 31 Oct 2026")
	expect(detail()).toBe("Draft · 2 cards")
	const lines = $$(".list-lines [data-card]")
	expect(lines.map((el) => el.getAttribute("data-card"))).toEqual(["7", "12.3"])
	expect(lines[0]?.localName).toBe("button")
	expect(text(lines[0]?.querySelector(".card-label__fit"))).toBe("7) KTC Visa")
	expect(text(lines[0]?.querySelector(".card-label__holder"))).toBe("KC")
	expect(text(lines[0]?.querySelector(".mini"))).toBe("4821")
	expect(text(lines[0])).toContain("toner")
	expect(text(lines[0])).toContain("฿1,000.00")
	expect(text(lines[1])).toContain("No amount yet")
	expect(text($(".list-total"))).toBe("Total ฿1,000.00")
	// Editing leads; marking it sent, which moves it on, is the quiet one (DD-228).
	expect(actions()).toEqual(["edit", "send-list"])
	expect($('[data-action="send-list"]')?.getAttribute("data-variant")).toBe("quiet")
	const go = $('[data-action="edit"]')
	expect(go?.localName).toBe("button")
	expect(text(go)).toBe("Edit list")
	expect(go?.hasAttribute("data-variant")).toBe(false)
	await openMenu()
	expect(menu()).toEqual(["duplicate", "delete-draft"])
	expect($('.more-menu [data-action="delete-draft"]')?.getAttribute("data-variant")).toBe("danger")
})

describe("sharing a draft", () => {
	const shared = () =>
		shareTable({ date: "2026-10-31", lines: [{ cardId: "7", amount: 1_000_00, note: "toner" }] }, [
			card("7", "KTC Visa"),
			card("12.3", "KBank Visa"),
		])

	test("Copy text copies the list as it would be sent, without the orders with no amount", async () => {
		const repo = await stocked()
		const { calls } = await show(repo, "/transactions/lists?list=d1")
		const copy = $('.list-share [data-action="copy"]')
		expect(text(copy)).toBe("Copy text")
		expect(copy?.getAttribute("data-variant")).toBe("quiet")
		// Above Mark as sent and Edit.
		const below = $(".list-actions")
		expect(below && $(".list-share")?.compareDocumentPosition(below)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
		// One block with the next step, the share row ruled off above it (its status inside).
		expect($(".list-share-block")?.parentElement).toBe(below?.parentElement)
		expect($(".list-share-block")?.parentElement?.classList.contains("list-next")).toBe(true)
		expect($(".list-share-block .list-share-status")).not.toBeNull()
		await press('.list-share [data-action="copy"]')
		expect(calls.copy).toEqual([shareText(shared())])
		expect(text($(".list-share-status"))).toBe("Copied. Paste it into the chat with the spender.")
	})

	test("Save image saves it named by its date", async () => {
		const { calls } = await show(await stocked(), "/transactions/lists?list=d1")
		await press('.list-share [data-action="save-image"]')
		expect(calls.saveImage).toEqual([[shared(), "purchase-list-2026-10-31.png"]])
		expect(text($(".list-share-status"))).toBe("Image saved. Send it in the chat with the spender.")
	})

	test("a failed copy says so", async () => {
		await show(await stocked(), "/transactions/lists?list=d1", { copy: () => Promise.reject(new Error("no")) })
		await press('.list-share [data-action="copy"]')
		expect(text($(".list-share-status"))).toBe("Could not copy the text.")
		expect($(".list-share-status")?.hasAttribute("data-failed")).toBe(true)
	})

	test("offered only when the browser can", async () => {
		await show(await stocked(), "/transactions/lists?list=d1", {})
		expect($(".list-share")).toBeNull()
	})

	test("off with no amount", async () => {
		await show(await stocked([{ ...DRAFT, lines: [{ cardId: "7", amount: 0 }] }]), "/transactions/lists?list=d1")
		expect($<HTMLButtonElement>('.list-share [data-action="copy"]')?.disabled).toBe(true)
		expect($<HTMLButtonElement>('.list-share [data-action="save-image"]')?.disabled).toBe(true)
	})

	test("not on a waiting list", async () => {
		await show(await stocked(), "/transactions/lists?list=w1")
		expect($(".list-share")).toBeNull()
	})
})

describe("Mark as sent on a draft", () => {
	test("asks once more, then sends it as it is, dropping blank orders, and the panel shows it waiting", async () => {
		const repo = await stocked()
		const { changes } = await show(repo, "/transactions/lists?list=d1")
		await press('[data-action="send-list"]')
		expect(text($(".ask-banner"))).toBe(
			"Sent it to the spender already? Mark it sent only after sending: it then holds room on its cards until you record the reply.",
		)
		// The question is a warning banner over its buttons, read before them; nothing else is
		// offered while it asks.
		const banner = $(".ask-banner")
		expect(banner?.getAttribute("role")).toBe("alert")
		expect(banner?.querySelector("svg")).not.toBeNull()
		expect(banner?.nextElementSibling?.classList.contains("list-actions")).toBe(true)
		expect(actions()).toEqual([null])
		expect(document.activeElement).toBe($('[data-action="confirm-send"]'))
		await press('[data-action="cancel-send"]')
		expect($(".send-ask")).toBeNull()
		expect($(".ask-banner")).toBeNull()
		expect(document.activeElement).toBe($('[data-action="send-list"]'))

		await press('[data-action="send-list"]')
		await press('[data-action="confirm-send"]')
		const sent = (await repo.listPurchaseLists()).find((l) => l.id === "d1")
		expect(sent).toMatchObject({ status: "sent", sentAt: "2026-10-31T03:00:00.000Z" })
		expect(sent?.lines).toEqual([{ cardId: "7", amount: 1_000_00, note: "toner" }])
		expect(changes()).toBe(1)
		expect(detail()).toBe("Waiting for the spender · 1 card")
		expect(actions()).toContain("record-reply")
	})

	test("with no amount on it, the button is off and says why", async () => {
		await show(await stocked([{ ...DRAFT, lines: [{ cardId: "7", amount: 0 }] }]), "/transactions/lists?list=d1")
		expect($<HTMLButtonElement>('[data-action="send-list"]')?.disabled).toBe(true)
		expect(text($(".send-hint"))).toBe("Add an amount with Edit list to mark it sent.")
	})

	test("when a list already waits on its day, asks to merge or keep separate", async () => {
		const sameDay = { ...WAITING, date: "2026-10-31" as const }
		const repo = await stocked([DRAFT, sameDay])
		const { history } = await show(repo, "/transactions/lists?list=d1")
		await press('[data-action="send-list"]')
		expect(text($(".ask-banner"))).toBe(
			"A list for 31 Oct 2026 is already waiting for the spender. Add these orders to it?",
		)
		expect(document.activeElement).toBe($('.send-ask [data-action="merge-send"]'))
		await press('.send-ask [data-action="merge-send"]')
		const stored = await repo.listPurchaseLists()
		expect(stored.map((l) => l.id)).toEqual(["w1"])
		expect(stored[0]?.lines).toHaveLength(2)
		expect(history.now()).toBe("/transactions/lists?list=w1")
	})

	test("keep separate sends the draft on its own", async () => {
		const sameDay = { ...WAITING, date: "2026-10-31" as const }
		const repo = await stocked([DRAFT, sameDay])
		await show(repo, "/transactions/lists?list=d1")
		await press('[data-action="send-list"]')
		await press('.send-ask [data-action="keep-separate"]')
		expect((await repo.listPurchaseLists()).map((l) => [l.id, l.status]).sort()).toEqual([
			["d1", "sent"],
			["w1", "sent"],
		])
	})
})

test("a waiting list offers Record reply (primary) and a two-step All bought (quiet)", async () => {
	const repo = await stocked()
	const { changes } = await show(repo, "/transactions/lists?list=w1")
	expect(detail()).toBe("Waiting for the spender · 1 card")
	expect(actions()).toEqual(["record-reply", "confirm-list"])
	expect($('[data-action="confirm-list"]')?.getAttribute("data-variant")).toBe("quiet")
	const modify = $('[data-action="record-reply"]')
	expect(modify?.localName).toBe("button")
	expect(modify?.textContent?.trim()).toBe("Record reply")
	expect(modify?.hasAttribute("data-variant")).toBe(false)
	expect(text($('[data-action="confirm-list"]'))).toBe("All bought")
	// While it asks, only its Save and Cancel show, the question under them.
	await press('[data-action="confirm-list"]')
	expect(actions()).toEqual([null])
	expect($('[data-action="record-reply"]')).toBeNull()
	expect(text($('[data-action="save-list"]'))).toBe("Save 1 purchase")
	expect(text($(".ask-banner"))).toBe(
		"Save it as bought? It becomes a purchase on its card, and the list can't go back to waiting.",
	)
	expect($(".ask-banner")?.getAttribute("role")).toBe("alert")
	expect($(".ask-banner")?.nextElementSibling?.classList.contains("list-actions")).toBe(true)
	await press('[data-action="cancel-confirm"]')
	expect(actions()).toEqual(["record-reply", "confirm-list"])
	expect($(".ask-banner")).toBeNull()
	await openMenu()
	expect(menu()).toEqual(["duplicate", "to-draft", "cancel-list"])
	await openMenu()
	await press('[data-action="confirm-list"]')
	expect((await repo.listPurchaseLists()).find((l) => l.id === "w1")?.status).toBe("sent")
	await press('[data-action="save-list"]')
	expect((await repo.listPurchaseLists()).find((l) => l.id === "w1")?.status).toBe("saved")
	expect(changes()).toBe(1)
	// The panel stays on the list, saved now.
	expect(detail()).toBe("Saved · 1 card")
	expect(actions()).toEqual([])
	await openMenu()
	expect(menu()).toEqual(["duplicate"])
})

test("a saved list: what was bought, and the unmade lines marked Moved, with no link to the draft", async () => {
	await show(await stocked(), "/transactions/lists?list=s1")
	expect(detail()).toBe("Saved · 2 cards")
	const lines = $$(".list-lines [data-card]")
	expect(text(lines[0])).toContain("฿90.00")
	expect(text(lines[0])).toContain("was ฿100.00")
	expect(text(lines[1])).toContain("Moved")
	expect(text(lines[1])).not.toContain("Not made")
	expect(text($(".list-total"))).toBe("Total ฿90.00")
	expect(text($('[data-tone="ok"]'))).toContain("Saved 1 purchase, ฿90.00")
	expect(actions()).toEqual([])
	expect($('[data-action="open-draft"]')).toBeNull()
	expect(text($(".list-detail"))).not.toContain("moved to a draft")
})

test("a saved list whose unmade lines stayed says Not made", async () => {
	const { movedTo: _, ...stayed } = SAVED
	await show(await stocked([stayed]), "/transactions/lists?list=s1")
	expect(text($$(".list-lines [data-card]")[1])).toContain("Not made")
})

describe("a saved list linked to its purchases", () => {
	const LINKED: PurchaseList = {
		id: "s2",
		date: "2026-10-29",
		status: "saved",
		lines: [
			{ cardId: "7", amount: 100_00, made: true, purchaseId: "s2-0" },
			{ cardId: "12.3", amount: 200_00, made: true, purchaseId: "s2-1", actual: 210_00 },
			{ cardId: "7", amount: 50_00, made: false },
		],
	}
	const linked = async (developerMode: boolean) => {
		const repo = await stocked([LINKED])
		await repo.savePurchase({ id: "s2-0", cardId: "7", date: "2026-10-30", amount: 95_00, note: "fuel", listId: "s2" })
		if (developerMode) setDeveloperMode(true)
		return repo
	}

	test("reads each line through its purchase: an edit shows, a deleted one says what it cost", async () => {
		await show(await linked(false), "/transactions/lists?list=s2")
		const lines = $$(".list-lines [data-card]")
		expect(text(lines[0])).toContain("฿95.00")
		expect(text(lines[0])).toContain("fuel")
		expect(text(lines[0])).toContain("bought Fri, 30 Oct")
		expect(text(lines[1])).toContain("Deleted · was ฿210.00")
		expect(text($(".list-total"))).toBe("Total ฿95.00")
		expect(text($('[data-tone="ok"]'))).toContain("Saved 1 purchase, ฿95.00")
	})

	test("is locked: no Delete list in ⋯, and each line still just opens its card", async () => {
		await show(await linked(false), "/transactions/lists?list=s2")
		await openMenu()
		expect(menu()).toEqual(["duplicate"])
		expect($('.list-lines [data-action="delete"]')).toBeNull()
		expect($(".list-lines button.set-row[data-card]")).not.toBeNull()
	})

	test("in developer mode, Delete list asks with its count, then deletes the list and its purchases", async () => {
		const repo = await linked(true)
		const { changes } = await show(repo, "/transactions/lists?list=s2")
		await openMenu()
		await press('.more-menu [data-action="delete-list"]')
		expect(text($(".more-menu .ask"))).toBe("Delete this list and its purchase (฿95.00)? It can't be undone.")
		await press('.more-menu [data-action="confirm"]')
		expect(await repo.listPurchaseLists()).toEqual([])
		expect(await repo.listPurchases("7")).toEqual([])
		expect(changes()).toBe(1)
		expect($(".detail-panel")).toBeNull()
	})

	test("in developer mode, a line opens in place to Open card, Edit and a two-step Delete", async () => {
		const repo = await linked(true)
		const { history } = await show(repo, "/transactions/lists?list=s2")
		const head = $<HTMLButtonElement>('.list-lines [data-row="line:s2:0"] button.a-hit')
		expect(head?.getAttribute("aria-expanded")).toBe("false")
		head?.click()
		await settle()
		const row = $('.list-lines [data-row="line:s2:0"]')
		expect(row?.querySelector('[data-action="open-card"]')).not.toBeNull()
		expect(text(row?.querySelector('[data-action="edit-purchase"]'))).toBe("Edit")
		setLocale("th")
		await settle()
		expect(text(row?.querySelector('[data-action="edit-purchase"]'))).toBe("แก้ไข")
		setLocale("en")
		await settle()
		// A deleted line has nothing left to edit or delete.
		$<HTMLButtonElement>('.list-lines [data-row="line:s2:1"] button.a-hit')?.click()
		await settle()
		const gone = $('.list-lines [data-row="line:s2:1"]')
		expect(gone?.querySelector('[data-action="edit-purchase"]')).toBeNull()
		expect(gone?.querySelector('[data-action="delete"]')).toBeNull()

		$<HTMLButtonElement>('.list-lines [data-row="line:s2:0"] button.a-hit')?.click()
		await settle()
		await press('.list-lines [data-row="line:s2:0"] [data-action="delete"]')
		// While Delete asks, only Delete and Cancel show.
		const asking = $('.list-lines [data-row="line:s2:0"]')
		expect(
			[...(asking?.querySelectorAll(".a-details button") ?? [])].map((b) => b.getAttribute("data-action")),
		).toEqual(["confirm-delete", "cancel-delete"])
		await press('.list-lines [data-row="line:s2:0"] [data-action="confirm-delete"]')
		expect(await repo.listPurchases("7")).toEqual([])
		expect((await repo.listPurchaseLists())[0]?.lines[0]?.actual).toBe(95_00)
		const deleted = text($('.list-lines [data-row="line:s2:0"] .a-hit'))
		expect(deleted).toContain("was ฿95.00")
		expect(deleted).toContain("Deleted")
		expect(deleted).not.toContain("Deleted · was")

		await press('.list-lines [data-row="line:s2:1"] [data-action="open-card"]')
		expect(history.now()).toBe("/transactions/lists?card=12.3")
	})

	test("Merge joins a same-day saved list only in developer mode, its purchases following", async () => {
		const other: PurchaseList = {
			id: "s3",
			date: "2026-10-29",
			status: "saved",
			lines: [{ cardId: "12.3", amount: 40_00, made: true, purchaseId: "s3-0" }],
		}
		const locked = await linked(false)
		await locked.savePurchaseList(other)
		await show(locked, "/transactions/lists?list=s2")
		await openMenu()
		expect(menu()).toEqual(["duplicate"])
		unmount(mounted as ReturnType<typeof mount>)
		mounted = undefined
		stop?.()
		document.body.innerHTML = ""

		const repo = await linked(true)
		await repo.savePurchaseList(other)
		await repo.savePurchase({ id: "s3-0", cardId: "12.3", date: "2026-10-29", amount: 40_00, note: "", listId: "s3" })
		const { changes } = await show(repo, "/transactions/lists?list=s2")
		await openMenu()
		expect(menu()).toEqual(["duplicate", "merge", "delete-list"])
		await press('.more-menu [data-action="merge"]')
		expect(text($(".more-menu .ask"))).toBe("Merge the other saved list of this day into this one? It can't be undone.")
		expect((await repo.listPurchaseLists()).length).toBe(2)
		await press('.more-menu [data-action="confirm"]')
		expect((await repo.listPurchaseLists()).map((l) => l.id)).toEqual(["s2"])
		expect((await repo.listPurchases("12.3"))[0]?.listId).toBe("s2")
		expect(changes()).toBe(1)
		expect($$(".list-lines .a-wrap")).toHaveLength(4)
		expect(text($(".list-total"))).toBe("Total ฿135.00")
	})

	test("in developer mode, Edit opens the purchase in its card's panel", async () => {
		const { history, panel } = await show(await linked(true), "/transactions/lists?list=s2")
		$<HTMLButtonElement>('.list-lines [data-row="line:s2:0"] button.a-hit')?.click()
		await settle()
		await press('.list-lines [data-row="line:s2:0"] [data-action="edit-purchase"]')
		expect(history.now()).toBe("/transactions/lists?card=7")
		expect(panel.view?.form).toEqual({ name: "purchase", arg: "s2-0" })
	})
})

test("a line opens its card's panel a step deeper, so Back returns to the list", async () => {
	const { history, panel } = await show(await stocked(), "/transactions/lists?list=d1")
	await press('.list-lines [data-card="12.3"]')
	expect(history.now()).toBe("/transactions/lists?card=12.3")
	expect(panel.record).toEqual({ kind: "card", id: "12.3" })
	expect($(".list-lines")).toBeNull()
	history.userBack()
	await settle()
	expect(panel.record).toEqual({ kind: "list", id: "d1" })
	expect($(".list-lines")).not.toBeNull()
})

test("Delete draft asks once more, then removes the draft and closes the panel", async () => {
	const repo = await stocked()
	const { history, changes } = await show(repo, "/transactions/lists?list=d1")
	await openMenu()
	await press('.more-menu [data-action="delete-draft"]')
	expect(text($(".more-menu .ask"))).toBe("Delete this draft? Nothing on it was bought.")
	expect((await repo.listPurchaseLists()).length).toBe(3)
	await press('.more-menu [data-action="confirm"]')
	expect((await repo.listPurchaseLists()).map((l) => l.id).sort()).toEqual(["s1", "w1"])
	expect(changes()).toBe(1)
	expect($(".detail-panel")).toBeNull()
	expect(history.now()).toBe("/transactions/lists")
})

test("Merge joins the other same-day lists of its status, a filtered-out one included", async () => {
	const other: PurchaseList = { ...WAITING, id: "w2", lines: [{ cardId: "12.3", amount: 50_00 }] }
	const repo = await stocked([DRAFT, WAITING, other])
	const { changes } = await show(repo, "/transactions/lists?list=w1")
	expect(actions()).toEqual(["record-reply", "confirm-list"])
	await openMenu()
	expect(menu()).toEqual(["duplicate", "merge", "to-draft", "cancel-list"])
	expect(text($('.more-menu [data-action="merge"]'))).toBe("Merge with 1 other list")
	await press('.more-menu [data-action="merge"]')
	const stored = await repo.listPurchaseLists()
	expect(stored.map((l) => l.id).sort()).toEqual(["d1", "w1"])
	expect(stored.find((l) => l.id === "w1")?.lines.map((l) => l.cardId)).toEqual(["7", "12.3"])
	expect(changes()).toBe(1)
	expect(detail()).toBe("Waiting for the spender · 2 cards")
	await openMenu()
	expect(menu()).toEqual(["duplicate", "to-draft", "cancel-list"])
})

test("Duplicate writes a draft copy dated today and opens it on its edit form", async () => {
	const repo = await stocked()
	const { changes, panel } = await show(repo, "/transactions/lists?list=s1")
	await openMenu()
	await press('.more-menu [data-action="duplicate"]')
	const copy = (await repo.listPurchaseLists()).find((l) => l.id === "copy1")
	expect(copy).toEqual({
		id: "copy1",
		date: "2026-10-31",
		status: "draft",
		lines: [
			{ cardId: "7", amount: 100_00 },
			{ cardId: "12.3", amount: 200_00 },
		],
	})
	expect(changes()).toBe(1)
	expect(panel.view).toEqual({ kind: "list", id: "copy1", form: { name: "edit" } })
	await settle()
	expect(title()).toBe("Draft list")
})

test("Move back to draft makes a waiting list a draft and opens it on its edit form", async () => {
	const repo = await stocked()
	const { panel } = await show(repo, "/transactions/lists?list=w1")
	await openMenu()
	await press('.more-menu [data-action="to-draft"]')
	const stored = (await repo.listPurchaseLists()).find((l) => l.id === "w1")
	expect(stored?.status).toBe("draft")
	expect(stored?.sentAt).toBeUndefined()
	expect(panel.view).toEqual({ kind: "list", id: "w1", form: { name: "edit" } })
})

test("Cancel list asks once more, then deletes the waiting list and closes the panel", async () => {
	const repo = await stocked()
	const { history } = await show(repo, "/transactions/lists?list=w1")
	await openMenu()
	await press('.more-menu [data-action="cancel-list"]')
	expect(text($(".more-menu .ask"))).toBe("Cancel this list? It stops holding room on its cards.")
	await press('.more-menu [data-action="confirm"]')
	expect((await repo.listPurchaseLists()).map((l) => l.id).sort()).toEqual(["d1", "s1"])
	expect($(".detail-panel")).toBeNull()
	expect(history.now()).toBe("/transactions/lists")
})

test("a list the store does not hold opens nothing, and its key leaves the address", async () => {
	const { history } = await show(await stocked(), "/transactions/lists?list=nope")
	expect($(".detail-panel")).toBeNull()
	expect(history.now()).toBe("/transactions/lists")
})

test("× closes it", async () => {
	const { history } = await show(await stocked(), "/transactions/lists?list=d1")
	await press('.detail-panel [data-action="close-panel"]')
	expect($(".detail-panel")).toBeNull()
	expect(history.now()).toBe("/transactions/lists")
})

test("reads in Thai", async () => {
	setLocale("th")
	await show(await stocked(), "/transactions/lists?list=d1")
	expect(title()).toContain("ใบรายการวันที่")
	expect(detail()).toContain("ฉบับร่าง")
	expect(text($(".list-total"))).toContain("รวม")
})

// Writing, editing and answering a list happen in its panel (DD-246).
describe("the list's forms, in its panel", () => {
	const typeAmount = async (cardId: string, amount: string) => {
		$(`.lines > .line[data-card="${cardId}"]`)?.click()
		await settle()
		const input = $<HTMLInputElement>(`dialog .card-step[data-card="${cardId}"] [data-field="amount"]`)
		if (!input) throw new Error(`no amount for ${cardId}`)
		input.value = amount
		input.dispatchEvent(new Event("input", { bubbles: true }))
		await settle()
		await press('dialog [data-action="done"]')
	}

	test("Edit opens the builder in the same panel, at the width the reader dragged it to; ‹ returns", async () => {
		const { panel } = await show(await stocked(), "/transactions/lists?list=d1")
		$(".detail-panel__resize")?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
		flushSync()
		const dragged = document.documentElement.style.getPropertyValue("--cc-detail-panel")
		expect(dragged).toMatch(/px$/)
		await press('[data-action="edit"]')
		expect(panel.view).toEqual({ kind: "list", id: "d1", form: { name: "edit" } })
		expect(title()).toBe("Draft list")
		expect($$(".lines > .line[data-card]").map((el) => el.getAttribute("data-card"))).toEqual(["7", "12.3"])
		expect(document.documentElement.style.getPropertyValue("--cc-detail-panel")).toBe(dragged)
		await press('[data-action="panel-back"]')
		expect(panel.view).toEqual({ kind: "list", id: "d1", form: null })
		expect(title()).toBe("List for Sat, 31 Oct 2026")
	})

	test("saving an edit writes the draft and steps back to its summary", async () => {
		const repo = await stocked()
		const { panel, changes } = await show(repo, "/transactions/lists?list=d1")
		await press('[data-action="edit"]')
		await typeAmount("12.3", "50")
		expect(panel.dirty).toBe(true)
		await press('[data-action="save-draft"]')
		expect(panel.view).toEqual({ kind: "list", id: "d1", form: null })
		expect(panel.dirty).toBe(false)
		expect(changes()).toBe(1)
		const saved = (await repo.listPurchaseLists()).find((l) => l.id === "d1")
		expect(saved?.lines.map((line) => line.amount)).toEqual([1_000_00, 50_00])
	})

	test("Record reply opens the reply in the same panel", async () => {
		const { panel } = await show(await stocked(), "/transactions/lists?list=w1")
		await press('[data-action="record-reply"]')
		expect(panel.view).toEqual({ kind: "list", id: "w1", form: { name: "reply" } })
		expect(title()).toBe("Spender's reply")
		expect($$(".lines .line[data-card]")).toHaveLength(1)
	})

	test("`list=new` is a new list's builder, its cards the address's; saving writes it and shows it", async () => {
		const repo = await stocked([])
		const { panel, history, changes } = await show(repo, "/transactions/lists?list=new&cards=7")
		expect(panel.view).toEqual({ kind: "list", id: "new", form: null })
		expect(title()).toBe("New purchase list")
		expect($$(".lines > .line[data-card]").map((el) => el.getAttribute("data-card"))).toEqual(["7"])
		await typeAmount("7", "125")
		await press('[data-action="save-draft"]')
		expect(await repo.listPurchaseLists()).toHaveLength(1)
		expect(history.now()).toBe("/transactions/lists?list=copy1")
		expect(panel.view).toEqual({ kind: "list", id: "copy1", form: null })
		expect(changes()).toBe(1)
		await settle()
		expect(title()).toBe("List for Sat, 31 Oct 2026")
	})

	test("the add-a-card sheet takes the panel's own entry: Back closes it, the builder stays", async () => {
		const { panel, history } = await show(await stocked(), "/transactions/lists?list=d1")
		await press('[data-action="edit"]')
		const form = panel.view
		await press('[data-action="add-card"]')
		expect($("dialog")).not.toBeNull()
		history.userBack()
		await settle()
		expect($("dialog")).toBeNull()
		expect(panel.view).toBe(form)
		expect(title()).toBe("Draft list")
	})
})

test("Mark as sent's ask reads in Thai", async () => {
	const repo = await stocked()
	await show(repo, "/transactions/lists?list=d1")
	setLocale("th")
	await settle()
	await press('[data-action="send-list"]')
	expect(text($(".ask-banner"))).toBe("กดส่งใบรายการหลังส่งแล้วเท่านั้น ใบรายการจะกันวงเงินในบัตรไว้จนกว่าจะบันทึกคำตอบ")
})

test("All bought's ask reads in Thai", async () => {
	await show(await stocked(), "/transactions/lists?list=w1")
	setLocale("th")
	await settle()
	await press('[data-action="confirm-list"]')
	expect(text($(".ask-banner"))).toBe("จะบันทึก 1 รายการหรือไม่ ใบรายการไม่สามารถย้อนกลับได้")
})
