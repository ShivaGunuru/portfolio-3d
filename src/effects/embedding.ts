/**
 * Pure maths for the About section's embedding constellation
 * (`src/components/EmbeddingField.tsx`): a seeded point cloud that starts as
 * noise in a sphere and trains into one cluster per project, the scroll stages
 * that drive it, and the nearest-k retrieval the pointer runs against it.
 * No DOM, no WebGL: everything here is tested in `embedding.test.ts`.
 */

/** Neighbours retrieved per query. */
export const EMBED_K = 5
/** Point counts. Phones get the lighter cloud, and so does the 2D fallback. */
export const EMBED_POINTS = 2000
export const EMBED_POINTS_LIGHT = 1200
/** Below this viewport width the light cloud is used. */
export const EMBED_LIGHT_BELOW = 768
/** Sharper than this costs fill rate and buys nothing at 2px points. */
export const EMBED_MAX_DPR = 1.5
export const EMBED_SEED = 20231

/** Where each cluster sits once trained, in a unit-ish cube. */
export const CLUSTER_CENTRES: readonly (readonly [number, number, number])[] = [
  [-0.6, 0.24, 0.1],
  [0.55, 0.32, -0.2],
  [0.16, -0.5, 0.4],
  [-0.2, -0.36, -0.55],
]
const CLUSTER_WEIGHTS = [0.3, 0.24, 0.24, 0.22]

/** Camera distance before and after the dolly into a cluster. */
export const DIST_FAR = 3.2
export const DIST_NEAR = 1.12

/* ---------------------------------------------------------------- helpers */

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

