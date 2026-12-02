/**
 * The pull a magnetic button feels toward the pointer, as a pure function.
 *
 * `rest` is where the button sits with no offset applied, never its live rect:
 * measuring the moved button would feed each offset back into the next one,
 * and the button would chase itself and jitter.
 */
export interface RestRect {
  left: number
  top: number
  width: number
  height: number
}

/** How far from the button's edge the pull reaches, in px. */
export const MAGNET_RADIUS = 140
/** Fraction of the pointer's distance from the centre the button follows. */
export const MAGNET_STRENGTH = 0.35
/** The most the button ever moves on either axis, in px. */
export const MAGNET_MAX = 14

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function magneticOffset(px: number, py: number, rest: RestRect): { x: number; y: number } {
  // Distance from the rect's edge (0 anywhere inside it).
  const ex = Math.max(rest.left - px, 0, px - (rest.left + rest.width))
  const ey = Math.max(rest.top - py, 0, py - (rest.top + rest.height))
  const edge = Math.hypot(ex, ey)
  if (edge >= MAGNET_RADIUS) return { x: 0, y: 0 }

  // Fades to nothing at the edge of the reach, so crossing it never snaps.
  const falloff = 1 - edge / MAGNET_RADIUS
  const dx = px - (rest.left + rest.width / 2)
  const dy = py - (rest.top + rest.height / 2)
  return {
    x: clamp(dx * MAGNET_STRENGTH * falloff, -MAGNET_MAX, MAGNET_MAX),
    y: clamp(dy * MAGNET_STRENGTH * falloff, -MAGNET_MAX, MAGNET_MAX),
  }
}
