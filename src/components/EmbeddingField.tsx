import { useEffect, useRef } from 'react'

import {
  EMBED_K,
  EMBED_LIGHT_BELOW,
  EMBED_MAX_DPR,
  EMBED_POINTS,
  EMBED_POINTS_LIGHT,
  DIST_FAR,
  REDUCED_PROGRESS,
  buildCloud,
  cameraDistance,
  clamp01,
  dollyAmount,
  easeOut,
  expoBlend,
  ghostQuery,
  offerNearest,
  pointArrival,
  resetNearest,
  scrollProgress,
  smoothstep,
  springSnap,
  springStep,
  stageTicks,
  trainAmount,
  type Cloud,
} from '../effects/embedding'
import { chime } from '../audio/sfx'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'

type Rgb = [number, number, number]

/** A token's colour as 0..1 floats, normalised through a canvas fillStyle. */
function readRgb(ctx: CanvasRenderingContext2D, raw: string): Rgb | null {
  if (!raw) return null
  // Reset to a value that does not normalise to hex, so an unparseable token
  // reads as null rather than as the previous colour.
  ctx.fillStyle = 'transparent'
  ctx.fillStyle = raw
  const hex = String(ctx.fillStyle)
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

const VERT =
  'attribute vec4 a;varying float g;varying float s;' +
  'void main(){gl_Position=vec4(a.xy,0.0,1.0);gl_PointSize=a.z;g=a.w;s=max(a.z,1.0);}'
// g is 0 for full ink (fg) and 1 for page (bg). With MIN blending, ink on a
// lighter page is order independent, so no depth sort is needed.
const FRAG =
  'precision mediump float;varying float g;varying float s;uniform float m;uniform vec3 uFg;uniform vec3 uBg;' +
  'void main(){vec2 c=gl_PointCoord-0.5;float r=length(c)*2.0;float aa=min(1.0,1.8/s);' +
  'float e=1.0-smoothstep(1.0-aa,1.0,r);if(e<=0.0)discard;vec3 ink=mix(uFg,uBg,g);' +
  'if(m>0.5){gl_FragColor=vec4(mix(uBg,ink,e),1.0);}else{gl_FragColor=vec4(ink,e);}}'

// Spring slots in one Float64Array: [x, v] pairs.
const Q_X = 0
const Q_Y = 2
const YAW = 4
const PIT = 6
const TCX = 8
const TCY = 10
const TCZ = 12
const LBX = 14
const LBY = 16
const RAD = 18
const SLOTS = 10
const GREYS = 8

/**
 * The About section's embedding constellation: a seeded point cloud that, as
 * the box scrolls through the viewport, trains from noise into one cluster per
 * project, then dollies into the cluster nearest the query. The pointer (or a
 * dragged finger) is the query: its five nearest points light up, threads run
 * to them, and the best match carries the accent and its project's title. With
 * no pointer, a ghost query drifts on its own.
 *
 * Points are WebGL; the query, threads and label are a 2D canvas on top (which
 * also draws the points if WebGL is unavailable or its context is lost). The
 * one layout read is the box's rect, once per frame, inside rAF. Under reduced
 * motion it draws one still frame, clusters formed, and listens to nothing.
 */
export function EmbeddingField({ titles }: { titles: readonly string[] }) {
  const reduced = usePrefersReducedMotion()
  const boxRef = useRef<HTMLDivElement>(null)
  const glRef = useRef<HTMLCanvasElement>(null)
  const ovRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const box = boxRef.current
    const glc = glRef.current
    const ovc = ovRef.current
    const ctx = ovc?.getContext('2d')
    if (!box || !glc || !ovc || !ctx) return

    const root = getComputedStyle(document.documentElement)
    const token = (name: string) => root.getPropertyValue(name).trim()
    const INK = token('--color-fg')
    const EDGE = token('--color-edge')
    const ACCENT = token('--color-accent')
    const BG = token('--color-bg')
    // No fallback family here: font names live only in index.css. An empty
    // token leaves the canvas on its default face, which still draws.
    const MONO = token('--font-mono')
    const fgRgb = readRgb(ctx, INK)
    const bgRgb = readRgb(ctx, BG)
    if (!fgRgb || !bgRgb) return
    // Grey ramp for the 2D fallback, mixed from the two tokens.
    const ramp: string[] = []
    for (let b = 0; b < GREYS; b++) {
      const t = (b + 0.5) / GREYS
      const ch = (i: number) => Math.round(255 * (fgRgb[i] + (bgRgb[i] - fgRgb[i]) * t))
      ramp.push(`rgb(${ch(0)},${ch(1)},${ch(2)})`)
    }

    const K = EMBED_K
    let W = 0
    let H = 0
    let DPR = 1
    let F = 1

    /* ----------------------------------------------------------- cloud */
    let cloud: Cloud | null = null
    let N = 0
    let OUT = new Float32Array(0)
    let SX = new Float32Array(0)
    let SY = new Float32Array(0)
    let SS = new Float32Array(0)
    let EP = new Float32Array(0)
    let HL = new Float32Array(0)
    // sin and cos of each point's three drift phases, computed once per cloud,
    // so the per-frame drift is sin(T*f + ph) = sin(T*f)cos(ph) + cos(T*f)sin(ph):
    // 3 trig calls per frame instead of 3 per point (9000 at desktop density).
    let PHS = new Float32Array(0)
    let PHC = new Float32Array(0)
    let ISTOP = new Uint8Array(0)
    let VIS = new Uint8Array(0)
    const S = new Float64Array(24)
    const slotId = new Int32Array(SLOTS).fill(-1)
    const slotT = new Float32Array(SLOTS)
    const slotA = new Float32Array(SLOTS)
    const slotLive = new Uint8Array(SLOTS)
    const bestI = new Int32Array(K)
    const bestD = new Float32Array(K)
    const bestR = new Float32Array(K)
    const prevTop = new Int32Array(K).fill(-1)
    const dustC = new Float32Array(4)
    const PR = new Float32Array(3)
    const rot = new Float32Array(5)

    /* ---------------------------------------------------------- WebGL */
    let gl: WebGLRenderingContext | null = null
    let glOK = false
    let program: WebGLProgram | null = null
    let buffer: WebGLBuffer | null = null
    const shaders: WebGLShader[] = []

    // An opaque GL canvas that never drew (or lost its context) can show black,
    // so it is hidden whenever the 2D fallback is drawing the points instead.
    const showGL = () => {
      glc.style.visibility = glOK ? '' : 'hidden'
    }
    const initGL = () => {
      glOK = false
      try {
        gl = glc.getContext('webgl', {
          antialias: false,
          alpha: false,
          depth: false,
          stencil: false,
          premultipliedAlpha: false,
          powerPreference: 'low-power',
        })
      } catch {
        gl = null
      }
      if (!gl) return
      const g = gl
      const compile = (type: number, src: string) => {
        const o = g.createShader(type)
        if (!o) return null
        g.shaderSource(o, src)
        g.compileShader(o)
        shaders.push(o)
        return g.getShaderParameter(o, g.COMPILE_STATUS) ? o : null
      }
      const v = compile(g.VERTEX_SHADER, VERT)
      const f = compile(g.FRAGMENT_SHADER, FRAG)
      const pr = v && f ? g.createProgram() : null
      if (!v || !f || !pr) return
      program = pr
      g.attachShader(pr, v)
      g.attachShader(pr, f)
      g.linkProgram(pr)
      if (!g.getProgramParameter(pr, g.LINK_STATUS)) return
      g.useProgram(pr)
      buffer = g.createBuffer()
      g.bindBuffer(g.ARRAY_BUFFER, buffer)
      const loc = g.getAttribLocation(pr, 'a')
      g.enableVertexAttribArray(loc)
      g.vertexAttribPointer(loc, 4, g.FLOAT, false, 0, 0)
      const minExt = g.getExtension('EXT_blend_minmax')
      g.enable(g.BLEND)
      if (minExt) {
        g.blendEquation(minExt.MIN_EXT)
        g.blendFunc(g.ONE, g.ONE)
      } else {
        g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA)
      }
      g.uniform1f(g.getUniformLocation(pr, 'm'), minExt ? 1 : 0)
      g.uniform3f(g.getUniformLocation(pr, 'uFg'), fgRgb[0], fgRgb[1], fgRgb[2])
      g.uniform3f(g.getUniformLocation(pr, 'uBg'), bgRgb[0], bgRgb[1], bgRgb[2])
      g.clearColor(bgRgb[0], bgRgb[1], bgRgb[2], 1)
      if (OUT.length) g.bufferData(g.ARRAY_BUFFER, OUT.byteLength, g.DYNAMIC_DRAW)
      glOK = true
    }

    const setCloud = (n: number) => {
      cloud = buildCloud(n, titles.length)
      N = n
      OUT = new Float32Array(n * 4)
      SX = new Float32Array(n)
      SY = new Float32Array(n)
      SS = new Float32Array(n)
      EP = new Float32Array(n)
      HL = new Float32Array(n)
      PHS = new Float32Array(n * 3)
      PHC = new Float32Array(n * 3)
      for (let j = 0; j < n * 3; j++) {
        PHS[j] = Math.sin(cloud.phase[j])
        PHC[j] = Math.cos(cloud.phase[j])
      }
      ISTOP = new Uint8Array(n)
      VIS = new Uint8Array(n)
      prevTop.fill(-1)
      slotId.fill(-1)
      slotA.fill(0)
      slotT.fill(0)
      if (glOK && gl) gl.bufferData(gl.ARRAY_BUFFER, OUT.byteLength, gl.DYNAMIC_DRAW)
    }

    /* -------------------------------------------------------- pointer */
    // Handlers only store coordinates; the rect is read in the frame.
    let ptrX = -1e5
    let ptrY = -1e5
    let ptrActive = false
    let touchMode = false
    let touchDown = 0
    let lastTouch = 0

    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      ptrX = e.clientX
      ptrY = e.clientY
      ptrActive = true
      touchMode = false
    }
    // On window, not the box: a touch's events stay with the element it began
    // on, and pointer events cancel once the drag becomes a scroll.
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0]
      if (t) {
        ptrX = t.clientX
        ptrY = t.clientY
        ptrActive = true
        touchMode = true
        lastTouch = performance.now()
      }
      touchDown = e.touches.length
    }
    const onTouchEnd = (e: TouchEvent) => {
      touchDown = e.touches.length
      lastTouch = performance.now()
    }
    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) ptrActive = false
    }
    const onBlur = () => {
      if (!touchMode) ptrActive = false
    }

    /* ---------------------------------------------------------- frame */
    let T = 0
    let last = 0
    let pS = 0.5
    let presS = 0
    let autoYaw = 0
    let dE = 0
    let focus = 0
    let focusHold = 0
    let focusCand = 0
    let labTitle = ''
    let labAlpha = 0
    let labSnapped = false

    const project = (x: number, y: number, z: number) => {
      x -= S[TCX]
      y -= S[TCY]
      z -= S[TCZ]
      const x1 = rot[0] * x + rot[1] * z
      const z1 = -rot[1] * x + rot[0] * z
      const y2 = rot[2] * y - rot[3] * z1
      const z2 = rot[3] * y + rot[2] * z1
      const zc = rot[4] - z2
      PR[0] = (x1 * F) / zc
      PR[1] = (-y2 * F) / zc
      PR[2] = zc
    }

    const renderFrame = (now: number, snap: boolean) => {
      const dt = snap ? 1 / 60 : Math.min(0.05, Math.max(0.0005, (now - last) / 1000))
      last = now
      T += dt
      const c3 = cloud
      if (!W || !H || !N || !c3) return
      const nc = c3.clusters

      // The single layout read per frame.
      const r = box.getBoundingClientRect()
      const pRaw = reduced ? REDUCED_PROGRESS : scrollProgress(r.top, r.height, window.innerHeight)
      pS = snap ? pRaw : pS + (pRaw - pS) * expoBlend(4.5, dt)

      // Pointer presence, tracked up to 150px outside the box.
      if (touchMode && touchDown === 0 && now - lastTouch > 1600) ptrActive = false
      const lx = ptrX - (r.left + r.width / 2)
      const ly = ptrY - (r.top + r.height / 2)
      let presT = 0
      if (ptrActive && !reduced) {
        const ox = Math.max(0, Math.abs(lx) - r.width / 2)
        const oy = Math.max(0, Math.abs(ly) - r.height / 2)
        presT = 1 - smoothstep(0, 150, Math.sqrt(ox * ox + oy * oy))
      }
      presS = snap ? presT : presS + (presT - presS) * expoBlend(presT > presS ? 5 : 1.6, dt)

      const [gx, gy] = ghostQuery(T, W, H)
      const px = Math.max(-W / 2 + 8, Math.min(W / 2 - 8, lx))
      const py = Math.max(-H / 2 + 8, Math.min(H / 2 - 8, ly))
      const qxT = gx + (px - gx) * presS
      const qyT = gy + (py - gy) * presS
      if (snap) {
        springSnap(S, Q_X, qxT)
        springSnap(S, Q_Y, qyT)
      } else {
        springStep(S, Q_X, qxT, 120, 1, dt)
        springStep(S, Q_Y, qyT, 120, 1, dt)
      }
      const qx = S[Q_X]
      const qy = S[Q_Y]

      const trainE = trainAmount(pS)
      dE = dollyAmount(pS)

      // Parallax rotation with inertia (slightly underdamped).
      const nx = qx / (W / 2)
      const ny = qy / (H / 2)
      if (snap) {
        springSnap(S, YAW, nx * 0.5)
        springSnap(S, PIT, ny * 0.3)
      } else {
        springStep(S, YAW, nx * 0.5, 16, 0.72, dt)
        springStep(S, PIT, ny * 0.3, 16, 0.72, dt)
      }
      if (!reduced) autoYaw += dt * (0.07 - 0.05 * dE)
      const yaw = autoYaw + S[YAW]
      const pitch = 0.2 + S[PIT]
      rot[0] = Math.cos(yaw)
      rot[1] = Math.sin(yaw)
      rot[2] = Math.cos(pitch)
      rot[3] = Math.sin(pitch)
      const dist = cameraDistance(dE)
      rot[4] = dist

      // Focus cluster: nearest the query, with hysteresis while dollied in.
      const CENTR = c3.centroids
      let cand = focus
      let cbest = 1e12
      for (let c = 0; c < nc; c++) {
        project(CENTR[c * 3] * trainE, CENTR[c * 3 + 1] * trainE, CENTR[c * 3 + 2] * trainE)
        const ddx = PR[0] - qx
        const ddy = PR[1] - qy
        const dd = ddx * ddx + ddy * ddy
        if (dd < cbest) {
          cbest = dd
          cand = c
        }
      }
      if (presS > 0.4 || snap) {
        if (cand !== focus) {
          if (cand !== focusCand) {
            focusCand = cand
            focusHold = 0
          }
          focusHold += dt
          if (dE < 0.04 || focusHold > 0.8 || snap) {
            focus = cand
            focusHold = 0
          }
        } else focusHold = 0
      }
      const tx = CENTR[focus * 3] * dE
      const ty = CENTR[focus * 3 + 1] * dE
      const tz = CENTR[focus * 3 + 2] * dE
      if (snap) {
        springSnap(S, TCX, tx)
        springSnap(S, TCY, ty)
        springSnap(S, TCZ, tz)
      } else {
        springStep(S, TCX, tx, 9, 1, dt)
        springStep(S, TCY, ty, 9, 1, dt)
        springStep(S, TCZ, tz, 9, 1, dt)
      }
      const kd = snap ? 1 : expoBlend(3, dt)
      for (let c = 0; c < nc; c++) dustC[c] += ((c === focus ? 0 : dE) - dustC[c]) * kd

      // Per-point pass: position, projection, shading, lens, nearest-k.
      const { noise: A, trained: B, control: C, delay: DEL, clusterId: CID } = c3
      const baseSize = W < 420 ? 2.1 : 2.4
      const hlUp = snap ? 1 : expoBlend(11, dt)
      const hlDn = snap ? 1 : expoBlend(4, dt)
      const LR = Math.min(W, H) * 0.16
      const invLR2 = 1 / (LR * LR)
      const vxk = Math.max(-1, Math.min(1, S[Q_X + 1] / 1500))
      const vyk = Math.max(-1, Math.min(1, S[Q_Y + 1] / 1500))
      const c0 = rot[0]
      const s0 = rot[1]
      const c1 = rot[2]
      const s1 = rot[3]
      const tcx = S[TCX]
      const tcy = S[TCY]
      const tcz = S[TCZ]
      const W2 = W / 2
      const H2 = H / 2
      resetNearest(bestI, bestD, bestR)
      const Tt = reduced ? 2.0 : T
      const minDev = 1.5 / DPR
      const sA = Math.sin(Tt * 0.61)
      const cA = Math.cos(Tt * 0.61)
      const sB = Math.sin(Tt * 0.53)
      const cB = Math.cos(Tt * 0.53)
      const sC = Math.sin(Tt * 0.47)
      const cC = Math.cos(Tt * 0.47)

      for (let i = 0, i3 = 0, i4 = 0; i < N; i++, i3 += 3, i4 += 4) {
        const e = pointArrival(pS, DEL[i])
        EP[i] = e
        const u = 1 - e
        const w0 = u * u
        const w1 = 2 * u * e
        const w2 = e * e
        const amp = 0.03 - 0.019 * e
        const x = w0 * A[i3] + w1 * C[i3] + w2 * B[i3] + amp * (sA * PHC[i3] + cA * PHS[i3]) - tcx
        const y = w0 * A[i3 + 1] + w1 * C[i3 + 1] + w2 * B[i3 + 1] + amp * (sB * PHC[i3 + 1] + cB * PHS[i3 + 1]) - tcy
        const z = w0 * A[i3 + 2] + w1 * C[i3 + 2] + w2 * B[i3 + 2] + amp * (cC * PHC[i3 + 2] - sC * PHS[i3 + 2]) - tcz
        const x1 = c0 * x + s0 * z
        const z1 = -s0 * x + c0 * z
        const y2 = c1 * y - s1 * z1
        const z2 = s1 * y + c1 * z1
        const zc = dist - z2
        if (zc < 0.08) {
          OUT[i4] = 3
          OUT[i4 + 1] = 3
          OUT[i4 + 2] = 0
          OUT[i4 + 3] = 1
          VIS[i] = 0
          continue
        }
        let sx = (x1 * F) / zc
        let sy = (-y2 * F) / zc

        const depthN = clamp01((zc - (dist - 1.0)) / 2.0)
        let g = 0.07 + 0.6 * depthN
        let size = Math.min(5.5, baseSize * Math.pow(DIST_FAR / zc, 0.6))
        const dust = dustC[CID[i]] * 0.92
        if (dust > 0.001) {
          g += (0.86 - g) * dust
          size *= 1 - 0.5 * dust
        }
        const nf = smoothstep(0.12, 0.5, zc)
        const ef = Math.min(W2 - Math.abs(sx), H2 - Math.abs(sy))
        const fade = nf * smoothstep(0, 26, ef)

        const dx = sx - qx
        const dy = sy - qy
        const d2 = dx * dx + dy * dy
        if (fade > 0.6 && dust < 0.5) offerNearest(bestI, bestD, bestR, i, d2 * (1 + 0.9 * depthN), d2)

        // Attention lens: a gentle pull toward the query, smeared by its velocity.
        const lf = d2 * invLR2 < 6 ? Math.exp(-d2 * invLR2) : 0
        if (lf > 0.002) {
          sx += -dx * 0.14 * lf + vxk * 18 * lf
          sy += -dy * 0.14 * lf + vyk * 18 * lf
        }

        let hl = HL[i]
        hl += ((ISTOP[i] ? 1 : 0) - hl) * (ISTOP[i] ? hlUp : hlDn)
        HL[i] = hl
        if (hl > 0.001) {
          size *= 1 + 0.6 * hl
          g *= 1 - 0.75 * hl
        }

        g = 1 - (1 - g) * fade
        SX[i] = sx
        SY[i] = sy
        SS[i] = size
        VIS[i] = fade > 0.02 ? 1 : 0

        let dev = size
        if (dev < minDev) {
          g = 1 - (1 - g) * (dev / minDev)
          dev = minDev
        }
        OUT[i4] = sx / W2
        OUT[i4 + 1] = -sy / H2
        OUT[i4 + 2] = dev * DPR
        OUT[i4 + 3] = g
      }

      // Top-k flags and thread slots.
      for (let k = 0; k < K; k++) if (prevTop[k] >= 0 && prevTop[k] < N) ISTOP[prevTop[k]] = 0
      for (let k = 0; k < K; k++) {
        prevTop[k] = bestI[k]
        if (bestI[k] >= 0) ISTOP[bestI[k]] = 1
      }
      slotLive.fill(0)
      for (let k = 0; k < K; k++) {
        const id = bestI[k]
        if (id < 0) continue
        let found = slotId.indexOf(id)
        if (found < 0) {
          found = slotId.indexOf(-1)
          if (found < 0) {
            let mn = 2
            found = 0
            for (let s = 0; s < SLOTS; s++)
              if (slotA[s] < mn && !slotLive[s]) {
                mn = slotA[s]
                found = s
              }
          }
          slotId[found] = id
          slotT[found] = snap ? 1 : 0
          slotA[found] = 1
        }
        slotLive[found] = 1
      }
      for (let s = 0; s < SLOTS; s++) {
        if (slotId[s] < 0) continue
        if (slotLive[s]) {
          slotA[s] = 1
          slotT[s] = Math.min(1, slotT[s] + dt * 2.6)
        } else {
          slotA[s] -= dt * 4.5
          if (slotA[s] <= 0 || snap) {
            slotId[s] = -1
            slotA[s] = 0
          }
        }
      }

      if (glOK && gl) {
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, OUT)
        gl.drawArrays(gl.POINTS, 0, N)
      }
      drawOverlay(dt, snap, qx, qy)
    }

    /* -------------------------------------------------------- overlay */
    const drawPoints2D = () => {
      for (let b = GREYS - 1; b >= 0; b--) {
        const lo = b / GREYS
        const hi = (b + 1) / GREYS
        ctx.fillStyle = ramp[b]
        ctx.beginPath()
        for (let i = 0, i4 = 0; i < N; i++, i4 += 4) {
          const g = OUT[i4 + 3]
          if (OUT[i4 + 2] <= 0 || g < lo || g >= hi || g > 0.97) continue
          const rr = OUT[i4 + 2] / DPR / 2
          ctx.moveTo(SX[i] + rr, SY[i])
          ctx.arc(SX[i], SY[i], rr, 0, Math.PI * 2)
        }
        ctx.fill()
      }
    }

    const drawOverlay = (dt: number, snap: boolean, qx: number, qy: number) => {
      const TAU = Math.PI * 2
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, ovc.width, ovc.height)
      ctx.setTransform(DPR, 0, 0, DPR, (W * DPR) / 2, (H * DPR) / 2)
      if (!glOK) drawPoints2D()

      const W2 = W / 2
      const H2 = H / 2
      ctx.lineCap = 'round'

      // Stage one: a faint boundary of the untrained sphere.
      const sphA = 1 - smoothstep(0.22, 0.42, pS)
      if (sphA > 0.01) {
        const R = (1.02 * F) / DIST_FAR
        ctx.globalAlpha = sphA * 0.9
        ctx.strokeStyle = EDGE
        ctx.lineWidth = 0.75
        ctx.beginPath()
        ctx.arc(0, 0, R, 0, TAU)
        ctx.stroke()
        ctx.setLineDash([1.5, 5])
        ctx.beginPath()
        ctx.ellipse(0, 0, R, (0.22 * F) / DIST_FAR, 0, 0, TAU)
        ctx.stroke()
        ctx.setLineDash([])
      }

      // Retrieval radius: distance to the k-th neighbour.
      const radT = bestI[K - 1] >= 0 ? Math.sqrt(bestR[K - 1]) + 6 : 0
      if (snap) springSnap(S, RAD, radT)
      else springStep(S, RAD, radT, 60, 1, dt)
      const rad = Math.max(0, S[RAD])
      const qA = 0.5 + 0.5 * presS
      if (rad > 8) {
        ctx.globalAlpha = 0.22 * qA
        ctx.strokeStyle = INK
        ctx.lineWidth = 0.75
        ctx.setLineDash([1.5, 4])
        ctx.beginPath()
        ctx.arc(qx, qy, rad, 0, TAU)
        ctx.stroke()
        ctx.setLineDash([])
      }

      // Threads from the query to its neighbours, lengths animating in.
      const best = bestI[0]
      for (let s = 0; s < SLOTS; s++) {
        const id = slotId[s]
        if (id < 0 || !VIS[id]) continue
        const t = easeOut(slotT[s])
        const isBest = id === best
        ctx.globalAlpha = slotA[s] * (isBest ? 0.95 : 0.5) * qA
        ctx.strokeStyle = INK
        ctx.lineWidth = isBest ? 1.1 : 0.75
        ctx.beginPath()
        ctx.moveTo(qx, qy)
        ctx.lineTo(qx + (SX[id] - qx) * t, qy + (SY[id] - qy) * t)
        ctx.stroke()
        if (t > 0.85 && !isBest) {
          ctx.globalAlpha = (slotA[s] * 0.55 * qA * (t - 0.85)) / 0.15
          ctx.beginPath()
          ctx.arc(SX[id], SY[id], SS[id] / 2 + 3, 0, TAU)
          ctx.stroke()
        }
      }

      // Best match: the one accent element, plus its project's title.
      let bestT = 0
      if (best >= 0) {
        const s = slotId.indexOf(best)
        if (s >= 0) bestT = easeOut(slotT[s])
      }
      if (best >= 0 && VIS[best] && cloud) {
        const bx = SX[best]
        const by = SY[best]
        const br = SS[best] / 2 + 1.4
        const ba = smoothstep(0.55, 1, bestT)
        ctx.globalAlpha = ba
        ctx.fillStyle = ACCENT
        ctx.beginPath()
        ctx.arc(bx, by, br, 0, TAU)
        ctx.fill()
        ctx.strokeStyle = ACCENT
        ctx.lineWidth = 0.75
        ctx.globalAlpha = ba * 0.6
        ctx.beginPath()
        ctx.arc(bx, by, br + 4.5, 0, TAU)
        ctx.stroke()

        // The title cross-fades when the matched cluster changes, and is
        // absent while the points are still noise.
        const target = EP[best] > 0.55 ? (titles[cloud.clusterId[best]] ?? '') : ''
        if (snap) {
          labTitle = target
          labAlpha = 1
        } else if (target !== labTitle) {
          labAlpha -= dt * 9
          if (labAlpha <= 0) {
            labTitle = target
            labAlpha = 0
            // The match moved to another project: its note, but only while a
            // person is steering the query. The drifting ghost query changes
            // match on its own all the time and would ring endlessly.
            if (target && presS > 0.4) chime(cloud.clusterId[best])
          }
        } else labAlpha = Math.min(1, labAlpha + dt * 5)

        if (labTitle) {
          ctx.font = `500 10.5px ${MONO}`
          const tw = ctx.measureText(labTitle).width
          const lw = 14 + tw + 8
          const right = bx + 18 + lw < W2 - 8
          let lxT = right ? bx + 18 : bx - 18 - lw
          let lyT = by - 22
          if (lyT < -H2 + 8) lyT = by + 12
          lxT = Math.max(-W2 + 6, Math.min(W2 - 6 - lw, lxT))
          if (snap || !labSnapped) {
            springSnap(S, LBX, lxT)
            springSnap(S, LBY, lyT)
            labSnapped = true
          } else {
            springStep(S, LBX, lxT, 90, 1, dt)
            springStep(S, LBY, lyT, 90, 1, dt)
          }
          const lx = Math.round(S[LBX] * DPR) / DPR
          const ly = Math.round(S[LBY] * DPR) / DPR
          const la = ba * (0.75 + 0.25 * presS) * labAlpha

          // Leader.
          ctx.globalAlpha = la * 0.7
          ctx.strokeStyle = INK
          ctx.lineWidth = 0.75
          const ax = lx < bx ? lx + lw : lx
          ctx.beginPath()
          ctx.moveTo(bx + (ax > bx ? br + 3 : -br - 3), by)
          ctx.lineTo(ax, ly + 9)
          ctx.stroke()
          // Plate.
          ctx.globalAlpha = ba * 0.95 * labAlpha
          ctx.fillStyle = BG
          ctx.fillRect(lx, ly, lw, 18)
          ctx.globalAlpha = la
          ctx.strokeStyle = EDGE
          ctx.lineWidth = 1 / DPR
          ctx.strokeRect(lx + 0.5 / DPR, ly + 0.5 / DPR, lw - 1 / DPR, 18 - 1 / DPR)
          ctx.fillStyle = ACCENT
          ctx.fillRect(lx + 5, ly + 7, 4, 4)
          ctx.textBaseline = 'middle'
          ctx.textAlign = 'left'
          ctx.fillStyle = INK
          ctx.fillText(labTitle, lx + 14, ly + 9.5)
        }
      }

      // Query reticle.
      ctx.globalAlpha = qA
      ctx.strokeStyle = INK
      ctx.lineWidth = 0.9
      const spd = Math.min(1, Math.hypot(S[Q_X + 1], S[Q_Y + 1]) / 900)
      const rr = 6.5 + spd * 3
      ctx.beginPath()
      ctx.arc(qx, qy, rr, 0, TAU)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(qx - rr - 6, qy)
      ctx.lineTo(qx - rr - 2, qy)
      ctx.moveTo(qx + rr + 2, qy)
      ctx.lineTo(qx + rr + 6, qy)
      ctx.moveTo(qx, qy - rr - 6)
      ctx.lineTo(qx, qy - rr - 2)
      ctx.moveTo(qx, qy + rr + 2)
      ctx.lineTo(qx, qy + rr + 6)
      ctx.stroke()
      ctx.fillStyle = INK
      ctx.beginPath()
      ctx.arc(qx, qy, 1.6, 0, TAU)
      ctx.fill()

      // Stage ticks, bottom left: noise, clusters, dolly.
      const sxp = -W2 + 14
      const syp = Math.round((H2 - 15) * DPR) / DPR + 0.5 / DPR
      const prog = stageTicks(pS)
      ctx.lineWidth = (1 / DPR) * Math.max(1, Math.round(DPR))
      ctx.globalAlpha = 1
      for (let st = 0; st < 3; st++) {
        const x0 = sxp + st * 20
        ctx.strokeStyle = EDGE
        ctx.beginPath()
        ctx.moveTo(x0, syp)
        ctx.lineTo(x0 + 16, syp)
        ctx.stroke()
        if (prog[st] > 0) {
          ctx.strokeStyle = INK
          ctx.beginPath()
          ctx.moveTo(x0, syp)
          ctx.lineTo(x0 + 16 * prog[st], syp)
          ctx.stroke()
        }
      }
      ctx.globalAlpha = 1
    }

    /* ------------------------------------------- sizing, visibility, loop */
    let countBucket = -1
    const resizeCanvases = () => {
      DPR = Math.min(window.devicePixelRatio || 1, EMBED_MAX_DPR)
      const cw = Math.max(1, Math.round(W * DPR))
      const ch = Math.max(1, Math.round(H * DPR))
      if (glc.width !== cw || glc.height !== ch) {
        glc.width = cw
        glc.height = ch
      }
      if (ovc.width !== cw || ovc.height !== ch) {
        ovc.width = cw
        ovc.height = ch
      }
      if (glOK && gl) gl.viewport(0, 0, cw, ch)
      F = 1.4 * Math.min(W, H)
    }

    let raf = 0
    let inView = false
    let firstFrame = true
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      renderFrame(now, firstFrame)
      firstFrame = false
    }
    const sync = () => {
      const run = inView && !document.hidden && !reduced && W > 0
      if (run && !raf) {
        last = performance.now()
        raf = requestAnimationFrame(loop)
      } else if (!run && raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }
    const still = () => {
      T = 0
      renderFrame(performance.now(), true)
    }

    // Re-measuring on loss and restore also re-picks the point count: the 2D
    // fallback draws the light cloud, WebGL the full one.
    const onLost = (e: Event) => {
      e.preventDefault()
      glOK = false
      showGL()
      measure(W, H)
    }
    const onRestored = () => {
      shaders.length = 0
      initGL()
      showGL()
      measure(W, H)
    }

    // Called by onLost/onRestored only after this line has run (the listeners
    // are attached below it), so the const is initialised by then.
    const measure = (w: number, h: number) => {
      W = w
      H = h
      const bucket = window.innerWidth < EMBED_LIGHT_BELOW || !glOK ? 0 : 1
      resizeCanvases()
      if (bucket !== countBucket) {
        countBucket = bucket
        setCloud(bucket ? EMBED_POINTS : EMBED_POINTS_LIGHT)
        firstFrame = true
      }
      if (!raf) still()
      sync()
    }

    glc.addEventListener('webglcontextlost', onLost)
    glc.addEventListener('webglcontextrestored', onRestored)
    initGL()
    showGL()

    const ro = new ResizeObserver((entries) => {
      const cr = entries[0].contentRect
      measure(cr.width, cr.height)
    })
    ro.observe(box)
    // Also once now: observers and rAF wait for rendering, which a backgrounded
    // tab does not do, and the first paint should not.
    measure(box.clientWidth, box.clientHeight)

    // Input listeners exist only while the box is near the screen: each frame
    // that uses them reads the box's rect, and the loop is off elsewhere.
    let listening = false
    const listen = (on: boolean) => {
      if (on === listening || reduced) return
      listening = on
      const passive = { passive: true }
      if (on) {
        window.addEventListener('pointermove', onPointer, passive)
        window.addEventListener('pointerdown', onPointer, passive)
        window.addEventListener('touchstart', onTouch, passive)
        window.addEventListener('touchmove', onTouch, passive)
        window.addEventListener('touchend', onTouchEnd, passive)
        window.addEventListener('touchcancel', onTouchEnd, passive)
        window.addEventListener('blur', onBlur)
      } else {
        window.removeEventListener('pointermove', onPointer)
        window.removeEventListener('pointerdown', onPointer)
        window.removeEventListener('touchstart', onTouch)
        window.removeEventListener('touchmove', onTouch)
        window.removeEventListener('touchend', onTouchEnd)
        window.removeEventListener('touchcancel', onTouchEnd)
        window.removeEventListener('blur', onBlur)
      }
      if (on) document.addEventListener('mouseout', onMouseOut)
      else document.removeEventListener('mouseout', onMouseOut)
      if (!on) {
        ptrActive = false
        touchDown = 0
      }
    }
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[entries.length - 1].isIntersecting
        listen(inView)
        sync()
      },
      { rootMargin: '160px 0px' },
    )
    if (!reduced) io.observe(box)
    const onVisibility = () => sync()
    if (!reduced) document.addEventListener('visibilitychange', onVisibility)

    // The label is drawn in the mono face: redraw the still once it has loaded.
    let alive = true
    if (reduced) void document.fonts?.ready.then(() => alive && still())

    return () => {
      alive = false
      cancelAnimationFrame(raf)
      raf = 0
      ro.disconnect()
      io.disconnect()
      listen(false)
      document.removeEventListener('visibilitychange', onVisibility)
      glc.removeEventListener('webglcontextlost', onLost)
      glc.removeEventListener('webglcontextrestored', onRestored)
      if (gl) {
        const g = gl
        if (buffer) g.deleteBuffer(buffer)
        if (program) g.deleteProgram(program)
        for (const s of shaders) g.deleteShader(s)
      }
      gl = null
      glOK = false
    }
  }, [reduced, titles])

  // aspect-[5/4] reserves the box before anything draws: no layout shift.
  return (
    <div
      ref={boxRef}
      aria-hidden="true"
      className="relative aspect-[5/4] w-full max-w-xl justify-self-center bg-bg"
    >
      <canvas ref={glRef} aria-hidden="true" className="absolute inset-0 block h-full w-full" />
      <canvas ref={ovRef} aria-hidden="true" className="absolute inset-0 block h-full w-full" />
      {/* Crop marks framing the box. */}
      <span className="pointer-events-none absolute top-0 left-0 size-2.5 border-t border-l border-edge" />
      <span className="pointer-events-none absolute right-0 bottom-0 size-2.5 border-r border-b border-edge" />
    </div>
  )
}
