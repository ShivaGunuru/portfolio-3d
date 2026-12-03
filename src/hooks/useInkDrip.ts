import { useEffect, useRef, type RefObject } from 'react'
import { gsap } from 'gsap'

/** Never more drops alive than this. */
const MAX_DROPS = 5
/** A new drop gathers this often, all the time the button is on screen. */
const SPAWN_MS = 380
/** How far below the pill a drop falls before it pinches off, in px. */
const FALL = 18
/** Drops in the burst a finger press sheds, and the gap between them. */
const PRESS_DROPS = 3
const PRESS_GAP_MS = 120

/**
 * Ink drops that gather on the underside of the pill and fall away,
 * continuously, whether or not the pointer is over it (the owner wanted it
 * dripping by default; only the magnet waits for the cursor). A finger press
 * sheds an extra short burst. `layer` holds the pill (its first child) and the
 * drops; the goo filter on it merges a drop with the pill until it stretches
 * thin enough to break off.
 *
 * Dripping runs only while the button is in view and the tab is visible, so
 * off screen it costs nothing, and the filter is still dropped whenever no
 * drop exists. `canDrip` is checked before every drop: a false answer clears
 * the ones already falling (the Hero push is about to magnify the button
 * ~40x) and dripping resumes on its own once it answers true again.
 *
 * `onDrop` is called the moment a drop pinches off the pill and starts to
 * fall (the CTA voices it while hovered), so a sound lands with the picture.
 */
export function useInkDrip(
  host: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
  {
    enabled,
    canDrip,
    filterId,
    onDrop,
  }: { enabled: boolean; canDrip: () => boolean; filterId: string; onDrop?: () => void },
) {
  // Read through refs so a fresh closure each render does not re-run the effect.
  const canDripRef = useRef(canDrip)
  canDripRef.current = canDrip
  const onDropRef = useRef(onDrop)
  onDropRef.current = onDrop

  useEffect(() => {
    const h = host.current
    const l = layer.current
    if (!enabled || !h || !l) return

    const drops = new Set<HTMLSpanElement>()
    const timeouts = new Set<number>()
    let timer = 0
    let inView = false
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

    const spawn = () => {
      if (!canDripRef.current()) return clear()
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
        .call(() => onDropRef.current?.())
        .to(d, { y: FALL + size, scale: 0.35, duration: 0.7, ease: 'power2.in' })
    }

    // Drip while visible; stop (letting falling drops finish) otherwise.
    const sync = () => {
      const run = inView && !document.hidden
      if (run && !timer) {
        spawn()
        timer = window.setInterval(spawn, SPAWN_MS)
      } else if (!run && timer) {
        window.clearInterval(timer)
        timer = 0
      }
    }
    const io = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      sync()
    })
    io.observe(h)

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      for (let i = 0; i < PRESS_DROPS; i++) later(spawn, i * PRESS_GAP_MS)
    }

    document.addEventListener('visibilitychange', sync)
    h.addEventListener('pointerdown', onDown)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', sync)
      h.removeEventListener('pointerdown', onDown)
      for (const id of timeouts) window.clearTimeout(id)
      timeouts.clear()
      window.clearInterval(timer)
      timer = 0
      clear()
    }
  }, [host, layer, enabled, filterId])
}
