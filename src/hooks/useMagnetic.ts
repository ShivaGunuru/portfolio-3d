import { useEffect, type RefObject } from 'react'

import { magneticOffset } from '../effects/magnetic'

/**
 * Pulls `target` toward the pointer while it is near. Writes `--mag-x` and
 * `--mag-y`, which the `.magnetic` class turns into the CSS `translate`
 * property: separate from `transform`, so it composes with the Reveal lift and
 * the Hero camera instead of overwriting them.
 *
 * `anchor` is a wrapper that never moves; the pull is measured from it, so the
 * offset can never feed back into its own measurement.
 *
 * Costs nothing off screen: the window listener exists only while the anchor
 * is in view, and work is coalesced into one rAF per frame.
 */
export function useMagnetic(
  anchor: RefObject<HTMLElement | null>,
  target: RefObject<HTMLElement | null>,
  { enabled, paused }: { enabled: boolean; paused: () => boolean },
) {
  useEffect(() => {
    const a = anchor.current
    const t = target.current
    if (!enabled || !a || !t) return

    let px = 0
    let py = 0
    let raf = 0
    let moved = false
    let listening = false

    const write = (x: number, y: number) => {
      const atRest = x === 0 && y === 0
      if (atRest === moved) {
        // Springs back with a little overshoot, follows with none.
        t.toggleAttribute('data-mag-rest', atRest)
        moved = !atRest
      }
      t.style.setProperty('--mag-x', `${x.toFixed(2)}px`)
      t.style.setProperty('--mag-y', `${y.toFixed(2)}px`)
    }
    const reset = () => {
      cancelAnimationFrame(raf)
      raf = 0
      if (moved) write(0, 0)
    }

    const frame = () => {
      raf = 0
      if (paused()) return reset()
      const o = magneticOffset(px, py, a.getBoundingClientRect())
      write(o.x, o.y)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      px = e.clientX
      py = e.clientY
      if (!raf) raf = requestAnimationFrame(frame)
    }

    const listen = (on: boolean) => {
      if (on === listening) return
      listening = on
      if (on) window.addEventListener('pointermove', onMove, { passive: true })
      else {
        window.removeEventListener('pointermove', onMove)
        reset()
      }
    }

    const io = new IntersectionObserver(([entry]) => listen(entry.isIntersecting))
    io.observe(a)
    window.addEventListener('blur', reset)
    document.documentElement.addEventListener('pointerleave', reset)

    return () => {
      io.disconnect()
      listen(false)
      window.removeEventListener('blur', reset)
      document.documentElement.removeEventListener('pointerleave', reset)
      t.style.removeProperty('--mag-x')
      t.style.removeProperty('--mag-y')
      t.removeAttribute('data-mag-rest')
    }
  }, [anchor, target, enabled, paused])
}
