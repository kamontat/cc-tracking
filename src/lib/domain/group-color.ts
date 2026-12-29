import type { LimitGroup } from "#lib/domain/types"

/**
 * The colours a limit group can carry, in palette order. Stored as these names; the values
 * behind them live in `tokens.css`. The first four are the colours the groups wore before the
 * choice was stored, which is why new groups start with them in order.
 */
export const GROUP_COLORS = [
	"blue",
	"green",
	"purple",
	"orange",
	"teal",
	"rose",
	"amber",
	"indigo",
	"olive",
	"cyan",
	"plum",
	"slate",
] as const

export type GroupColor = (typeof GROUP_COLORS)[number]

/**
 * Narrows untrusted data to a `GroupColor`, or `null` when it is not one. Takes `unknown` for
 * the same reason `toLocation` does: an imported backup or a group saved before the field existed
 * can carry anything.
 */
export function toGroupColor(value: unknown): GroupColor | null {
	const known: readonly string[] = GROUP_COLORS
	return typeof value === "string" && known.includes(value) ? (value as GroupColor) : null
}

/**
 * A colour for a new group: random among those no group in `groups` uses, or among all of them
 * once every colour is taken. `random` is injectable so a test can pin the draw.
 */
export function pickColor(groups: LimitGroup[], random: () => number = Math.random): GroupColor {
	const used = new Set(groups.map((g) => toGroupColor(g.color)))
	const free = GROUP_COLORS.filter((c) => !used.has(c))
	const candidates = free.length > 0 ? free : GROUP_COLORS
	const index = Math.min(Math.floor(random() * candidates.length), candidates.length - 1)
	return candidates[index] as GroupColor
}

/**
 * Gives a colour to every group that lacks a valid one, and returns only those groups.
 *
 * `groups` is in stored order. The first four keep the colour they wore before it was stored
 * (`GROUP_COLORS[index]`) unless another group already holds it; every other group draws with
 * `pickColor` over the groups as assigned so far, so two new groups never share a free colour.
 */
export function assignColors(groups: LimitGroup[], random: () => number = Math.random): LimitGroup[] {
	const current = groups.map((g) => ({ ...g }))
	const changed: LimitGroup[] = []
	current.forEach((g, index) => {
		if (toGroupColor(g.color)) return
		const legacy = index < 4 ? GROUP_COLORS[index] : undefined
		const taken = current.some((o) => o !== g && toGroupColor(o.color) === legacy)
		g.color =
			legacy && !taken
				? legacy
				: pickColor(
						current.filter((o) => o !== g),
						random,
					)
		changed.push(g)
	})
	return changed
}

/**
 * The patterns a limit group can wear over its colour (DD-254), drawn in the colour's own ink.
 * `plain` is the look before patterns, so a group stored without one reads as plain.
 */
export const GROUP_PATTERNS = ["plain", "stripes", "dots", "grid", "cross", "checks"] as const

export type GroupPattern = (typeof GROUP_PATTERNS)[number]

/** A group's colour and pattern together: the mark that tells it apart. */
export type GroupMark = { color: GroupColor; pattern: GroupPattern }

/** Narrows untrusted data to a `GroupPattern`, or `null` when it is not one. */
export function toGroupPattern(value: unknown): GroupPattern | null {
	const known: readonly string[] = GROUP_PATTERNS
	return typeof value === "string" && known.includes(value) ? (value as GroupPattern) : null
}

/** A group's pattern; plain when it has none or a bad one. */
export function patternOf(group: Pick<LimitGroup, "pattern">): GroupPattern {
	return toGroupPattern(group.pattern) ?? "plain"
}

/**
 * A mark for a new group (DD-254): random among the least used, ranked by how many groups in
 * `groups` wear the pair, then the colour, then plain before a pattern, then the pattern. So the
 * first twelve groups each take a colour of their own, plain, and only then do patterns come in,
 * spread over the colours. `avoid` is a mark to leave out, so *Random* never lands on the one
 * already chosen. `random` is injectable so a test can pin the draw.
 */
export function pickMark(groups: LimitGroup[], random: () => number = Math.random, avoid?: GroupMark): GroupMark {
	const pairs = new Map<string, number>()
	const colors = new Map<string, number>()
	const patterns = new Map<string, number>()
	const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)
	for (const group of groups) {
		const color = toGroupColor(group.color)
		if (!color) continue
		const pattern = patternOf(group)
		bump(pairs, `${color}:${pattern}`)
		bump(colors, color)
		bump(patterns, pattern)
	}
	const rank = (m: GroupMark) => [
		pairs.get(`${m.color}:${m.pattern}`) ?? 0,
		colors.get(m.color) ?? 0,
		m.pattern === "plain" ? 0 : 1,
		patterns.get(m.pattern) ?? 0,
	]
	const before = (a: number[], b: number[]) => {
		for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return (a[i] ?? 0) - (b[i] ?? 0)
		return 0
	}
	const all = GROUP_COLORS.flatMap((color) => GROUP_PATTERNS.map((pattern) => ({ color, pattern })))
	const pool = avoid ? all.filter((m) => m.color !== avoid.color || m.pattern !== avoid.pattern) : all
	const ranked = pool.map((m) => ({ m, r: rank(m) }))
	const best = ranked.reduce((min, x) => (before(x.r, min) < 0 ? x.r : min), ranked[0]?.r ?? [])
	const candidates = ranked.filter((x) => before(x.r, best) === 0).map((x) => x.m)
	const index = Math.min(Math.floor(random() * candidates.length), candidates.length - 1)
	return candidates[index] as GroupMark
}
