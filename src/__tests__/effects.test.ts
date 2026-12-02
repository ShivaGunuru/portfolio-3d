import { describe, expect, it } from 'vitest'

import { isPushing } from '../hero/heroTimeline'
import { INK_MAX_BLOBS, INK_RADIUS, pushBlobs, spawnAlong, stepBlobs } from '../effects/inkTrail'
import { MAGNET_MAX, MAGNET_RADIUS, magneticOffset } from '../effects/magnetic'

const rest = { left: 100, top: 100, width: 200, height: 50 }

describe('magneticOffset', () => {
  it('does nothing beyond the reach', () => {
    expect(magneticOffset(300 + MAGNET_RADIUS + 1, 125, rest)).toEqual({ x: 0, y: 0 })
    expect(magneticOffset(200, 100 - MAGNET_RADIUS - 1, rest)).toEqual({ x: 0, y: 0 })
  })

  it('is at rest with the pointer on the centre', () => {
    const o = magneticOffset(200, 125, rest)
    expect(Math.abs(o.x)).toBe(0)
    expect(Math.abs(o.y)).toBe(0)
  })

  it('leans toward the pointer and never past the cap', () => {
    const o = magneticOffset(295, 145, rest)
    expect(o.x).toBeGreaterThan(0)
    expect(o.y).toBeGreaterThan(0)
    for (let x = 0; x < 500; x += 7) {
      for (let y = 0; y < 300; y += 7) {
        const m = magneticOffset(x, y, rest)
        expect(Math.abs(m.x)).toBeLessThanOrEqual(MAGNET_MAX)
        expect(Math.abs(m.y)).toBeLessThanOrEqual(MAGNET_MAX)
      }
    }
  })

  it('fades out continuously toward the edge of the reach', () => {
    const near = magneticOffset(300 + MAGNET_RADIUS - 1, 125, rest)
    expect(near.x).toBeGreaterThan(0)
    expect(near.x).toBeLessThan(1)
  })
})

describe('ink trail', () => {
  it('decays and eventually empties', () => {
    let blobs = spawnAlong(0, 0, 100, 0)
    expect(blobs.every((b) => b.r === INK_RADIUS)).toBe(true)
    blobs = stepBlobs(blobs, 1 / 60)
    expect(blobs[0].r).toBeCloseTo(INK_RADIUS * 0.93)
    for (let i = 0; i < 120; i++) blobs = stepBlobs(blobs, 1 / 60)
    expect(blobs).toHaveLength(0)
  })

  it('is frame-rate independent', () => {
    const a = stepBlobs(stepBlobs([{ x: 0, y: 0, r: 20 }], 1 / 120), 1 / 120)
    const b = stepBlobs([{ x: 0, y: 0, r: 20 }], 1 / 60)
    expect(a[0].r).toBeCloseTo(b[0].r)
    expect(a[0].y).toBeCloseTo(b[0].y)
  })

  it('spaces blobs so they overlap into one stroke', () => {
    const blobs = spawnAlong(0, 0, 300, 0)
    for (let i = 1; i < blobs.length; i++) {
      expect(blobs[i].x - blobs[i - 1].x).toBeLessThan(INK_RADIUS)
    }
  })

  it('caps the number alive', () => {
    let blobs = spawnAlong(0, 0, 10, 0)
    for (let i = 0; i < 20; i++) blobs = pushBlobs(blobs, spawnAlong(0, 0, 1000, 0))
    expect(blobs.length).toBe(INK_MAX_BLOBS)
  })
})

describe('isPushing', () => {
  it('is false through the poster and true once the push starts', () => {
    expect(isPushing(0)).toBe(false)
    expect(isPushing(0.55)).toBe(false)
    expect(isPushing(0.56)).toBe(true)
    expect(isPushing(1)).toBe(true)
  })
})
