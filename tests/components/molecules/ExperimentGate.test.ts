// @vitest-environment node
import { expect, test } from "vitest"

import ExperimentGate from "#components/molecules/ExperimentGate.astro"
import { en } from "#lib/i18n/en"
import { createContainer, parseHtml } from "../../container"

// An experiment's page body (DD-231): the note while Experiments is off, the slot while it is on;
// app.css picks one from `<html data-experiments>` (PageTabs.test.ts checks those rules).
test("holds the off note, linking to Settings, and the slot marked as the experiment", async () => {
	const doc = parseHtml(
		await (await createContainer()).renderToString(ExperimentGate, { slots: { default: "<p id='inside'>x</p>" } }),
	)
	const note = doc.querySelector("[data-experiment-off]")
	expect(note?.querySelector("[data-i18n='experiment.off']")?.textContent).toBe(en["experiment.off"])
	const link = note?.querySelector("a")
	expect(link?.getAttribute("href")).toBe("/settings")
	expect(link?.getAttribute("data-i18n")).toBe("experiment.offLink")
	expect(doc.querySelector("[data-experiment] #inside")).not.toBeNull()
})
