import { describe, expect, it } from 'vitest'

import {
  CLUSTER_CENTRES,
  EMBED_K,
  REDUCED_PROGRESS,
  buildCloud,
  cameraDistance,
  DIST_FAR,
  DIST_NEAR,
  dollyAmount,
  ghostQuery,
  mulberry32,
  nearestK,
  offerNearest,
  pointArrival,
  resetNearest,
  scrollProgress,
  springStep,
  stageTicks,
  trainAmount,
} from '../effects/embedding'

describe('mulberry32', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    for (let i = 0; i < 200; i++) {
      const v = a()
      expect(v).toBe(b())
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
    expect(mulberry32(8)()).not.toBe(mulberry32(7)())
  })
})

describe('buildCloud', () => {
  it('is identical for the same seed', () => {
    const a = buildCloud(500)
    const b = buildCloud(500)
    expect(Array.from(a.trained)).toEqual(Array.from(b.trained))
    expect(Array.from(a.clusterId)).toEqual(Array.from(b.clusterId))
  })

  it('puts noise inside the unit ball and every cluster to use', () => {
    const c = buildCloud(2000)
    for (let i = 0; i < c.n; i++) {
      const [x, y, z] = [c.noise[i * 3], c.noise[i * 3 + 1], c.noise[i * 3 + 2]]
      expect(x * x + y * y + z * z).toBeLessThanOrEqual(1 + 1e-6)
      expect(c.delay[i]).toBeGreaterThanOrEqual(0)
      expect(c.delay[i]).toBeLessThanOrEqual(1)
    }
    const counts = [0, 0, 0, 0]
    for (const id of c.clusterId) counts[id]++
    for (const n of counts) expect(n).toBeGreaterThan(300)
  })

  it('lands each cluster near its centre, so the four read as separate', () => {
    const c = buildCloud(3000)
    for (let k = 0; k < 4; k++) {
      const d = Math.hypot(
        c.centroids[k * 3] - CLUSTER_CENTRES[k][0],
        c.centroids[k * 3 + 1] - CLUSTER_CENTRES[k][1],
        c.centroids[k * 3 + 2] - CLUSTER_CENTRES[k][2],
      )
      expect(d).toBeLessThan(0.15)
    }
  })

  it('caps clusters at the number of centres and uses only that many', () => {
    expect(buildCloud(100, 9).clusters).toBe(CLUSTER_CENTRES.length)
    const two = buildCloud(400, 2)
    expect(two.clusters).toBe(2)
    expect(Math.max(...two.clusterId)).toBeLessThanOrEqual(1)
  })
})

describe('scroll stages', () => {
  it('maps the box through the viewport to 0..1', () => {
    expect(scrollProgress(800, 400, 800)).toBe(0)
    expect(scrollProgress(-400, 400, 800)).toBe(1)
    expect(scrollProgress(200, 400, 800)).toBeCloseTo(0.5)
    expect(scrollProgress(2000, 400, 800)).toBe(0)
  })

  it('is noise, then clusters, then the dolly, in order', () => {
    expect(trainAmount(0.2)).toBe(0)
    expect(trainAmount(0.65)).toBe(1)
    expect(dollyAmount(0.6)).toBe(0)
    expect(dollyAmount(0.92)).toBe(1)
    expect(cameraDistance(0)).toBe(DIST_FAR)
    expect(cameraDistance(1)).toBeCloseTo(DIST_NEAR)
    expect(stageTicks(0)).toEqual([0, 0, 0])
    expect(stageTicks(1)).toEqual([1, 1, 1])
  })

  it('has every point arrived and no dolly in the reduced-motion still', () => {
    for (const delay of [0, 0.5, 1]) expect(pointArrival(REDUCED_PROGRESS, delay)).toBe(1)
    expect(trainAmount(REDUCED_PROGRESS)).toBe(1)
    expect(dollyAmount(REDUCED_PROGRESS)).toBe(0)
  })

  it('staggers points by delay', () => {
    expect(pointArrival(0.4, 0)).toBeGreaterThan(pointArrival(0.4, 1))
  })
})

describe('nearest-k', () => {
  it('returns the k nearest, nearest first', () => {
    const xs = [10, 0, 5, 100, 1, 2, 50]
    const ys = [0, 0, 0, 0, 0, 0, 0]
    expect(nearestK(xs, ys, 0, 0, EMBED_K)).toEqual([1, 4, 5, 2, 0])
  })

  it('returns fewer when there are fewer points', () => {
    expect(nearestK([3, 1], [0, 0], 0, 0, 5)).toEqual([1, 0])
  })

  it('keeps raw distance alongside a weighted score', () => {
    const ids = new Int32Array(2)
    const scores = new Float32Array(2)
    const raw = new Float32Array(2)
    resetNearest(ids, scores, raw)
    expect(offerNearest(ids, scores, raw, 7, 10, 4)).toBe(true)
    expect(offerNearest(ids, scores, raw, 8, 5, 9)).toBe(true)
    expect(offerNearest(ids, scores, raw, 9, 50, 1)).toBe(false)
    expect(Array.from(ids)).toEqual([8, 7])
    expect(Array.from(raw)).toEqual([9, 4])
  })
})

describe('ghostQuery', () => {
  it('keeps the idle query inside the box and moving', () => {
    const W = 560
    const H = 448
    let moved = false
    let prev = ghostQuery(0, W, H)
    for (let t = 0; t < 600; t += 0.25) {
      const [x, y] = ghostQuery(t, W, H)
      expect(Math.abs(x)).toBeLessThan(W / 2)
      expect(Math.abs(y)).toBeLessThan(H / 2)
      if (Math.hypot(x - prev[0], y - prev[1]) > 0.5) moved = true
      prev = [x, y]
    }
    expect(moved).toBe(true)
  })
})

describe('springStep', () => {
  it('settles on the target without diverging, even on a long frame', () => {
    const s = new Float64Array(2)
    for (let i = 0; i < 300; i++) springStep(s, 0, 10, 120, 1, 0.05)
    expect(s[0]).toBeCloseTo(10, 3)
  })
})
