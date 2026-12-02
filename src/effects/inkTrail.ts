/**
 * The Contact ink cursor's blobs, as pure functions: spawning along the
 * pointer's path and decaying them. InkCursor only draws what this returns.
 */
export interface Blob {
  x: number
  y: number
  r: number
}

/** Radius each blob is born at, in CSS px. */
export const INK_RADIUS = 22
/** Radius kept per 60fps frame. Frame-rate independent via `dt`. */
export const INK_DECAY = 0.93
/** Blobs smaller than this are dropped. */
const INK_MIN = 0.6
/** How far a blob sinks per 60fps frame, so the trail reads as wet, not smoke. */
const INK_SINK = 0.35
/** Never more than this many alive, however fast the pointer moves. */
export const INK_MAX_BLOBS = 90

/** Ages every blob by `dt` seconds. Returns a new array; drops the spent ones. */
export function stepBlobs(blobs: readonly Blob[], dt: number): Blob[] {
  const frames = Math.max(0, dt) * 60
  const keep = Math.pow(INK_DECAY, frames)
  const out: Blob[] = []
  for (const b of blobs) {
    const r = b.r * keep
    if (r >= INK_MIN) out.push({ x: b.x, y: b.y + INK_SINK * frames, r })
  }
  return out
}

/**
 * New blobs from (x0, y0) to (x1, y1), spaced closely enough that their
 * circles overlap into one continuous stroke instead of a dotted line.
 * The start point is excluded: it was spawned by the previous move.
 */
export function spawnAlong(x0: number, y0: number, x1: number, y1: number): Blob[] {
  const step = INK_RADIUS * 0.45
  const n = Math.min(24, Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step)))
  const out: Blob[] = []
  for (let i = 1; i <= n; i++) {
    const t = i / n
    out.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, r: INK_RADIUS })
  }
  return out
}

/** Appends `fresh`, discarding the oldest blobs past the cap. */
export function pushBlobs(blobs: Blob[], fresh: Blob[]): Blob[] {
  const all = blobs.concat(fresh)
  return all.length > INK_MAX_BLOBS ? all.slice(all.length - INK_MAX_BLOBS) : all
}
