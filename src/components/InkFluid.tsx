import { useEffect, useRef, type RefObject } from 'react'

import {
  FLUID_MAX_DPR,
  addInk,
  arrivalDrop,
  canSleep,
  clamp,
  damp,
  decayInk,
  freshSchedule,
  gridSize,
  hexToRgb01,
  idleDrop,
  idleDropIn,
  inputActive,
  pointerSplats,
  scheduleDrops,
  scrollCurrent,
  sectionProgress,
  stageParams,
  stepDrop,
  type DyeSplat,
  type Drop,
  type Grid,
  type VelSplat,
} from '../effects/inkFluid'
import { FRAGMENTS, UNIFORMS, VERTEX, fragmentPrefix, type ProgramName } from '../effects/inkFluidShaders'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { complementOf } from './inkColour'

type GL = WebGLRenderingContext | WebGL2RenderingContext

interface Target {
  tex: WebGLTexture
  fb: WebGLFramebuffer
  w: number
  h: number
}
interface Double {
  read: Target
  write: Target
}
interface Program {
  p: WebGLProgram
  u: Record<string, WebGLUniformLocation | null>
}
interface Formats {
  internal: number
  type: number
  linear: boolean
}

const SMALL_QUERY = '(max-width: 767.98px)'

/** Finds a half-float format the device can render into, or null. */
function detectFormats(gl: GL): Formats | null {
  const works = (internal: number, type: number) => {
    const t = gl.createTexture()
    const fb = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, 4, 4, 0, gl.RGBA, type, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(fb)
    gl.deleteTexture(t)
    return ok
  }
  if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
    gl.getExtension('EXT_color_buffer_float')
    gl.getExtension('EXT_color_buffer_half_float')
    return works(gl.RGBA16F, gl.HALF_FLOAT) ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT, linear: true } : null
  }
  const hf = gl.getExtension('OES_texture_half_float')
  if (!hf) return null
  gl.getExtension('EXT_color_buffer_half_float')
  if (!works(gl.RGBA, hf.HALF_FLOAT_OES)) return null
  return { internal: gl.RGBA, type: hf.HALF_FLOAT_OES, linear: !!gl.getExtension('OES_texture_half_float_linear') }
}

/**
 * "Ink in water" behind the Contact copy: a WebGL stable-fluids simulation of
 * ink dropped into still water. When Contact arrives, one drop falls from the
 * top of the section and blooms behind the headline; scrolling stirs a
 * current through it; a moving mouse stirs it and trails a thin ink thread
 * (a still one adds nothing); a dragging finger stirs it. The ink clears on
 * its own a few seconds after the last ink went in, and leaving the section
 * re-arms the drop. At most one more, lighter drop falls per visit, after the
 * section has sat still for a while.
 *
 * Drawn the way `InkCursor` is, on a `mix-blend-mode: difference` layer
 * whose ink is the complement of `--color-fg`, so on the white section it
 * reads as `fg` and the text over it inverts to light. It sits above the
 * copy in paint order for that reason (difference only changes what is
 * beneath it) and below the cursor trail; where the two overlap, the two
 * differences cancel, which is intended.
 *
 * Cost: the loop runs only while the section is near the viewport and the
 * tab is visible, and it stops (and the layer is hidden) as soon as the ink
 * has cleared; a CPU-side upper bound on the dye density says when, with no
 * pixel readback. Grids are halved below 768px and DPR is capped at 1.25.
 * Without WebGL or half-float render targets it renders nothing. Not mounted
 * at all under reduced motion.
 */
