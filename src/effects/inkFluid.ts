/**
 * The Contact "ink in water" simulation's maths, as pure functions: stage
 * mapping, splat parameters, drop motion and drop scheduling. `InkFluid.tsx`
 * owns the GL state and only feeds these numbers to the shaders.
 *
 * Units, shared with the shaders:
 * - Positions are UV in the section, `v` up (0 at the bottom, 1 at the top).
 * - Splat radii are squared lengths in section-height units; the shader
 *   multiplies x by the aspect ratio, so a splat is round on screen.
 * - Velocities are in grid texels per second.
 */

/** Sharper than this buys nothing a soft ink wash can show. */
export const FLUID_MAX_DPR = 1.25
/** Contact's progress past which the arrival drop falls. */
export const ARRIVE_AT = 0.12
/** Seconds without input before the one idle drop of a visit falls. */
export const IDLE_DROP_AFTER = 24
/** Seconds after the last ink is added before it starts clearing. */
export const CLEAR_START = 4
/** Seconds after the last ink is added by which it clears at full rate. */
export const CLEAR_FULL = 12
/**
 * Below this peak dye density nothing shows (it rounds to zero in an 8-bit
 * canvas), so the loop may stop.
 */
export const INK_EPSILON = 0.0005
/** The splat shader clamps dye here, so no density can ever exceed it. */
export const DYE_MAX = 6

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Frame-rate independent easing factor for a rate `k` per second. */
export const damp = (dt: number, k: number) => 1 - Math.exp(-dt * k)

/**
 * How far the section has travelled through the viewport: 0 when its top
 * touches the bottom of the screen, 1 when its bottom leaves the top. Contact
 * is the last section, so in practice this never reaches 1.
 */
export function sectionProgress(top: number, height: number, viewport: number): number {
  return clamp((viewport - top) / (viewport + height), 0, 1)
}

export interface Grid {
  simW: number
  simH: number
  dyeW: number
  dyeH: number
  /** Jacobi iterations for the pressure solve. */
  iters: number
}

/** Velocity and dye grid sizes. Halved on small screens, as in the demo. */
export function gridSize(aspect: number, small: boolean): Grid {
  const a = clamp(Number.isFinite(aspect) && aspect > 0 ? aspect : 1, 0.25, 4)
  const base = small ? 64 : 128
  const dyeBase = small ? 256 : 512
  return {
    simW: Math.max(8, Math.round(base * a)),
    simH: base,
    dyeW: Math.max(8, Math.round(dyeBase * a)),
    dyeH: dyeBase,
    iters: small ? 16 : 20,
  }
}

export interface Stage {
  /** Vorticity confinement strength. */
  curl: number
  /** Velocity dissipation per second. */
  velDiss: number
  /** Dye dissipation per second. */
  dyeDiss: number
  /** How strongly dense ink sinks, in texels per second squared. */
  buoy: number
  /** 0 while the ink is fresh, 1 once it is clearing at full rate. */
  clear: number
}

/**
 * The simulation's parameters from the age of the newest ink. Fresh ink
 * holds; after `CLEAR_START` seconds without new ink it starts dissolving,
 * reaching full rate at `CLEAR_FULL`, so the section clears on its own.
 */
export function stageParams(inkAge: number, simH: number): Stage {
  const clear = smoothstep(CLEAR_START, CLEAR_FULL, inkAge)
  return {
    curl: 4 - 1.5 * clear,
    velDiss: 0.5 + 0.4 * clear,
    dyeDiss: 0.07 + 0.95 * clear,
    buoy: (9 * simH) / 128,
    clear,
  }
}

/** Gain of the scroll current: scroll velocity in sections per second, to texels per second. */
export function scrollCurrent(scrollV: number, simH: number): number {
  return clamp(scrollV, -5, 5) * simH * 0.6
}

/**
 * An upper bound on the peak dye density, tracked on the CPU so the loop
 * knows when the ink has cleared without reading pixels back. Every splat
 * adds at most its amount at any texel, advection (clamped MacCormack)
 * never creates a new maximum, and dissipation divides by the same factor
 * the shader does. So the true peak is always at or below this.
 */
export function addInk(level: number, amount: number): number {
  return Math.min(DYE_MAX, level + Math.max(0, amount))
}

export function decayInk(level: number, dyeDiss: number, dt: number): number {
  return level / (1 + dyeDiss * dt)
}

