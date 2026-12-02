import { useId, useRef } from 'react'

import { useFinePointer } from '../hooks/useFinePointer'
import { useInkDrip } from '../hooks/useInkDrip'
import { useMagnetic } from '../hooks/useMagnetic'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'

interface CtaLinkProps {
  href: string
  label: string
  /** Padding and the like, shared by both renderings. */
  className?: string
  /** True while the effects must hold still (the Hero push). Read per frame, so keep it stable. */
  paused: () => boolean
}

/**
 * The ink pill call to action. With a mouse: a magnetic pull and ink drops
 * falling from its underside while hovered. With touch: a burst of drops on
 * press and one welcome drip the first time it is on screen (the magnet needs
 * a hovering cursor, so it stays mouse only). Under reduced motion it is the
 * plain pill with nothing attached.
 *
 * The fill is not on the `<a>`: it lives in an aria-hidden layer with the
 * drops, so the goo filter can merge the two while the label stays crisp
 * above it. Keyboard focus moves and drips nothing; both effects read the
 * mouse only.
 *
 * Never give this a Tailwind `translate-*` utility: those write the same
 * `translate` property the magnet uses.
 */
export function CtaLink({ href, label, className = '', paused }: CtaLinkProps) {
  const fine = useFinePointer()
  const reducedMotion = usePrefersReducedMotion()
  const enabled = !reducedMotion

  const anchorRef = useRef<HTMLSpanElement>(null)
  const linkRef = useRef<HTMLAnchorElement>(null)
  const layerRef = useRef<HTMLSpanElement>(null)
  const filterId = `ink-goo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  useMagnetic(anchorRef, linkRef, { enabled: enabled && fine, paused })
  useInkDrip(linkRef, layerRef, { enabled, canDrip: () => !paused(), filterId, welcome: !fine })

  if (!enabled) {
    return (
      <a href={href} className={`rounded-full bg-fg text-bg transition-opacity hover:opacity-80 ${className}`}>
        {label}
      </a>
    )
  }

  return (
    <span ref={anchorRef} className="inline-flex">
      <a ref={linkRef} href={href} className={`magnetic relative isolate rounded-full text-bg ${className}`}>
        {/* Larger than the pill on every side, the bottom most, so the drops
            fall inside the filtered box instead of being clipped by it. */}
        <span
          ref={layerRef}
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-3 -top-3 -bottom-10 -z-10"
        >
          <span className="absolute inset-x-3 top-3 bottom-10 rounded-full bg-fg" />
        </span>
        {label}
        <svg aria-hidden="true" width="0" height="0" className="absolute">
          <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" />
            <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
          </filter>
        </svg>
      </a>
    </span>
  )
}