export function InkFluid({
  section,
  target,
}: {
  section: RefObject<HTMLElement | null>
  /** The element the arrival drop blooms behind (the headline). */
  target: RefObject<HTMLElement | null>
}) {
  const reducedMotion = usePrefersReducedMotion()
  const enabled = !reducedMotion
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = section.current
    const layer = layerRef.current
    if (!enabled || !host || !layer) return

    const inkHex = complementOf('--color-fg')
    const wispHex = complementOf('--color-accent')
    const ink = inkHex ? hexToRgb01(inkHex) : null
    const wisp = (wispHex ? hexToRgb01(wispHex) : null) ?? ink
    if (!ink || !wisp) return

    // Created here, not in JSX, so unmount can release the context outright
    // (StrictMode's second mount then gets a fresh canvas, not a lost one).
    const canvas = document.createElement('canvas')
    canvas.className = 'block h-full w-full'
    layer.appendChild(canvas)

    const attrs: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    }
    let gl: GL | null = null
    try {
      gl = (canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null) ?? canvas.getContext('webgl', attrs)
    } catch {
      gl = null
    }
    if (!gl) {
      canvas.remove()
      return
    }
    const g: GL = gl

    // ---- GL resources ----------------------------------------------------
    let formats: Formats | null = null
    let programs: Record<ProgramName, Program> | null = null
    let shaders: WebGLShader[] = []
    let quad: WebGLBuffer | null = null
    let vel: Double | null = null
    let dye: Double | null = null
    let pressure: Double | null = null
    let divergence: Target | null = null
    let curl: Target | null = null
    let hat: Target | null = null
    let bar: Target | null = null
    let grid: Grid | null = null
    let aspect = 1
    let ready = false
    let lost = false

    const compile = (type: number, src: string) => {
      const s = g.createShader(type)
      if (!s) throw new Error('shader')
      g.shaderSource(s, src)
      g.compileShader(s)
      if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) {
        throw new Error(g.getShaderInfoLog(s) ?? 'shader compile failed')
      }
      shaders.push(s)
      return s
    }

    const buildPrograms = (manual: boolean) => {
      const vs = compile(g.VERTEX_SHADER, VERTEX)
      const pre = fragmentPrefix(manual)
      const out = {} as Record<ProgramName, Program>
      for (const name of Object.keys(FRAGMENTS) as ProgramName[]) {
        const p = g.createProgram()
        if (!p) throw new Error('program')
        g.attachShader(p, vs)
        g.attachShader(p, compile(g.FRAGMENT_SHADER, pre + FRAGMENTS[name]))
        g.bindAttribLocation(p, 0, 'aPos')
        g.linkProgram(p)
        if (!g.getProgramParameter(p, g.LINK_STATUS) && !g.isContextLost()) {
          throw new Error(g.getProgramInfoLog(p) ?? 'link failed')
        }
        const u: Program['u'] = {}
        for (const n of UNIFORMS[name]) u[n] = g.getUniformLocation(p, n)
        out[name] = { p, u }
      }
      return out
    }

    const makeTarget = (w: number, h: number): Target => {
      if (!formats) throw new Error('formats')
      const tex = g.createTexture()
      const fb = g.createFramebuffer()
      if (!tex || !fb) throw new Error('target')
      g.activeTexture(g.TEXTURE0)
      g.bindTexture(g.TEXTURE_2D, tex)
      const filter = formats.linear ? g.LINEAR : g.NEAREST
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filter)
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, filter)
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE)
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE)
      g.texImage2D(g.TEXTURE_2D, 0, formats.internal, w, h, 0, g.RGBA, formats.type, null)
      g.bindFramebuffer(g.FRAMEBUFFER, fb)
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0)
      g.viewport(0, 0, w, h)
      g.clearColor(0, 0, 0, 1)
      g.clear(g.COLOR_BUFFER_BIT)
      return { tex, fb, w, h }
    }
    const makeDouble = (w: number, h: number): Double => ({ read: makeTarget(w, h), write: makeTarget(w, h) })
    const swap = (d: Double) => {
      const t = d.read
      d.read = d.write
      d.write = t
    }
    const freeTarget = (t: Target | null) => {
      if (!t) return
      g.deleteTexture(t.tex)
      g.deleteFramebuffer(t.fb)
    }
    const freeTargets = () => {
      for (const d of [vel, dye, pressure]) {
        if (d) {
          freeTarget(d.read)
          freeTarget(d.write)
        }
      }
      for (const t of [divergence, curl, hat, bar]) freeTarget(t)
      vel = dye = pressure = null
      divergence = curl = hat = bar = null
    }
    const freeAll = () => {
      freeTargets()
      if (programs) for (const pr of Object.values(programs)) g.deleteProgram(pr.p)
      for (const s of shaders) g.deleteShader(s)
      if (quad) g.deleteBuffer(quad)
      programs = null
      shaders = []
      quad = null
    }

    const buildTargets = (next: Grid) => {
      freeTargets()
      grid = next
      vel = makeDouble(next.simW, next.simH)
      pressure = makeDouble(next.simW, next.simH)
      divergence = makeTarget(next.simW, next.simH)
      curl = makeTarget(next.simW, next.simH)
      dye = makeDouble(next.dyeW, next.dyeH)
      hat = makeTarget(next.dyeW, next.dyeH)
      bar = makeTarget(next.dyeW, next.dyeH)
      inkLevel = 0
      drops = []
    }

    const initGL = (): boolean => {
      try {
        formats = detectFormats(g)
        if (!formats) return false
        programs = buildPrograms(!formats.linear)
        quad = g.createBuffer()
        g.bindBuffer(g.ARRAY_BUFFER, quad)
        g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
        g.enableVertexAttribArray(0)
        g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0)
        g.disable(g.BLEND)
        g.disable(g.DEPTH_TEST)
        buildTargets(gridSize(aspect, window.matchMedia(SMALL_QUERY).matches))
        return true
      } catch {
        freeAll()
        return false
      }
    }

    const bind = (t: Target, unit: number) => {
      g.activeTexture(g.TEXTURE0 + unit)
      g.bindTexture(g.TEXTURE_2D, t.tex)
      return unit
    }
    const blit = (t: Target | null) => {
      if (t) {
        g.viewport(0, 0, t.w, t.h)
        g.bindFramebuffer(g.FRAMEBUFFER, t.fb)
      } else {
        g.viewport(0, 0, g.drawingBufferWidth, g.drawingBufferHeight)
        g.bindFramebuffer(g.FRAMEBUFFER, null)
      }
      g.drawArrays(g.TRIANGLES, 0, 3)
    }

    // ---- Simulation --------------------------------------------------------
    let inkLevel = 0
    let inkAge = 99
    let simTime = 0
    let drops: Drop[] = []

    const splatVel = (s: VelSplat) => {
      if (!programs || !vel) return
      const pr = programs.splat
      g.useProgram(pr.p)
      g.uniform1i(pr.u.uTarget, bind(vel.read, 0))
      g.uniform1f(pr.u.uAspect, aspect)
      g.uniform2f(pr.u.uPoint, s.x, s.y)
      g.uniform3f(pr.u.uValue, s.vx, s.vy, 0)
      g.uniform1f(pr.u.uRadius, s.r)
      g.uniform1f(pr.u.uBlend, s.blend)
      blit(vel.write)
      swap(vel)
    }
    const splatDye = (s: DyeSplat) => {
      if (!programs || !dye || s.amount <= 0) return
      const pr = programs.splat
      g.useProgram(pr.p)
      g.uniform1i(pr.u.uTarget, bind(dye.read, 0))
      g.uniform1f(pr.u.uAspect, aspect)
      g.uniform2f(pr.u.uPoint, s.x, s.y)
      g.uniform3f(pr.u.uValue, s.amount, 0, 0)
      g.uniform1f(pr.u.uRadius, s.r)
      g.uniform1f(pr.u.uBlend, 0)
      blit(dye.write)
      swap(dye)
      inkLevel = addInk(inkLevel, s.amount)
      inkAge = 0
    }

    const step = (dt: number, scroll: number) => {
      if (!programs || !vel || !dye || !pressure || !divergence || !curl || !hat || !bar || !grid) return
      const st = stageParams(inkAge, grid.simH)
      const tx = 1 / vel.read.w
      const ty = 1 / vel.read.h
      let pr = programs.curl
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uTexel, tx, ty)
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      blit(curl)

      pr = programs.vorticity
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uTexel, tx, ty)
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      g.uniform1i(pr.u.uCurl, bind(curl, 1))
      g.uniform1f(pr.u.uCurlK, st.curl)
      g.uniform1f(pr.u.uDt, dt)
      blit(vel.write)
      swap(vel)

      pr = programs.forces
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uTexel, tx, ty)
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      g.uniform1i(pr.u.uDye, bind(dye.read, 1))
      g.uniform1f(pr.u.uDt, dt)
      g.uniform1f(pr.u.uScroll, scroll)
      g.uniform1f(pr.u.uTime, simTime)
      g.uniform1f(pr.u.uBuoy, st.buoy)
      blit(vel.write)
      swap(vel)

      pr = programs.divergence
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uTexel, tx, ty)
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      blit(divergence)

      pr = programs.scale
      g.useProgram(pr.p)
      g.uniform1i(pr.u.uTex, bind(pressure.read, 0))
      g.uniform1f(pr.u.uValue, 0.8)
      blit(pressure.write)
      swap(pressure)

      pr = programs.pressure
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uTexel, tx, ty)
      g.uniform1i(pr.u.uDivergence, bind(divergence, 1))
      for (let i = 0; i < grid.iters; i++) {
        g.uniform1i(pr.u.uPressure, bind(pressure.read, 0))
        blit(pressure.write)
        swap(pressure)
      }

      pr = programs.gradient
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uTexel, tx, ty)
      g.uniform1i(pr.u.uPressure, bind(pressure.read, 0))
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 1))
      blit(vel.write)
      swap(vel)

      pr = programs.advect
      g.useProgram(pr.p)
      g.uniform2f(pr.u.uVelTexel, tx, ty)
      g.uniform2f(pr.u.uSrcTexel, tx, ty)
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      g.uniform1i(pr.u.uSource, 0)
      g.uniform1f(pr.u.uDt, dt)
      g.uniform1f(pr.u.uDiss, st.velDiss)
      blit(vel.write)
      swap(vel)

      // Dye: forward, backward, then a limited correction keeps filaments sharp.
      const dtx = 1 / dye.read.w
      const dty = 1 / dye.read.h
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      g.uniform1i(pr.u.uSource, bind(dye.read, 1))
      g.uniform2f(pr.u.uSrcTexel, dtx, dty)
      g.uniform1f(pr.u.uDiss, 0)
      blit(hat)
      g.uniform1i(pr.u.uSource, bind(hat, 2))
      g.uniform1f(pr.u.uDt, -dt)
      blit(bar)

      pr = programs.maccormack
      g.useProgram(pr.p)
      g.uniform1i(pr.u.uVelocity, bind(vel.read, 0))
      g.uniform1i(pr.u.uSource, bind(dye.read, 1))
      g.uniform1i(pr.u.uHat, bind(hat, 2))
      g.uniform1i(pr.u.uBar, bind(bar, 3))
      g.uniform2f(pr.u.uVelTexel, tx, ty)
      g.uniform2f(pr.u.uSrcTexel, dtx, dty)
      g.uniform1f(pr.u.uDt, dt)
      g.uniform1f(pr.u.uDiss, st.dyeDiss)
      blit(dye.write)
      swap(dye)

      inkLevel = decayInk(inkLevel, st.dyeDiss, dt)
      return st
    }

    let scale = 1
    const render = (clearAmt: number) => {
      if (!programs || !dye) return
      const pr = programs.display
      g.useProgram(pr.p)
      g.uniform1i(pr.u.uDye, bind(dye.read, 0))
      g.uniform2f(pr.u.uDyeTexel, 1 / dye.read.w, 1 / dye.read.h)
      g.uniform1f(pr.u.uClear, clearAmt)
      g.uniform1f(pr.u.uPx, scale)
      g.uniform3f(pr.u.uInk, ink[0], ink[1], ink[2])
      g.uniform3f(pr.u.uWisp, wisp[0], wisp[1], wisp[2])
      blit(null)
    }

    /** Zeroes every field, so a woken loop starts from still, clear water. */
    const clearFields = () => {
      g.clearColor(0, 0, 0, 1)
      for (const d of [vel, dye, pressure]) {
        if (!d) continue
        for (const t of [d.read, d.write]) {
          g.bindFramebuffer(g.FRAMEBUFFER, t.fb)
          g.clear(g.COLOR_BUFFER_BIT)
        }
      }
      g.bindFramebuffer(g.FRAMEBUFFER, null)
      inkLevel = 0
    }

    // ---- Input ------------------------------------------------------------
    const ptr = { x: 0, y: 0, type: 'mouse' as 'mouse' | 'touch', inside: false, down: false, last: -1e9 }
    let presence = 0
    let sx = 0
    let sy = 0
    let plu = 0.5
    let plv = 0.5
    let scrollV = 0
    let prevTop: number | null = null
    let schedule = freshSchedule()

    const releaseDrop = (kind: 'arrival' | 'idle', rect: DOMRect) => {
      const r = Math.random()
      if (kind === 'arrival') {
        const t = target.current?.getBoundingClientRect()
        const x = t && t.width > 0 ? clamp((t.left + t.width / 2 - rect.left) / rect.width, 0.15, 0.85) : 0.5
        const y = t && t.height > 0 ? clamp(1 - (t.top + t.height / 2 - rect.top) / rect.height, 0.2, 0.85) : 0.55
        drops.push(arrivalDrop(x + (r - 0.5) * 0.03, y, r))
      } else {
        drops.push(idleDrop(0.3 + 0.4 * r, 0.45 + 0.15 * Math.random(), Math.random()))
      }
      inkAge = 0
    }

    const tick = (dt: number, rect: DOMRect, progress: number) => {
      if (!grid) return null
      simTime += dt
      inkAge += dt

      // Pointer, smoothed in screen space so a still cursor settles to nothing.
      const now = performance.now()
      const recent = ptr.type === 'mouse' ? ptr.inside : ptr.down || now - ptr.last < 350
      const within = ptr.y >= rect.top && ptr.y <= rect.bottom
      const goal = recent && within ? 1 : 0
      if (goal && presence < 0.02) {
        sx = ptr.x
        sy = ptr.y
        plu = clamp((sx - rect.left) / rect.width, 0.02, 0.98)
        plv = clamp(1 - (sy - rect.top) / rect.height, 0.02, 0.98)
      }
      presence += (goal - presence) * damp(dt, goal ? 7 : 3)
      const psx = sx
      const psy = sy
      const k = ptr.type === 'mouse' ? 20 : 28
      sx += (ptr.x - sx) * damp(dt, k)
      sy += (ptr.y - sy) * damp(dt, k)
      const lu = clamp((sx - rect.left) / rect.width, 0.02, 0.98)
      const lv = clamp(1 - (sy - rect.top) / rect.height, 0.02, 0.98)
      if (presence > 0.003) {
        const splats = pointerSplats({
          u0: plu,
          v0: plv,
          u1: lu,
          v1: lv,
          ux: clamp((sx - psx) / dt / rect.width, -4, 4),
          uy: clamp(-(sy - psy) / dt / rect.height, -4, 4),
          presence,
          ink: ptr.type === 'mouse',
          dt,
          aspect,
          simW: grid.simW,
          simH: grid.simH,
        })
        splats.vel.forEach(splatVel)
        splats.dye.forEach(splatDye)
      }
      plu = lu
      plv = lv

      // Drops.
      const sched = scheduleDrops(schedule, {
        progress,
        active: inputActive((now - ptr.last) / 1000),
        dropFalling: drops.length > 0,
        dt,
      })
      schedule = sched.schedule
      if (sched.release) releaseDrop(sched.release, rect)
      const next: Drop[] = []
      for (const d of drops) {
        const s = stepDrop(d, dt, aspect, grid.simH)
        s.vel.forEach(splatVel)
        s.dye.forEach(splatDye)
        if (s.drop) next.push(s.drop)
      }
      drops = next

      return step(dt, scrollCurrent(scrollV, grid.simH)) ?? null
    }

    // ---- Loop ---------------------------------------------------------------
    let raf = 0
    let last = 0
    let near = false
    let visible = !document.hidden
    let showing = false
    let idleTimer = 0

    const show = (on: boolean) => {
      if (on === showing) return
      showing = on
      layer.style.visibility = on ? 'visible' : 'hidden'
    }
    const clearIdleTimer = () => {
      if (idleTimer) window.clearTimeout(idleTimer)
      idleTimer = 0
    }
    const halt = () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      last = 0
      prevTop = null
    }
    /** Ink gone and nothing falling: stop asking for frames until woken. */
    const sleep = () => {
      halt()
      clearFields()
      show(false)
      presence = 0
      scrollV = 0
      const wait = idleDropIn(schedule)
      if (wait !== null && near) {
        idleTimer = window.setTimeout(() => {
          idleTimer = 0
          // The wait has passed with no input (input would have woken the
          // loop and cleared this timer), so the idle drop is due now.
          schedule = { ...schedule, idleFor: Number.MAX_SAFE_INTEGER / 2 }
          kick()
        }, wait * 1000)
      }
    }

    const frame = (now: number) => {
      raf = 0
      if (!near || !visible || lost || !ready) return
      const dt = clamp(last ? (now - last) / 1000 : 1 / 60, 1 / 240, 1 / 30)
      last = now
      const rect = host.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) {
        raf = requestAnimationFrame(frame)
        return
      }
      const vh = window.innerHeight || document.documentElement.clientHeight
      const progress = sectionProgress(rect.top, rect.height, vh)
      if (prevTop !== null) {
        const sv = clamp((rect.top - prevTop) / dt / rect.height, -5, 5)
        scrollV += (sv - scrollV) * damp(dt, 9)
      }
      prevTop = rect.top

      const st = tick(dt, rect, progress)
      const sinceMouse = ptr.type === 'mouse' && ptr.inside ? (now - ptr.last) / 1000 : Infinity
      if (canSleep({ level: inkLevel, dropsFalling: drops.length, sinceMouse })) {
        sleep()
        return
      }
      render(st?.clear ?? 0)
      show(true)
      raf = requestAnimationFrame(frame)
    }

    const kick = () => {
      if (raf || !near || !visible || lost || !ready) return
      clearIdleTimer()
      raf = requestAnimationFrame(frame)
    }

    // ---- Sizing -------------------------------------------------------------
    const resize = () => {
      const w = host.clientWidth
      const h = host.clientHeight
      if (w < 1 || h < 1) return
      scale = Math.min(window.devicePixelRatio || 1, FLUID_MAX_DPR)
      const cw = Math.max(1, Math.round(w * scale))
      const ch = Math.max(1, Math.round(h * scale))
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw
        canvas.height = ch
      }
      aspect = w / h
      if (!ready) return
      const next = gridSize(aspect, window.matchMedia(SMALL_QUERY).matches)
      if (!grid || next.simW !== grid.simW || next.simH !== grid.simH || next.dyeW !== grid.dyeW) {
        try {
          buildTargets(next)
        } catch {
          ready = false
          halt()
          show(false)
        }
      }
    }

    resize()
    ready = initGL()
    if (!ready) {
      canvas.remove()
      return
    }

    // ---- Events -------------------------------------------------------------
    const onContextLost = (e: Event) => {
      e.preventDefault()
      lost = true
      ready = false
      halt()
      clearIdleTimer()
      show(false)
    }
    const onContextRestored = () => {
      lost = false
      shaders = []
      programs = null
      vel = dye = pressure = null
      divergence = curl = hat = bar = null
      grid = null
      ready = initGL()
      if (ready) kick()
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      ptr.x = e.clientX
      ptr.y = e.clientY
      ptr.type = 'mouse'
      ptr.inside = true
      ptr.last = performance.now()
      kick()
    }
    const onPointerLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') ptr.inside = false
    }
    // On window, not the section, for the reason InkCursor gives: a touch's
    // events stay with the element it began on, and pointer events cancel
    // once the drag becomes a scroll. Never preventDefault: the drag scrolls.
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!t) return
      ptr.x = t.clientX
      ptr.y = t.clientY
      if (ptr.type !== 'touch') {
        ptr.type = 'touch'
        presence = 0
      }
      ptr.down = true
      ptr.last = performance.now()
      // A finger only stirs, which shows only while there is ink to stir;
      // when the loop is asleep there is none, so there is nothing to wake.
    }
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        ptr.down = false
        ptr.last = performance.now()
      }
    }
    // The arrival drop waits on scroll progress, so scrolling wakes the loop
    // only while that drop is still due.
    const onScroll = () => {
      if (schedule.armed) kick()
    }
    const onVisibility = () => {
      visible = !document.hidden
      if (visible) kick()
      else halt()
    }

    const addNear = () => {
      window.addEventListener('touchstart', onTouch, { passive: true })
      window.addEventListener('touchmove', onTouch, { passive: true })
      window.addEventListener('touchend', onTouchEnd, { passive: true })
      window.addEventListener('touchcancel', onTouchEnd, { passive: true })
      window.addEventListener('scroll', onScroll, { passive: true })
    }
    const removeNear = () => {
      window.removeEventListener('touchstart', onTouch)
      window.removeEventListener('touchmove', onTouch)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('scroll', onScroll)
      ptr.down = false
    }

    // Window listeners and the loop exist only while Contact is near the
    // screen: each frame and each touch reads the section's rect, which
    // during the Hero sequence would force a layout per event.
    const io = new IntersectionObserver(
      (entries) => {
        const isNear = entries[entries.length - 1].isIntersecting
        if (isNear === near) return
        near = isNear
        if (near) {
          addNear()
          kick()
        } else {
          removeNear()
          halt()
          clearIdleTimer()
          // Leaving re-arms the arrival drop for the next visit.
          schedule = freshSchedule()
          presence = 0
        }
      },
      { rootMargin: '200px 0px' },
    )
    io.observe(host)
    const ro = new ResizeObserver(resize)
    ro.observe(host)

    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)
    host.addEventListener('pointermove', onPointerMove, { passive: true })
    host.addEventListener('pointerleave', onPointerLeave)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      halt()
      clearIdleTimer()
      io.disconnect()
      ro.disconnect()
      removeNear()
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerleave', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      if (!g.isContextLost()) freeAll()
      g.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
      layer.style.visibility = 'hidden'
    }
  }, [enabled, section, target])

  if (!enabled) return null

  // Clipped 1px inside the section's left, right and bottom edges, as well as
  // to the top hairline (`--ink-top`, set by Contact). The canvas is opaque
  // black where there is no ink, which `difference` turns into nothing only
  // over the section's own white. Above 1440px the centred section starts on
  // a fractional pixel, so its edge pixel is only partly white and the black
  // showed through as a grey seam down the side.
  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden mix-blend-difference [clip-path:inset(var(--ink-top,0px)_1px_1px_1px)]"
      style={{ visibility: 'hidden' }}
    />
  )
}