export const inkCleared = (level: number) => level < INK_EPSILON

/**
 * Seconds the loop stays awake after the mouse last moved. A cursor that
 * wakes a stopped loop needs a few frames of motion before it lays any ink
 * (its first frame only settles the smoothed position), so without this the
 * loop went straight back to sleep and the thread never appeared on clear
 * water. A still mouse sends no events, so this cannot keep the loop alive.
 */
export const MOUSE_AWAKE = 0.3
/** Seconds after the last input during which the section counts as in use. */
export const INPUT_ACTIVE = 0.5

/** May the loop stop? Only with no ink left, no drop falling and no recent mouse motion. */
export function canSleep(s: { level: number; dropsFalling: number; sinceMouse: number }): boolean {
  return inkCleared(s.level) && s.dropsFalling === 0 && s.sinceMouse >= MOUSE_AWAKE
}

/**
 * Is someone using the section? From time since the last input event, not
 * from pointer presence: a mouse resting still inside the section is not
 * input, so the idle drop can still fall under it.
 */
export const inputActive = (sinceInput: number) => sinceInput < INPUT_ACTIVE

export interface VelSplat {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  /** Mix weight toward the splat's velocity (0..1). */
  blend: number
}

export interface DyeSplat {
  x: number
  y: number
  amount: number
  r: number
}

export interface PointerInput {
  /** Previous and current smoothed position, UV. */
  u0: number
  v0: number
  u1: number
  v1: number
  /** Smoothed velocity, UV per second (v up). */
  ux: number
  uy: number
  /** 0..1, eases in when the pointer arrives and out when it goes quiet. */
  presence: number
  /** Mouse injects a thin ink thread; a finger only stirs. */
  ink: boolean
  dt: number
  aspect: number
  simW: number
  simH: number
}

/**
 * The splats for one frame of pointer motion: a velocity stir along the path
 * and, for the mouse, a thin thread of ink. A still pointer gives nothing:
 * the weight is gated on speed.
 */
export function pointerSplats(p: PointerInput): { vel: VelSplat[]; dye: DyeSplat[] } {
  const vel: VelSplat[] = []
  const dye: DyeSplat[] = []
  const speed = Math.sqrt(p.ux * p.ux * p.aspect * p.aspect + p.uy * p.uy)
  const w = p.presence * smoothstep(0.03, 0.3, speed)
  if (w <= 0.003 || p.dt <= 0) return { vel, dye }
  const dx = (p.u1 - p.u0) * p.aspect
  const dy = p.v1 - p.v0
  const n = clamp(Math.ceil(Math.sqrt(dx * dx + dy * dy) / 0.025), 1, 4)
  const blend = (w * damp(p.dt, 30)) / n
  const amount = p.ink ? (clamp(speed * 0.4, 0, 0.7) * p.dt * p.presence) / n : 0
  for (let i = 1; i <= n; i++) {
    const t = i / n
    const x = p.u0 + (p.u1 - p.u0) * t
    const y = p.v0 + (p.v1 - p.v0) * t
    vel.push({ x, y, vx: p.ux * p.simW * 1.25, vy: p.uy * p.simH * 1.25, r: 0.0022, blend })
    if (amount > 0) dye.push({ x, y, amount, r: 0.0006 })
  }
  return { vel, dye }
}

export interface Drop {
  /** Where it lands, UV. */
  x: number
  y1: number
  /** Start height, UV (just above the top edge). */
  y0: number
  /** Current height, UV. */
  y: number
  /** Seconds since it was released. */
  t: number
  /** Seconds to fall. */
  duration: number
  size: number
  load: number
  /** Sideways drift while falling, in section heights; also skews the bloom. */
  sway: number
}

/** Seconds the bloom keeps pushing outward after the drop lands. */
export const BLOOM_TIME = 0.6

/** The drop that falls when Contact arrives, landing behind the headline. */
export function arrivalDrop(x: number, y1: number, random: number): Drop {
  return {
    x,
    y1,
    y0: 1.02,
    y: 1.02,
    t: 0,
    duration: 1.5,
    size: 1.25,
    load: 3,
    sway: (random - 0.5) * 0.05,
  }
}

