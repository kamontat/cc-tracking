<script lang="ts">
	import { onMount } from "svelte"

	import { subscribe, t } from "#lib/i18n/index"
	import { developerMode } from "#lib/ui/developer-mode.svelte"

	/**
	 * The header's mark that Developer mode is on (DD-229), a link to the switch in Settings. The
	 * switch lasts one visit, so the build ships nothing here and the island draws the mark only
	 * while it is on, in the reader's language.
	 */
	let lang = $state(0)
	onMount(() =>
		subscribe(() => {
			lang++
		}),
	)

	const label = $derived.by(() => {
		void lang
		return { text: t("nav.developerMode"), title: t("nav.developerModeHint") }
	})
</script>

{#if developerMode.on}
	<a class="site-header__dev-mark" href="/settings" data-testid="dev-mark" title={label.title}>{label.text}</a>
{/if}