export function smoothstep(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

/** Frame-rate independent blend factor for exponential smoothing. */
export const expoBlend = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** Deterministic PRNG, so every visitor sees the same constellation. */
export function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Damped spring on an `[x, v]` pair stored at `state[i]`, `state[i + 1]`,
 * substepped so a long frame cannot make it diverge.
 */
export function springStep(state: Float64Array, i: number, target: number, k: number, zeta: number, dt: number) {
  const c = 2 * zeta * Math.sqrt(k)
  let n = Math.max(1, Math.ceil(dt / 0.008))
  const h = dt / n
  let x = state[i]
  let v = state[i + 1]
  while (n--) {
    v += (k * (target - x) - c * v) * h
    x += v * h
  }
  state[i] = x
  state[i + 1] = v
}

export function springSnap(state: Float64Array, i: number, target: number) {
  state[i] = target
  state[i + 1] = 0
}

/* ------------------------------------------------------------------ cloud */

export interface Cloud {
  n: number
  clusters: number
  /** Untrained positions: uniform in the unit ball. xyz per point. */
  noise: Float32Array
  /** Trained positions: elongated filaments around a cluster centre. */
  trained: Float32Array
  /** Bezier control point between the two, bent by a curl-like field. */
  control: Float32Array
  /** 0..1, how late each point sets off when training starts. */
  delay: Float32Array
  /** Three drift phases per point. */
  phase: Float32Array
  clusterId: Uint8Array
  /** Measured mean of each cluster's trained positions. xyz per cluster. */
  centroids: Float32Array
}

/**
 * The seeded cloud. Each cluster is three elongated sub-filaments, the way a
 * real UMAP projection of embeddings tends to look, with 5% loose outliers.
 * `clusters` is capped at the number of centres (four, one per project).
 */
export function buildCloud(n: number, clusters: number = CLUSTER_CENTRES.length, seed: number = EMBED_SEED): Cloud {
  const nc = Math.max(1, Math.min(CLUSTER_CENTRES.length, Math.floor(clusters)))
  const rnd = mulberry32(seed)
  const gauss = () => {
    const u = 1 - rnd()
    const v = rnd()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v)
  }
  const weightSum = CLUSTER_WEIGHTS.slice(0, nc).reduce((s, w) => s + w, 0)
  const weights = CLUSTER_WEIGHTS.slice(0, nc).map((w) => w / weightSum)

  const subs: { x: number; y: number; z: number; ax: number; ay: number; az: number; len: number; wid: number }[][] = []
  for (let c = 0; c < nc; c++) {
    const centre = CLUSTER_CENTRES[c]
    const arr = []
    for (let s = 0; s < 3; s++) {
      const ax = gauss()
      const ay = gauss()
      const az = gauss()
      const al = Math.sqrt(ax * ax + ay * ay + az * az) || 1
      arr.push({
        x: centre[0] + gauss() * 0.1,
        y: centre[1] + gauss() * 0.1,
        z: centre[2] + gauss() * 0.1,
        ax: ax / al,
        ay: ay / al,
        az: az / al,
        len: 0.09 + rnd() * 0.07,
        wid: 0.03 + rnd() * 0.025,
      })
    }
    subs.push(arr)
  }

  const noise = new Float32Array(n * 3)
  const trained = new Float32Array(n * 3)
  const control = new Float32Array(n * 3)
  const delay = new Float32Array(n)
  const phase = new Float32Array(n * 3)
  const clusterId = new Uint8Array(n)
  const sum = new Float64Array(nc * 3)
  const count = new Float64Array(nc)

  for (let i = 0; i < n; i++) {
    const i3 = i * 3
    let x: number, y: number, z: number
    do {
      x = rnd() * 2 - 1
      y = rnd() * 2 - 1
      z = rnd() * 2 - 1
    } while (x * x + y * y + z * z > 1)
    noise[i3] = x
    noise[i3 + 1] = y
    noise[i3 + 2] = z

    const r = rnd()
    let cc = 0
    let acc = weights[0]
    while (r > acc && cc < nc - 1) acc += weights[++cc]
    clusterId[i] = cc
    const sb = subs[cc][(rnd() * 3) | 0]
    const l = gauss() * sb.len
    const w = sb.wid
    let bx = sb.x + sb.ax * l + gauss() * w
    let by = sb.y + sb.ay * l + gauss() * w
    let bz = sb.z + sb.az * l + gauss() * w
    if (rnd() < 0.05) {
      const centre = CLUSTER_CENTRES[cc]
      bx = centre[0] + gauss() * 0.26
      by = centre[1] + gauss() * 0.26
      bz = centre[2] + gauss() * 0.26
    }
    trained[i3] = bx
    trained[i3 + 1] = by
    trained[i3 + 2] = bz
    sum[cc * 3] += bx
    sum[cc * 3 + 1] += by
    sum[cc * 3 + 2] += bz
    count[cc]++

    const dx = bx - x
    const dy = by - y
    const dz = bz - z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    delay[i] = clamp01(d * 0.42 + rnd() * 0.42)

    // Control point bent by an analytic curl-like field, so paths swirl together.
    const mx = (x + bx) * 0.5
    const my = (y + by) * 0.5
    const mz = (z + bz) * 0.5
    const cx = 1.15 * Math.cos(2.3 * my + 2.7) - 1.5 * Math.cos(1.5 * mz + 2.1)
    const cy = 1.05 * Math.cos(2.1 * mz + 1.9) - 1.7 * Math.cos(1.7 * mx + 1.3)
    const cz = 0.95 * Math.cos(1.9 * mx + 0.4) - 1.3 * Math.cos(1.3 * my + 0.7)
    const amp = 0.16 + d * 0.12
    control[i3] = mx + cx * amp
    control[i3 + 1] = my + cy * amp
    control[i3 + 2] = mz + cz * amp

    phase[i3] = rnd() * 6.2832
    phase[i3 + 1] = rnd() * 6.2832
    phase[i3 + 2] = rnd() * 6.2832
  }

  const centroids = new Float32Array(nc * 3)
  for (let c = 0; c < nc; c++) {
    const k = count[c] || 1
    centroids[c * 3] = sum[c * 3] / k
    centroids[c * 3 + 1] = sum[c * 3 + 1] / k
    centroids[c * 3 + 2] = sum[c * 3 + 2] / k
  }

  return { n, clusters: nc, noise, trained, control, delay, phase, clusterId, centroids }
}

/* ----------------------------------------------------------------- stages */

