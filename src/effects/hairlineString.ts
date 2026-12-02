/**
 * The header hairline as a plucked string: a 1D wave equation over a row of
 * points with both ends fixed. Pure functions over Float32Arrays, so the
 * physics is testable without a DOM. HeaderString only draws what this holds.
 *
 * Tension and damping were picked by hand in a preview with sliders (see
 * CLAUDE.md, "The header string").
 */

/** Points along the string. Ends are fixed, so N - 2 of them move. */
export const STRING_POINTS = 180
/** Wave speed squared per step. Must stay below 1 or the scheme blows up. */
export const STRING_TENSION = 0.4
/** Velocity kept per step. Lower rings out sooner. */
export const STRING_DAMPING = 0.985
/** Physics steps per second, fixed, so a 144Hz screen rings like a 60Hz one. */
export const STRING_STEP_HZ = 120
/** How far the cursor can drag the string, in px, before it slips off. */
export const STRING_MAX_PULL = 22
/**
 * Below this displacement (px) the string counts as still and the loop stops.
 * A tenth of a pixel is invisible; waiting for true zero kept the loop alive
 * for ~9s after a full pluck while the slowest mode crept home.
 */
export const STRING_REST = 0.1

export interface StringState {
  y: Float32Array
  prev: Float32Array
  next: Float32Array
}

export function createString(n = STRING_POINTS): StringState {
  return { y: new Float32Array(n), prev: new Float32Array(n), next: new Float32Array(n) }
}

/** Index of the point nearest `x` on a string `width` px long. Never an end. */
export function indexAt(x: number, width: number, n = STRING_POINTS): number {
  return Math.max(1, Math.min(n - 2, Math.round((x / width) * (n - 1))))
}

/** One explicit wave-equation step. Ends stay at 0. */
export function stepString(s: StringState, tension = STRING_TENSION, damping = STRING_DAMPING): void {
  const { y, prev, next } = s
  const n = y.length
  for (let j = 1; j < n - 1; j++) {
    next[j] = y[j] + (y[j] - prev[j]) * damping + tension * (y[j - 1] - 2 * y[j] + y[j + 1])
  }
  prev.set(y)
  y.set(next)
}

/**
 * Held at point `k`, displaced by `d`: straight lines from each fixed end to
 * the grip, which is the shape a real pulled string takes. Velocity is zeroed,
 * so letting go starts from rest and splits into two travelling kinks.
 */
export function holdAt(s: StringState, k: number, d: number): void {
  const n = s.y.length
  for (let j = 0; j < n; j++) s.y[j] = d * (j <= k ? j / k : (n - 1 - j) / (n - 1 - k))
  s.prev.set(s.y)
}

/**
 * A tap at `k`: a narrow bump with no matching velocity, so it acts as an
 * impulse and swings well past `amp` (about 6x, measured) before ringing out.
 */
export function tapAt(s: StringState, k: number, amp: number, width = 5): void {
  const n = s.y.length
  for (let j = 1; j < n - 1; j++) s.y[j] += amp * Math.exp(-(((j - k) / width) ** 2))
}

/** Largest displacement or per-step movement anywhere, in px. */
export function energy(s: StringState): number {
  let e = 0
  for (let j = 0; j < s.y.length; j++) e = Math.max(e, Math.abs(s.y[j]), Math.abs(s.y[j] - s.prev[j]) * 4)
  return e
}

/** Largest displacement anywhere, in px. */
export function peak(s: StringState): number {
  let m = 0
  for (let j = 0; j < s.y.length; j++) m = Math.max(m, Math.abs(s.y[j]))
  return m
}

export function rest(s: StringState): void {
  s.y.fill(0)
  s.prev.fill(0)
}

/**
 * Whether the cursor catches the string this frame: it has crossed the line
 * (the sign of its offset from the string flipped) without jumping wildly.
 * `rel` and `prevRel` are cursor y minus string y at the cursor's x.
 */
export function crossed(prevRel: number | null, rel: number): boolean {
  return prevRel !== null && Math.sign(rel) !== Math.sign(prevRel) && Math.abs(rel) < 30
}
