import { useEffect, useId, useRef, type RefObject } from 'react'

import { pushBlobs, spawnAlong, stepBlobs, type Blob } from '../effects/inkTrail'
import { useFinePointer } from '../hooks/useFinePointer'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'

/** Sharper than this buys nothing a goo-filtered blob can show. */
const MAX_DPR = 1.5

/**
 * The complement of a token colour, so that under `mix-blend-mode: difference`
 * on the white page the ink comes out as exactly that token. Read through a
 * canvas, which normalises any CSS colour string to `#rrggbb`.
 */
function complementOf(token: string): string | null {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx || !raw) return null
  ctx.fillStyle = raw
  const hex = ctx.fillStyle
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null
  const n = parseInt(hex.slice(1), 16)
  const c = (shift: number) => (255 - ((n >> shift) & 255)).toString(16).padStart(2, '0')
  return `#${c(16)}${c(8)}${c(0)}`
}

/**
 * A liquid ink trail behind the mouse, over the Contact section. Where it
 * passes over text the text inverts to white, so nothing is ever hidden.
 *
 * Drawn as overlapping circles that shrink and sink, then merged by a goo
 * filter into one wet stroke. The canvas is `visibility: hidden` and no frame
 * is requested whenever no ink is left, so an idle section costs nothing.
 *
 * Mouse only, and nothing at all under reduced motion: the canvas is not even
 * mounted. The section must have its own opaque background (`bg-bg`), because
 * `difference` blends only with what is inside the section's stacking context.
 */
export function InkCursor({ section }: { section: RefObject<HTMLElement | null> }) {
  const fine = useFinePointer()
  const reducedMotion = usePrefersReducedMotion()
  const enabled = fine && !reducedMotion
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const filterId = `ink-trail-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  useEffect(() => {
    const host = section.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!enabled || !host || !canvas || !ctx) return

    const ink = complementOf('--color-fg')
    if (!ink) return
    let blobs: Blob[] = []
    let last: { x: number; y: number } | null = null
    let raf = 0
    let prev = 0
    let scale = 1

    const resize = () => {
      scale = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      canvas.width = Math.round(host.clientWidth * scale)
      canvas.height = Math.round(host.clientHeight * scale)
    }
    const ro = new ResizeObserver(resize)
    ro.observe(host)
    resize()

    const draw = () => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = ink
      ctx.beginPath()
      for (const b of blobs) {
        ctx.moveTo(b.x + b.r, b.y)
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
      }
      ctx.fill()
    }

    const frame = (now: number) => {
      // Capped, so a frame after a stall does not wipe the trail in one step.
      const dt = prev ? Math.min(0.05, (now - prev) / 1000) : 1 / 60
      prev = now
      blobs = stepBlobs(blobs, dt)
      draw()
      if (blobs.length) {
        raf = requestAnimationFrame(frame)
      } else {
        raf = 0
        prev = 0
        canvas.style.visibility = 'hidden'
      }
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const rect = host.getBoundingClientRect()
      const p = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      blobs = pushBlobs(blobs, last ? spawnAlong(last.x, last.y, p.x, p.y) : spawnAlong(p.x, p.y, p.x, p.y))
      last = p
      if (!raf) {
        canvas.style.visibility = 'visible'
        raf = requestAnimationFrame(frame)
      }
    }
    const onLeave = () => {
      last = null
    }

    host.addEventListener('pointermove', onMove, { passive: true })
    host.addEventListener('pointerleave', onLeave)
    // Scrolling moves the section under a still pointer; start a fresh stroke.
    window.addEventListener('scroll', onLeave, { passive: true })

    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onLeave)
    }
  }, [enabled, section])

  if (!enabled) return null

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full mix-blend-difference"
        style={{ visibility: 'hidden', filter: `url(#${filterId})` }}
      />
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <filter id={filterId} colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="7" />
          <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" />
        </filter>
      </svg>
    </>
  )
}
