import { useEffect, type RefObject } from 'react'

import { isSoundOn, swish } from '../audio/sfx'
import { usePrefersReducedMotion } from './usePrefersReducedMotion'

/** Moves further apart than this (ms) start a new stroke rather than measure a speed. */
const GAP_MS = 80
/** How much of each new reading the running speed takes (a light smoothing). */
const SMOOTH = 0.45

/**
 * Voices the Contact ink: a soft swish when the pointer stirs it fast, louder
 * and a touch higher the faster it goes (`swishFor`). Mouse moves and finger
 * drags over the section both count. Listens on the section only, passively,
 * and does no arithmetic at all while sound is off.
 *
 * Not under reduced motion: no ink is drawn there, and a stir sound over a
 * still section would describe something that is not happening.
 *
 * A finger drag only counts if it began in Contact (touch events stay with
 * the element they started on). The ink itself follows drags that begin
 * above it too; the swish deliberately does not, rather than keep window
 * listeners alive for it.
 */
export function useInkSwish(section: RefObject<HTMLElement | null>) {
  const reducedMotion = usePrefersReducedMotion()
  useEffect(() => {
    const el = section.current
    if (!el || reducedMotion) return
    let lx = 0
    let ly = 0
    let lt = -Infinity
    let speed = 0

    const at = (x: number, y: number, t: number) => {
      if (!isSoundOn()) return
      const dt = t - lt
      if (dt > GAP_MS) speed = 0
      else if (dt > 0) {
        speed += (Math.hypot(x - lx, y - ly) / dt - speed) * SMOOTH
        swish(speed)
      }
      lx = x
      ly = y
      lt = t
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') at(e.clientX, e.clientY, e.timeStamp)
    }
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0]
      if (t) at(t.clientX, t.clientY, e.timeStamp)
    }

    el.addEventListener('pointermove', onMove, { passive: true })
    el.addEventListener('touchmove', onTouch, { passive: true })
    return () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('touchmove', onTouch)
    }
  }, [section, reducedMotion])
}
