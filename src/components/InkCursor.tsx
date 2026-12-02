import { useEffect, useId, useRef, type RefObject } from 'react'

import { pushBlobs, spawnAlong, stepBlobs, type Blob } from '../effects/inkTrail'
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
 * With a mouse it follows the cursor. With touch it follows the finger while
 * it drags (scrolls) through the section: touchmove keeps firing during a
 * native scroll, so the trail is drawn where the finger has been on the
 * page. Nothing at all under reduced motion: the canvas is not even mounted. The section must have its own opaque background (`bg-bg`), because
 * `difference` blends only with what is inside the section's stacking context.
 */
export function InkCursor({ section }: { section: RefObject<HTMLElement | null> }) {
  const reducedMotion = usePrefersReducedMotion()
  const enabled = !reducedMotion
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

    let touching = false
    const inkAt = (clientX: number, clientY: number) => {
      const rect = host.getBoundingClientRect()
      const p = { x: clientX - rect.left, y: clientY - rect.top }
      blobs = pushBlobs(blobs, last ? spawnAlong(last.x, last.y, p.x, p.y) : spawnAlong(p.x, p.y, p.x, p.y))
      last = p
      if (!raf) {
        canvas.style.visibility = 'visible'
        raf = requestAnimationFrame(frame)
      }
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') inkAt(e.clientX, e.clientY)
    }
    // On window, not the section: a touch's events stay with the element it
    // started on, so a finger that began above Contact and scrolled into it
    // would otherwise draw nothing.
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!t) return
      touching = true
      const r = host.getBoundingClientRect()
      if (t.clientY < r.top || t.clientY > r.bottom) {
        last = null
        return
      }
      inkAt(t.clientX, t.clientY)
    }
    const onTouchEnd = () => {
      touching = false
      last = null
    }
    const onLeave = () => {
      last = null
    }
    // Scrolling moves the section under a still mouse; start a fresh stroke.
    // Not while a finger is down: there the scroll IS the stroke.
    const onScroll = () => {
      if (!touching) last = null
    }

    host.addEventListener('pointermove', onMove, { passive: true })
    host.addEventListener('pointerleave', onLeave)
    // Window touch listeners exist only while Contact is near the screen.
    // Each touchmove reads the section's rect, and during the Hero sequence
    // (styles written every frame) that read would force a layout per event.
    const addTouch = () => {
      window.addEventListener('touchstart', onTouch, { passive: true })
      window.addEventListener('touchmove', onTouch, { passive: true })
      window.addEventListener('touchend', onTouchEnd)
      window.addEventListener('touchcancel', onTouchEnd)
    }
    const removeTouch = () => {
      window.removeEventListener('touchstart', onTouch)
      window.removeEventListener('touchmove', onTouch)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      onTouchEnd()
    }
    const near = new IntersectionObserver(([entry]) => (entry.isIntersecting ? addTouch() : removeTouch()), {
      rootMargin: '50% 0px',
    })
    near.observe(host)
    window.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerleave', onLeave)
      near.disconnect()
      removeTouch()
      window.removeEventListener('scroll', onScroll)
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
