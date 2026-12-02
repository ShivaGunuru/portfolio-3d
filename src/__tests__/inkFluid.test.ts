import { describe, expect, it } from 'vitest'

import {
  ARRIVE_AT,
  BLOOM_TIME,
  CLEAR_FULL,
  CLEAR_START,
  DYE_MAX,
  IDLE_DROP_AFTER,
  INPUT_ACTIVE,
  MOUSE_AWAKE,
  addInk,
  arrivalDrop,
  canSleep,
  decayInk,
  freshSchedule,
  gridSize,
  hexToRgb01,
  idleDrop,
  idleDropIn,
  inkCleared,
  inputActive,
  pointerSplats,
  scheduleDrops,
  scrollCurrent,
  sectionProgress,
  stageParams,
  stepDrop,
  type PointerInput,
} from '../effects/inkFluid'
import { FRAGMENTS, VERTEX } from '../effects/inkFluidShaders'

describe('sectionProgress', () => {
  it('is 0 before the section reaches the screen and clamps to 0..1', () => {
    expect(sectionProgress(900, 600, 800)).toBe(0)
    expect(sectionProgress(800, 600, 800)).toBe(0)
    expect(sectionProgress(-2000, 600, 800)).toBe(1)
  })

  it('grows as the section rises', () => {
    expect(sectionProgress(400, 600, 800)).toBeCloseTo(400 / 1400)
    expect(sectionProgress(200, 600, 800)).toBeGreaterThan(sectionProgress(400, 600, 800))
  })
})

describe('gridSize', () => {
  it('halves the grids on small screens', () => {
    const big = gridSize(2, false)
    const small = gridSize(2, true)
    expect(small.simH * 2).toBe(big.simH)
    expect(small.dyeH * 2).toBe(big.dyeH)
    expect(small.simW * 2).toBe(big.simW)
  })

  it('survives a degenerate aspect', () => {
    for (const a of [0, -1, Number.NaN, Infinity, 100]) {
      const g = gridSize(a, false)
      expect(g.simW).toBeGreaterThanOrEqual(8)
      expect(Number.isFinite(g.simW)).toBe(true)
    }
  })
})

describe('stageParams', () => {
  it('holds fresh ink, then clears at full rate', () => {
    const fresh = stageParams(0, 128)
    const mid = stageParams((CLEAR_START + CLEAR_FULL) / 2, 128)
    const old = stageParams(CLEAR_FULL + 1, 128)
    expect(fresh.clear).toBe(0)
    expect(old.clear).toBe(1)
    expect(mid.clear).toBeGreaterThan(0)
    expect(mid.clear).toBeLessThan(1)
    expect(old.dyeDiss).toBeGreaterThan(fresh.dyeDiss * 5)
  })

  it('scales buoyancy with the grid, so small screens sink alike', () => {
    expect(stageParams(0, 64).buoy * 2).toBeCloseTo(stageParams(0, 128).buoy)
  })
})

describe('scrollCurrent', () => {
  it('is zero at rest and clamped for a fling', () => {
    expect(scrollCurrent(0, 128)).toBe(0)
    expect(scrollCurrent(50, 128)).toBe(scrollCurrent(5, 128))
    expect(scrollCurrent(-50, 128)).toBe(-scrollCurrent(5, 128))
  })
})

describe('ink level bound', () => {
  it('never exceeds the shader clamp and ignores negative amounts', () => {
    expect(addInk(DYE_MAX - 0.1, 5)).toBe(DYE_MAX)
    expect(addInk(1, -3)).toBe(1)
  })

  it('decays to cleared in a finite time at the clearing rate', () => {
    let level = DYE_MAX
    const { dyeDiss } = stageParams(CLEAR_FULL, 128)
    let t = 0
    while (!inkCleared(level) && t < 120) {
      level = decayInk(level, dyeDiss, 1 / 60)
      t += 1 / 60
    }
    expect(inkCleared(level)).toBe(true)
    // The loop must actually stop within a reasonable time after the last ink.
    expect(t).toBeLessThan(20)
  })
})

