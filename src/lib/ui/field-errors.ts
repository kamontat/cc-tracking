/** A control that takes focus itself, rather than through one of its children. */
const FOCUSABLE = "input, select, textarea, button, a[href], [tabindex]"

/**
 * Brings a refused form's topmost wrong field into view and focuses it (UI-23). A wrong field
 * carries `data-invalid`; one that is a group (a radio group) hands focus to its tab stop. The
 * scroll is smooth unless the reader asks for reduced motion.
 */
export function showFirstError(form: HTMLElement | undefined): void {
	const target = form?.querySelector<HTMLElement>("[data-invalid]")
	if (!target) return
	const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
	target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" })
	const focus = target.matches(FOCUSABLE) ? target : target.querySelector<HTMLElement>('[tabindex="0"]')
	focus?.focus({ preventScroll: true })
}
