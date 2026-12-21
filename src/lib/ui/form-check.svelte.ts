import type { MessageKey, Params } from "#lib/i18n/catalog"

import { tick } from "svelte"

import { showFirstError } from "#lib/ui/field-errors"

/*
 * How every form checks what was typed (UI-23, UI-08). A field's problem is an *error*, which
 * holds the action, or a *warning*, which only asks for a second look.
 *
 * - The action starts enabled. A submit checks every field: with an error it shows each problem
 *   under its field, scrolls to the topmost error and disables the action until every error is
 *   gone; with only warnings it shows them, scrolls to the topmost and turns the action into a
 *   confirm, so the next press goes ahead.
 * - While typing, a field's own check runs at once (`set`): its error or warning shows straight
 *   away and the action follows (disabled on an error, a confirm on a warning). A check that
 *   needs other fields or stored data runs only on submit; changing its field clears it.
 */

/** What is wrong with a field, as a catalog key, so a language switch re-renders it. */
export type Problem = { level: "error" | "warning"; key: MessageKey; params?: Params }

export const problemError = (key: MessageKey, params?: Params): Problem =>
	params ? { level: "error", key, params } : { level: "error", key }

export const problemWarning = (key: MessageKey, params?: Params): Problem =>
	params ? { level: "warning", key, params } : { level: "warning", key }

/** What the action does now: go ahead, wait for errors to clear, or confirm the warnings shown. */
export type CheckMode = "ready" | "blocked" | "confirm"

const same = (a: Problem | undefined, b: Problem | undefined) =>
	a?.level === b?.level && a?.key === b?.key && JSON.stringify(a?.params) === JSON.stringify(b?.params)

export class FormCheck<F extends string> {
	/** The problem shown under each field; a field that is fine is left out. */
	problems = $state<Partial<Record<F, Problem>>>({})

	readonly mode: CheckMode = $derived.by(() => {
		const shown = Object.values(this.problems) as Problem[]
		if (shown.some((problem) => problem.level === "error")) return "blocked"
		return shown.length > 0 ? "confirm" : "ready"
	})

	private readonly prefix: string
	private readonly root: () => HTMLElement | null | undefined

	/**
	 * @param prefix makes the message ids unique on the page (a component's `$props.id()`).
	 * @param root the form, where the topmost problem is found to scroll to.
	 */
	constructor(prefix: string, root: () => HTMLElement | null | undefined) {
		this.prefix = prefix
		this.root = root
	}

	/** The id of the message under `field`, for its `aria-describedby`. */
	id(field: F): string {
		return `${this.prefix}-problem-${field}`
	}

	/** Shows `problem` under `field` at once, or clears it with null: a live check while typing. */
	set(field: F, problem: Problem | null): void {
		if (problem) this.problems[field] = problem
		else if (this.problems[field]) delete this.problems[field]
	}

	/** Clears every problem: the form turned to another record. */
	reset(): void {
		this.problems = {}
	}

	/**
	 * Checks the whole form: `all` is every field's problem, the cross-field ones included. Returns
	 * true when the action may go ahead: nothing is wrong, or only warnings already shown, so this
	 * press confirms them. Otherwise shows them all and scrolls to the topmost.
	 */
	submit(all: Partial<Record<F, Problem>>): boolean {
		const found = Object.entries(all) as [F, Problem][]
		const seen = found.every(([field, problem]) => same(this.problems[field], problem))
		const confirming = this.mode === "confirm" && seen
		this.problems = { ...all }
		if (found.length === 0) return true
		if (!found.some(([, problem]) => problem.level === "error") && confirming) return true
		void tick().then(() => showFirstError(this.root()))
		return false
	}

	/**
	 * A field's `aria-invalid` (errors only), `aria-describedby` and `data-problem`, while it has a
	 * problem. `invalid: false` leaves out `aria-invalid`, for a control ARIA gives none (a button
	 * or a group): its message still names the problem through `aria-describedby`.
	 */
	attrs(field: F, { invalid = true }: { invalid?: boolean } = {}): Record<string, string> {
		const problem = this.problems[field]
		if (!problem) return {}
		return problem.level === "error" && invalid
			? { "aria-invalid": "true", "aria-describedby": this.id(field), "data-problem": "error" }
			: { "aria-describedby": this.id(field), "data-problem": problem.level }
	}
}