/**
 * Progress of a box through the viewport: 0 as its top enters at the bottom,
 * 1 as its bottom leaves at the top. One rect read gives all three inputs.
 */
export function scrollProgress(top: number, height: number, viewportHeight: number) {
  const vh = viewportHeight || 1
  return clamp01((vh - top) / (vh + height))
}

/** Noise until 0.3, clusters by 0.65, dolly into the focused cluster by 0.92. */
export const STAGE_TRAIN_START = 0.3
export const STAGE_TRAIN_SPAN = 0.35
export const STAGE_DOLLY_START = 0.65
export const STAGE_DOLLY_SPAN = 0.27

/** The still frame shown under reduced motion: clusters formed, no dolly. */
export const REDUCED_PROGRESS = STAGE_DOLLY_START

/** 0..1 how far the cloud as a whole has trained (centroid scale). */
export const trainAmount = (p: number) => easeInOut(clamp01((p - STAGE_TRAIN_START) / STAGE_TRAIN_SPAN))

/** 0..1 how far the camera has dollied into the focused cluster. */
export const dollyAmount = (p: number) => easeInOut(clamp01((p - STAGE_DOLLY_START) / STAGE_DOLLY_SPAN))

/** 0..1 one point's own journey from noise to cluster, staggered by its delay. */
export const pointArrival = (p: number, delay: number) =>
  easeInOut(clamp01((p - STAGE_TRAIN_START - delay * 0.15) / 0.2))

/** Fill of the three stage ticks drawn in the corner. */
export function stageTicks(p: number): [number, number, number] {
  return [
    clamp01(p / STAGE_TRAIN_START),
    clamp01((p - STAGE_TRAIN_START) / STAGE_TRAIN_SPAN),
    clamp01((p - STAGE_DOLLY_START) / STAGE_DOLLY_SPAN),
  ]
}

/** Camera distance for a dolly amount. */
export const cameraDistance = (dolly: number) => DIST_FAR + (DIST_NEAR - DIST_FAR) * dolly

/**
 * The idle query: a slow Lissajous orbit around the box centre, in pixels,
 * used while no pointer is present.
 */
export function ghostQuery(t: number, width: number, height: number): [number, number] {
  return [
    width * (0.25 * Math.cos(t * 0.19) + 0.07 * Math.sin(t * 0.53 + 1.0)),
    height * (0.22 * Math.sin(t * 0.27 + 0.4) + 0.06 * Math.cos(t * 0.71)),
  ]
}

/* -------------------------------------------------------------- nearest-k */

/** Empties a top-k set held in three parallel arrays of length k. */
export function resetNearest(ids: Int32Array, scores: Float32Array, raw: Float32Array) {
  ids.fill(-1)
  scores.fill(1e12)
  raw.fill(1e12)
}

/**
 * Offers candidate `id` with ranking `score` (lower is nearer) and its raw
 * squared distance. Keeps the arrays sorted ascending by score, allocation
 * free. Returns whether the candidate made the set.
 */
export function offerNearest(
  ids: Int32Array,
  scores: Float32Array,
  raw: Float32Array,
  id: number,
  score: number,
  rawD2: number,
): boolean {
  const k = ids.length
  if (!(score < scores[k - 1])) return false
  let j = k - 1
  while (j > 0 && scores[j - 1] > score) {
    scores[j] = scores[j - 1]
    ids[j] = ids[j - 1]
    raw[j] = raw[j - 1]
    j--
  }
  scores[j] = score
  ids[j] = id
  raw[j] = rawD2
  return true
}

/** Convenience over offerNearest: the k nearest 2D points to (qx, qy), nearest first. */
export function nearestK(xs: ArrayLike<number>, ys: ArrayLike<number>, qx: number, qy: number, k: number): number[] {
  const ids = new Int32Array(k)
  const scores = new Float32Array(k)
  const raw = new Float32Array(k)
  resetNearest(ids, scores, raw)
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - qx
    const dy = ys[i] - qy
    const d2 = dx * dx + dy * dy
    offerNearest(ids, scores, raw, i, d2, d2)
  }
  return Array.from(ids).filter((i) => i >= 0)
}
