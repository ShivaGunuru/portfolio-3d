import { useEffect, useRef, type RefObject } from 'react'
import { gsap } from 'gsap'

/** Never more drops alive than this. */
const MAX_DROPS = 5
/** A new drop gathers this often while the pointer stays on the button. */
const SPAWN_MS = 380
/** How far below the pill a drop falls before it pinches off, in px. */
const FALL = 18

/**
 * Ink drops that gather on the underside of the pill and fall away while the
 * pointer is over it. `layer` holds the pill (its first child) and the drops;
 * the goo filter on it merges a drop with the pill until it stretches thin
 * enough to break off.
 *
 * The filter is set only while a drop exists: a resting button pays nothing.
 * `canDrip` is checked before every drop, and a false answer clears the ones
 * already falling (the Hero push is about to magnify the button ~40x).
 */
export function useInkDrip(
  host: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
  { enabled, canDrip, filterId }: { enabled: boolean; canDrip: () => boolean; filterId: string },
) {
  // Read through a ref so a fresh closure each render does not re-run the effect.
  const canDripRef = useRef(canDrip)
  canDripRef.current = canDrip

  useEffect(() => {
    const h = host.current
    const l = layer.current
    if (!enabled || !h || !l) return

    const drops = new Set<HTMLSpanElement>()
    let timer = 0

    const settle = () => {
      if (drops.size === 0) l.style.filter = 'none'
    }
    const clear = () => {
      for (const d of drops) {
        gsap.killTweensOf(d)
        d.remove()
      }
      drops.clear()
      settle()
    }
    const stop = (now: boolean) => {
      window.clearInterval(timer)
      timer = 0
      if (now) clear()
    }

    const spawn = () => {
      if (!canDripRef.current()) return stop(true)
      if (drops.size >= MAX_DROPS) return
      const pill = l.firstElementChild as HTMLElement | null
      if (!pill) return

      const size = gsap.utils.random(9, 14)
      const d = document.createElement('span')
      d.className = 'absolute rounded-full bg-fg'
      Object.assign(d.style, {
        width: `${size}px`,
        height: `${size}px`,
        left: `${pill.offsetLeft + pill.offsetWidth * gsap.utils.random(0.22, 0.78) - size / 2}px`,
        // Born just inside the pill's bottom edge, so it starts merged with it.
        top: `${pill.offsetTop + pill.offsetHeight - size * 0.9}px`,
      })
      l.appendChild(d)
      drops.add(d)
      l.style.filter = `url(#${filterId})`

      gsap
        .timeline({
          onComplete: () => {
            d.remove()
            drops.delete(d)
            settle()
          },
        })
        .to(d, { y: size * 0.45, scaleY: 1.15, duration: 0.45, ease: 'sine.inOut' })
        .to(d, { y: FALL + size, scale: 0.35, duration: 0.7, ease: 'power2.in' })
    }

    const onEnter = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || timer) return
      spawn()
      timer = window.setInterval(spawn, SPAWN_MS)
    }
    const onLeave = () => stop(false)
    const onClick = () => stop(true)

    h.addEventListener('pointerenter', onEnter)
    h.addEventListener('pointerleave', onLeave)
    h.addEventListener('click', onClick)
    return () => {
      h.removeEventListener('pointerenter', onEnter)
      h.removeEventListener('pointerleave', onLeave)
      h.removeEventListener('click', onClick)
      stop(true)
    }
  }, [host, layer, enabled, filterId])
}