const basePointer: PointerInput = {
  u0: 0.5,
  v0: 0.5,
  u1: 0.5,
  v1: 0.5,
  ux: 0,
  uy: 0,
  presence: 1,
  ink: true,
  dt: 1 / 60,
  aspect: 2,
  simW: 256,
  simH: 128,
}

describe('pointerSplats', () => {
  it('injects nothing for a still cursor', () => {
    const s = pointerSplats(basePointer)
    expect(s.vel).toHaveLength(0)
    expect(s.dye).toHaveLength(0)
  })

  it('stirs and threads ink for a moving mouse', () => {
    const s = pointerSplats({ ...basePointer, u1: 0.52, ux: 1.2 })
    expect(s.vel.length).toBeGreaterThan(0)
    expect(s.dye.length).toBe(s.vel.length)
    expect(s.vel[0].vx).toBeGreaterThan(0)
    // A thin thread: much smaller than the stir.
    expect(s.dye[0].r).toBeLessThan(s.vel[0].r)
  })

  it('a finger only stirs', () => {
    const s = pointerSplats({ ...basePointer, u1: 0.52, ux: 1.2, ink: false })
    expect(s.vel.length).toBeGreaterThan(0)
    expect(s.dye).toHaveLength(0)
  })

  it('caps the number of splats for a long jump', () => {
    const s = pointerSplats({ ...basePointer, u0: 0, u1: 1, ux: 4 })
    expect(s.vel.length).toBeLessThanOrEqual(4)
  })

  it('injects nothing while the pointer is absent', () => {
    const s = pointerSplats({ ...basePointer, u1: 0.52, ux: 1.2, presence: 0 })
    expect(s.vel).toHaveLength(0)
  })
})

describe('drops', () => {
  it('falls from above the top to its landing point, then blooms and ends', () => {
    let d = arrivalDrop(0.5, 0.55, 0.5)
    expect(d.y0).toBeGreaterThan(1)
    const dt = 1 / 60
    let falling = 0
    let bloomVel = 0
    let ink = 0
    for (let i = 0; i < 600; i++) {
      const s = stepDrop(d, dt, 2, 128)
      ink += s.dye.reduce((a, x) => a + x.amount, 0)
      if (s.drop && s.drop.t <= d.duration) falling++
      else bloomVel += s.vel.length
      if (!s.drop) break
      d = s.drop
      expect(d.y).toBeGreaterThanOrEqual(0.55 - 1e-9)
    }
    expect(falling).toBeGreaterThan(0)
    expect(bloomVel).toBeGreaterThan(0)
    expect(ink).toBeGreaterThan(0)
    expect(d.t).toBeLessThanOrEqual(d.duration + BLOOM_TIME + dt)
  })

  it('makes the idle drop lighter than the arrival drop', () => {
    const a = arrivalDrop(0.5, 0.5, 0.5)
    const i = idleDrop(0.5, 0.5, 0.5)
    expect(i.load).toBeLessThan(a.load)
    expect(i.size).toBeLessThan(a.size)
  })
})

