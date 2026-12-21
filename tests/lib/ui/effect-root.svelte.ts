/**
 * Builds `make()` inside an effect root, as a component's setup would, so a rune class that
 * registers an `$effect` in its constructor (`SidePanels`) can be made in a plain test. `stop`
 * tears the root down.
 */
export function inEffectRoot<T>(make: () => T): { value: T; stop: () => void } {
	let value: T | undefined
	const stop = $effect.root(() => {
		value = make()
	})
	return { value: value as T, stop }
}