/** The rarer, lighter drop that falls after the section has sat still a while. */
export function idleDrop(x: number, y1: number, random: number): Drop {
  return {
    x,
    y1,
    y0: 1.02,
    y: 1.02,
    t: 0,
    duration: 2.4,
    size: 0.85,
    load: 1.4,
    sway: (random - 0.5) * 0.05,
  }
}

/**
 * Advances a drop by `dt` and returns the splats it sheds: a dense trail
 * while it falls (eased out, so it slows as it lands), then two opposed
 * sideways pushes that roll the ink into a mushroom cap. `drop` is null once
 * it has finished.
 */
export function stepDrop(
  d: Drop,
  dt: number,
  aspect: number,
  simH: number,
): { drop: Drop | null; vel: VelSplat[]; dye: DyeSplat[] } {
  const vel: VelSplat[] = []
  const dye: DyeSplat[] = []
  const t = d.t + dt
  const u = Math.min(t / d.duration, 1)
  const e = 1 - Math.pow(1 - u, 3)
  const y = d.y0 + (d.y1 - d.y0) * e
  const x = d.x + (d.sway * Math.sin(e * 3.1)) / aspect
  const vy = dt > 0 ? (y - d.y) / dt : 0
  const s2 = d.size * d.size
  if (u < 1) {
    vel.push({ x, y, vx: 0, vy: vy * simH * 1.1, r: 0.0016 * s2, blend: damp(dt, 30) })
    dye.push({ x, y, amount: d.load * (2.2 * (1 - u) * (1 - u) + 0.35) * dt, r: 0.0013 * s2 })
    return { drop: { ...d, t, y }, vel, dye }
  }
  const tb = t - d.duration
  if (tb >= BLOOM_TIME) return { drop: null, vel, dye }
  const f = 1 - tb / BLOOM_TIME
  // 0.0625 section heights each side of the landing point, in UV x.
  const off = (0.0625 * d.size) / aspect
  const asym = 1 + d.sway * 4
  const gs = simH / 128
  const blend = damp(dt, 10)
  vel.push({ x: x - off, y, vx: -28 * gs * f * d.size * asym, vy: -6 * gs * f, r: 0.0012 * s2, blend })
  vel.push({ x: x + off, y, vx: (28 * gs * f * d.size) / asym, vy: -6 * gs * f, r: 0.0012 * s2, blend })
  return { drop: { ...d, t, y }, vel, dye }
}

export interface DropSchedule {
  /** The arrival drop is due the next time progress passes `ARRIVE_AT`. */
  armed: boolean
  /** The one idle drop of this visit has fallen. */
  idleSpent: boolean
  /** Seconds the section has sat without input or a falling drop. */
  idleFor: number
}

export const freshSchedule = (): DropSchedule => ({ armed: true, idleSpent: false, idleFor: 0 })

/**
 * Decides which drop, if any, to release this frame. The arrival drop falls
 * once per visit, when progress first passes `ARRIVE_AT`. After it, at most
 * one idle drop falls per visit, once the section has sat still for
 * `IDLE_DROP_AFTER` seconds. Leaving the section (`freshSchedule`) re-arms both.
 */
export function scheduleDrops(
  s: DropSchedule,
  input: { progress: number; active: boolean; dropFalling: boolean; dt: number },
): { schedule: DropSchedule; release: 'arrival' | 'idle' | null } {
  if (s.armed) {
    if (input.progress > ARRIVE_AT) return { schedule: { ...s, armed: false, idleFor: 0 }, release: 'arrival' }
    return { schedule: s, release: null }
  }
  if (s.idleSpent) return { schedule: s, release: null }
  if (input.active || input.dropFalling) return { schedule: { ...s, idleFor: 0 }, release: null }
  const idleFor = s.idleFor + Math.max(0, input.dt)
  if (idleFor >= IDLE_DROP_AFTER) return { schedule: { ...s, idleSpent: true, idleFor: 0 }, release: 'idle' }
  return { schedule: { ...s, idleFor }, release: null }
}

/**
 * Seconds until the idle drop is due, for waking a stopped loop; null when
 * none is pending this visit.
 */
export function idleDropIn(s: DropSchedule): number | null {
  if (s.armed || s.idleSpent) return null
  return Math.max(0, IDLE_DROP_AFTER - s.idleFor)
}

/** `#rrggbb` to 0..1 channels, as a shader colour uniform wants them. */
export function hexToRgb01(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
