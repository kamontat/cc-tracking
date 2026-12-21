import type { RuleProgress } from "#lib/domain/annual-fee"

import { formatAmount } from "#lib/domain/money"
import { t } from "#lib/i18n/index"

/**
 * A waiver rule's progress in words (DD-237): how far towards its target, then its shop and its
 * minimum a purchase when it has them, joined by ` · `, in the reader's language.
 */
export function ruleWords(progress: RuleProgress): string {
	const { rule, done } = progress
	const parts = [
		rule.goal === "times"
			? t("fee.times", { done, need: rule.target })
			: t("fee.spend", { done: formatAmount(done), need: formatAmount(rule.target) }),
	]
	if (rule.shop) parts.push(t("merchant.at", { name: rule.shop }))
	if (rule.minEach !== undefined) parts.push(t("fee.each", { amount: formatAmount(rule.minEach) }))
	return parts.join(" · ")
}
