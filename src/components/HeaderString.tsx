import { useEffect, useId, useRef, type RefObject } from 'react'

import {
  STRING_MAX_PULL,
  STRING_POINTS,
  STRING_REST,
  STRING_STEP_HZ,
  createString,
  crossed,
  energy,
  holdAt,
  indexAt,
  peak,
  rest,
  stepString,
  tapAt,
} from '../effects/hairlineString'

/** Letters move this fraction of the string's displacement beneath them. */
const RIDE = 0.4
/** Height of a hover tap on a nav link, in px. */
const TAP = 2.6
/** Displacement at which the line is fully drawn while the header is clear. */
const SHOW_AT_PX = 3
/** Never run more physics steps than this in one frame (after a stall). */
const MAX_STEPS = 8

/**
 * The header's bottom hairline as a string. Cross it with the mouse and it
 * catches, bends into a V as you pull, slips off past STRING_MAX_PULL and
 * rings. Hovering a nav link taps it and slides an accent highlight along it
 * to that link. Letters marked `data-ride-letter` bob with the line.
 *
 * Mount only for a fine pointer without reduced motion: the header keeps its
 * CSS border otherwise. No frame is requested while the string is still, so a
 * resting header costs one cheap pointermove check.
 */
export function HeaderString({
  header,
  solid,
}: {
  header: RefObject<HTMLElement | null>
  solid: boolean
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const baseRef = useRef<SVGPathElement>(null)
  const hiRef = useRef<SVGPathElement>(null)
  const clipRef = useRef<SVGRectElement>(null)
  const solidRef = useRef(solid)
  const redrawRef = useRef<() => void>(() => {})
  const clipId = `header-string-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  useEffect(() => {
    solidRef.current = solid
    redrawRef.current()
  }, [solid])

  useEffect(() => {
    const host = header.current
    const base = baseRef.current
    const hi = hiRef.current
    const clip = clipRef.current
    if (!host || !base || !hi || !clip) return

    const s = createString()
    let width = host.clientWidth
    let height = host.offsetHeight
    let letters: { el: HTMLElement; k: number }[] = []
    let mx = 0
    let my = 0 // pointer y relative to the resting line
    let prevRel: number | null = null
    let caught = false
    let raf = 0
    let last = 0
    let acc = 0
    let hx = 0
    let hw = 0
    let tx = 0
    let tw = 0

    const measure = () => {
      width = host.clientWidth
      height = host.offsetHeight
      const box = host.getBoundingClientRect()
      letters = Array.from(host.querySelectorAll<HTMLElement>('[data-ride-letter]'), (el) => {
        const r = el.getBoundingClientRect()
        return { el, k: indexAt(r.left - box.left + r.width / 2, width) }
      })
    }

    const draw = () => {
      let d = 'M0 0.5'
      for (let j = 1; j < STRING_POINTS; j++) {
        const x = (j * width) / (STRING_POINTS - 1)
        d += `L${x.toFixed(1)} ${(0.5 + s.y[j]).toFixed(2)}`
      }
      base.setAttribute('d', d)
      hi.setAttribute('d', d)
      // While the header is clear (page top) it has no hairline, so the line
      // only appears as it moves, and fades back out as it settles.
      base.style.opacity = solidRef.current ? '1' : String(Math.min(1, peak(s) / SHOW_AT_PX))
      clip.setAttribute('x', String(hx))
      clip.setAttribute('width', String(Math.max(0, hw)))
      for (const { el, k } of letters) {
        el.style.transform = s.y[k] ? `translateY(${(s.y[k] * RIDE).toFixed(2)}px)` : ''
      }
    }
    redrawRef.current = draw

    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
      last = now
      if (caught) {
        const k = indexAt(mx, width)
        if (Math.abs(my) > STRING_MAX_PULL) caught = false
        else holdAt(s, k, my)
      }
      if (!caught) {
        acc += dt
        let n = 0
        while (acc >= 1 / STRING_STEP_HZ && n < MAX_STEPS) {
          stepString(s)
          acc -= 1 / STRING_STEP_HZ
          n++
        }
        if (n === MAX_STEPS) acc = 0
      }
      const ease = 1 - Math.pow(1 - 0.18, dt * 60)
      hx += (tx - hx) * ease
      hw += (tw - hw) * ease
      const gliding = Math.abs(tx - hx) + Math.abs(tw - hw) > 0.3
      const moving = caught || energy(s) > STRING_REST
      if (!moving) rest(s)
      if (!gliding) {
        hx = tx
        hw = tw
      }
      draw()
      if (moving || gliding) raf = requestAnimationFrame(frame)
      else {
        raf = 0
        last = 0
        acc = 0
      }
    }
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(frame)
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      mx = e.clientX
      my = e.clientY - height
      if (caught) return wake()
      // Only the band around the line can catch it. Anywhere else, forget
      // the last offset so a jump into the band does not count as a cross.
      if (Math.abs(my) > 40) {
        prevRel = null
        return
      }
      const rel = my - s.y[indexAt(mx, width)]
      if (crossed(prevRel, rel)) {
        caught = true
        wake()
      }
      prevRel = rel
    }
    const letGo = () => {
      caught = false
      prevRel = null
      wake()
    }

    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('nav a'))
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const box = host.getBoundingClientRect()
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const centre = r.left - box.left + r.width / 2
      if (tw === 0) {
        hx = centre
        hw = 0
      }
      tx = r.left - box.left - 6
      tw = r.width + 8
      if (!caught) tapAt(s, indexAt(centre, width), TAP)
      wake()
    }
    const onLeave = () => {
      tx += tw / 2
      tw = 0
      wake()
    }

    measure()
    draw()
    const ro = new ResizeObserver(() => {
      rest(s)
      measure()
      draw()
    })
    ro.observe(host)
    document.fonts?.ready.then(measure).catch(() => {})
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('blur', letGo)
    document.documentElement.addEventListener('pointerleave', letGo)
    for (const a of links) {
      a.addEventListener('pointerenter', onEnter)
      a.addEventListener('pointerleave', onLeave)
    }
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('blur', letGo)
      document.documentElement.removeEventListener('pointerleave', letGo)
      for (const a of links) {
        a.removeEventListener('pointerenter', onEnter)
        a.removeEventListener('pointerleave', onLeave)
      }
      for (const { el } of letters) el.style.transform = ''
      redrawRef.current = () => {}
    }
  }, [header])

  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 -bottom-px h-px w-full overflow-visible"
    >
      <defs>
        <clipPath id={clipId}>
          <rect ref={clipRef} x="0" y="-40" width="0" height="80" />
        </clipPath>
      </defs>
      <path ref={baseRef} fill="none" stroke="currentColor" strokeWidth="1" className="text-edge" />
      <path
        ref={hiRef}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-accent"
        clipPath={`url(#${clipId})`}
      />
    </svg>
  )
}
