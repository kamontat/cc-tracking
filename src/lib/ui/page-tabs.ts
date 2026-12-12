import type { MessageKey } from "#lib/i18n/catalog"
import type { Experiment } from "#lib/ui/experiments.svelte"

import { LIMITS_ADDRESS } from "#lib/ui/cards-query"
import { NEEDS_ADDRESS, OWED_ADDRESS, READY_ADDRESS } from "#lib/ui/home-query"
import { LEDGER_ADDRESS, LISTS_ADDRESS, TRENDS_ADDRESS } from "#lib/ui/tx-query"

/** One of a page's tabs (`PageTabs`): its own address, its label, and the experiment it is, if any (DD-231), shown only while that one is on. */
export type PageTab = { href: string; label: MessageKey; experiment?: Experiment }

/** Cards' tabs (RD-22): the cards, and their limits. */
export const CARDS_TABS: readonly PageTab[] = [
	{ href: "/cards", label: "cards.tab.cards" },
	{ href: LIMITS_ADDRESS, label: "cards.tab.limits" },
]

/** Transactions' tabs (RD-22): what happened, the purchase lists, and the experiment Trends (DD-232). */
export const TRANSACTIONS_TABS: readonly PageTab[] = [
	{ href: LEDGER_ADDRESS, label: "tx.tab.ledger" },
	{ href: LISTS_ADDRESS, label: "tx.tab.lists" },
	{ href: TRENDS_ADDRESS, label: "tx.tab.trends", experiment: "trends" },
]

/** Home's tabs (RD-22): what needs you, what to pay, and the experiment where to spend (DD-231). */
export const HOME_TABS: readonly PageTab[] = [
	{ href: NEEDS_ADDRESS, label: "home.tab.needs" },
	{ href: OWED_ADDRESS, label: "home.tab.owed" },
	{ href: READY_ADDRESS, label: "home.tab.ready", experiment: "ready" },
]
