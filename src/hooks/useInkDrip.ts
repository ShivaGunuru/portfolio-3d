import { useEffect, useRef, type RefObject } from 'react'
import { gsap } from 'gsap'

/** Never more drops alive than this. */
const MAX_DROPS = 5
/** A new drop gathers this often while the pointer stays on the button. */
const SPAWN_MS = 380
/** How far below the pill a drop falls before it pinches off, in px. */
const FALL = 18
/** Drops in the burst a finger press sheds, and the gap between them. */
const PRESS_DROPS = 3
const PRESS_GAP_MS = 120
/** Wait after the button settles on screen before the one welcome drip (touch). */
const WELCOME_DELAY_MS = 700

/**
 * Ink drops that gather on the underside of the pill and fall away while the
 * mouse is over it. Touch has no hover, so there a press sheds a short burst,
 * and with `welcome` one slow drop falls the first time the button is on
 * screen, so a phone visitor sees the ink without having to find it. `layer` holds the pill (its first child) and the drops;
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
  {
    enabled,
    canDrip,
    filterId,
    welcome = false,
  }: { enabled: boolean; canDrip: () => boolean; filterId: string; welcome?: boolean },
) {
  // Read through a ref so a fresh closure each render does not re-run the effect.
  const canDripRef = useRef(canDrip)
  canDripRef.current = canDrip

  useEffect(() => {
    const h = host.current
    const l = layer.current
    if (!enabled || !h || !l) return

    const drops = new Set<HTMLSpanElement>()
    const timeouts = new Set<number>()
    let timer = 0
    let lastPointer = ''
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timeouts.delete(id)
        fn()
      }, ms)
      timeouts.add(id)
    }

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
    const onDown = (e: PointerEvent) => {
      lastPointer = e.pointerType
      if (e.pointerType === 'mouse') return
      for (let i = 0; i < PRESS_DROPS; i++) later(spawn, i * PRESS_GAP_MS)
    }
    // A mouse click clears the drops at once. A tap does not: the burst it
    // just started is the feedback, and it is gone in about a second anyway.
    const onClick = () => {
      if (lastPointer === 'mouse' || lastPointer === '') stop(true)
    }

    let io: IntersectionObserver | null = null
    if (welcome) {
      io = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting) return
          io?.disconnect()
          io = null
          later(spawn, WELCOME_DELAY_MS)
        },
        { threshold: 1 },
      )
      io.observe(h)
    }

    h.addEventListener('pointerenter', onEnter)
    h.addEventListener('pointerleave', onLeave)
    h.addEventListener('pointerdown', onDown)
    h.addEventListener('click', onClick)
    return () => {
      io?.disconnect()
      for (const id of timeouts) window.clearTimeout(id)
      timeouts.clear()
      h.removeEventListener('pointerenter', onEnter)
      h.removeEventListener('pointerleave', onLeave)
      h.removeEventListener('pointerdown', onDown)
      h.removeEventListener('click', onClick)
      stop(true)
    }
  }, [host, layer, enabled, filterId, welcome])
}