describe('scheduleDrops', () => {
  const quiet = { active: false, dropFalling: false, dt: 1 }

  it('releases the arrival drop once progress passes the threshold, once', () => {
    let s = freshSchedule()
    let r = scheduleDrops(s, { ...quiet, progress: ARRIVE_AT - 0.01 })
    expect(r.release).toBeNull()
    r = scheduleDrops(r.schedule, { ...quiet, progress: ARRIVE_AT + 0.01 })
    expect(r.release).toBe('arrival')
    s = r.schedule
    r = scheduleDrops(s, { ...quiet, progress: 0.5, dt: 0.1 })
    expect(r.release).toBeNull()
  })

  it('releases at most one idle drop per visit, after a long still spell', () => {
    let s = scheduleDrops(freshSchedule(), { ...quiet, progress: 0.5 }).schedule
    const releases: string[] = []
    for (let t = 0; t < IDLE_DROP_AFTER * 4; t++) {
      const r = scheduleDrops(s, { ...quiet, progress: 0.5 })
      if (r.release) releases.push(r.release)
      s = r.schedule
    }
    expect(releases).toEqual(['idle'])
  })

  it('input resets the idle wait', () => {
    let s = scheduleDrops(freshSchedule(), { ...quiet, progress: 0.5 }).schedule
    for (let t = 0; t < IDLE_DROP_AFTER - 1; t++) s = scheduleDrops(s, { ...quiet, progress: 0.5 }).schedule
    s = scheduleDrops(s, { ...quiet, active: true, progress: 0.5 }).schedule
    expect(idleDropIn(s)).toBe(IDLE_DROP_AFTER)
    const r = scheduleDrops(s, { ...quiet, progress: 0.5 })
    expect(r.release).toBeNull()
  })

  it('leaving re-arms the arrival drop', () => {
    const spent = scheduleDrops(freshSchedule(), { ...quiet, progress: 0.5 }).schedule
    expect(scheduleDrops(spent, { ...quiet, progress: 0.5 }).release).not.toBe('arrival')
    const s = freshSchedule()
    expect(idleDropIn(s)).toBeNull()
    expect(scheduleDrops(s, { ...quiet, progress: 0.5 }).release).toBe('arrival')
  })
})

describe('hexToRgb01', () => {
  it('converts a canvas-normalised colour and rejects anything else', () => {
    expect(hexToRgb01('#ff0080')).toEqual([1, 0, 128 / 255])
    expect(hexToRgb01('rgb(1,2,3)')).toBeNull()
  })
})

describe('shaders', () => {
  it('hold no colour literals: ink colours come in as uniforms', () => {
    const all = VERTEX + Object.values(FRAGMENTS).join('\n')
    expect(all).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(FRAGMENTS.display).toContain('uniform vec3 uInk')
  })
})

describe('canSleep', () => {
  const clear = { level: 0, dropsFalling: 0, sinceMouse: Infinity }

  it('stops once the ink has cleared, nothing falls and no mouse is moving', () => {
    expect(canSleep(clear)).toBe(true)
    expect(canSleep({ ...clear, level: 0.1 })).toBe(false)
    expect(canSleep({ ...clear, dropsFalling: 1 })).toBe(false)
  })

  it('stays awake while a mouse that woke it is moving, so its thread can appear', () => {
    // A woken loop's first frame only settles the smoothed position (no
    // velocity, no ink); sleeping then would swallow every later move.
    expect(canSleep({ ...clear, sinceMouse: 0 })).toBe(false)
    expect(canSleep({ ...clear, sinceMouse: MOUSE_AWAKE / 2 })).toBe(false)
    expect(canSleep({ ...clear, sinceMouse: MOUSE_AWAKE })).toBe(true)
  })

  it('lets a moving mouse lay ink after waking a cleared loop', () => {
    // Replays the component's wake sequence: presence from 0, the first frame
    // snaps the smoothed pointer, later frames follow a cursor moving right.
    const dt = 1 / 60
    let presence = 0
    let sx = 100
    let px = 100
    let ink = 0
    let frames = 0
    for (let sinceMouse = 0; !canSleep({ level: ink, dropsFalling: 0, sinceMouse }); sinceMouse += dt) {
      frames++
      if (presence < 0.02) sx = px
      presence += (1 - presence) * (1 - Math.exp(-dt * 7))
      const psx = sx
      sx += (px - sx) * (1 - Math.exp(-dt * 20))
      const s = pointerSplats({
        ...basePointer,
        u0: psx / 1000,
        u1: sx / 1000,
        ux: (sx - psx) / dt / 1000,
        presence,
        dt,
      })
      ink += s.dye.reduce((a, d) => a + d.amount, 0)
      px += 12
      if (frames > 600) break
    }
    expect(ink).toBeGreaterThan(0)
  })
})

describe('inputActive', () => {
  it('counts only recent input, so a resting mouse lets the idle drop fall', () => {
    expect(inputActive(0)).toBe(true)
    expect(inputActive(INPUT_ACTIVE + 0.01)).toBe(false)
  })
})
