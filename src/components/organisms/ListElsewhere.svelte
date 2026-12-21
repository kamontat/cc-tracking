<script lang="ts">
	import type { PurchaseList } from "#lib/domain/types"
	import type { MessageKey, Params } from "#lib/i18n/index"

	import { onMount } from "svelte"

	import ErrorBanner from "#components/molecules/ErrorBanner.svelte"
	import { getLocale, subscribe, t } from "#lib/i18n/index"
	import { listPanelAddress } from "#lib/ui/list-address"
	import { LISTS_ADDRESS } from "#lib/ui/tx-query"

	/**
	 * A list form (the builder, the reply) opened on a list it does not show: an id that is not
	 * stored says so and leads to the Lists tab; a list in another state says which and leads to its
	 * panel (RD-26), where its next step is.
	 */
	interface Props {
		list: PurchaseList | undefined
		/** The page's banner text, already in the reader's language. */
		error: string
		onretry: () => void
	}

	const { list, error, onretry }: Props = $props()

	const ELSEWHERE: Record<PurchaseList["status"], { says: MessageKey; open: MessageKey }> = {
		draft: { says: "purchaseList.isDraft", open: "purchaseList.openDraft" },
		sent: { says: "purchaseList.isSent", open: "purchaseList.openReply" },
		saved: { says: "purchaseList.isSaved", open: "purchaseList.openSaved" },
	}

	let lang = $state(getLocale())
	const tr = (key: MessageKey, params?: Params) => {
		void lang
		return t(key, params)
	}

	onMount(() =>
		subscribe(() => {
			lang = getLocale()
		}),
	)
</script>

<ErrorBanner message={error} retryLabel={tr("common.reload")} {onretry} />
{#if list}
	<p class="placeholder">{tr(ELSEWHERE[list.status].says)}</p>
	<a data-action="open-list" href={listPanelAddress(list.id)}>{tr(ELSEWHERE[list.status].open)}</a>
{:else}
	<p class="placeholder">{tr("purchaseList.missing")}</p>
	<a href={LISTS_ADDRESS}>{tr("purchaseList.toLists")}</a>
{/if}
