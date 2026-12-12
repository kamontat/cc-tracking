// @vitest-environment node
import { expect, test } from "vitest"

import ExperimentGate from "#components/molecules/ExperimentGate.astro"
import { en } from "#lib/i18n/en"
import { EXPERIMENTS } from "#lib/ui/experiments.svelte"
import { createContainer, parseHtml } from "../../container"

// An experiment's page body (DD-231): the note while its experiment is off, the slot while it is
// on; app.css picks one from `<html data-experiments>` (PageTabs.test.ts checks those rules).
test.each(EXPERIMENTS)("holds %s's off note, linking to Settings, and the slot marked as it", async (name) => {
	const doc = parseHtml(
		await (await createContainer()).renderToString(ExperimentGate, {
			props: { name },
			slots: { default: "<p id='inside'>x</p>" },
		}),
	)
	const note = doc.querySelector(`[data-experiment-off="${name}"]`)
	expect(note?.querySelector(`[data-i18n='experiment.off.${name}']`)?.textContent).toBe(en[`experiment.off.${name}`])
	const link = note?.querySelector("a")
	expect(link?.getAttribute("href")).toBe("/settings")
	expect(link?.getAttribute("data-i18n")).toBe("experiment.offLink")
	expect(doc.querySelector(`[data-experiment="${name}"] #inside`)).not.toBeNull()
})
