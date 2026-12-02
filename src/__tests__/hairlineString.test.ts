import { describe, expect, it } from 'vitest'

import {
  STRING_POINTS,
  STRING_REST,
  STRING_STEP_HZ,
  createString,
  crossed,
  energy,
  holdAt,
  indexAt,
  peak,
  stepString,
  tapAt,
} from '../effects/hairlineString'

describe('header string', () => {
  it('holds as straight lines from each fixed end to the grip', () => {
    const s = createString()
    holdAt(s, 60, 20)
    expect(s.y[0]).toBe(0)
    expect(s.y[STRING_POINTS - 1]).toBe(0)
    expect(s.y[60]).toBeCloseTo(20)
    expect(s.y[30]).toBeCloseTo(10)
    expect(peak(s)).toBeCloseTo(20)
  })

  it('starts from rest when let go, then rings', () => {
    const s = createString()
    holdAt(s, 90, 15)
    expect(energy(s)).toBeGreaterThan(0)
    const before = s.y[90]
    stepString(s)
    expect(s.y[90]).toBeLessThanOrEqual(before)
  })

  it('keeps its ends fixed and never grows', () => {
    const s = createString()
    holdAt(s, 40, 22)
    let max = peak(s)
    for (let i = 0; i < 2000; i++) {
      stepString(s)
      expect(s.y[0]).toBe(0)
      expect(s.y[STRING_POINTS - 1]).toBe(0)
      max = Math.max(max, peak(s))
    }
    expect(max).toBeLessThan(22.5)
  })

  it('settles within a few seconds, so the loop stops', () => {
    const s = createString()
    holdAt(s, 90, 22)
    let steps = 0
    while (energy(s) > STRING_REST && steps < STRING_STEP_HZ * 10) {
      stepString(s)
      steps++
    }
    expect(steps / STRING_STEP_HZ).toBeLessThan(6)
  })

  it('a tap stays local and small', () => {
    const s = createString()
    tapAt(s, 100, 2.6)
    expect(s.y[100]).toBeCloseTo(2.6)
    expect(Math.abs(s.y[80])).toBeLessThan(0.01)
  })

  it('a tap is an impulse: the swing is ~6x its size, and the touch pluck stays inside the pull limit', () => {
    for (const [amp, lo, hi] of [
      [2.6, 14, 18], // hover tap (TAP)
      [3, 16, 21], // finger tap (TOUCH_PLUCK)
    ]) {
      const s = createString()
      tapAt(s, 90, amp)
      let max = 0
      for (let i = 0; i < 240; i++) {
        stepString(s)
        max = Math.max(max, peak(s))
      }
      expect(max).toBeGreaterThan(lo)
      expect(max).toBeLessThan(hi)
    }
  })

  it('maps x to an inner point', () => {
    expect(indexAt(0, 1000)).toBe(1)
    expect(indexAt(1000, 1000)).toBe(STRING_POINTS - 2)
    expect(indexAt(500, 1000)).toBe(Math.round((STRING_POINTS - 1) / 2))
  })

  it('catches only on a real crossing', () => {
    expect(crossed(null, -3)).toBe(false)
    expect(crossed(-4, 3)).toBe(true)
    expect(crossed(3, 6)).toBe(false)
    expect(crossed(-35, 35)).toBe(false)
  })
})
