import { useEffect, useRef, useState } from 'react'

import { nav, site } from '../content/site'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { HeaderString } from './HeaderString'
import { SoundToggle } from './SoundToggle'

/**
 * A label split into one span per letter, so the header string can lift each
 * letter by the line beneath it. The real text stays in an sr-only span: some
 * screen readers spell out a word made of separate elements letter by letter.
 */
function RideText({ text, ride }: { text: string; ride: boolean }) {
  if (!ride) return text
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {Array.from(text, (c, i) => (
          <span key={i} data-ride-letter className="inline-block whitespace-pre">
            {c}
          </span>
        ))}
      </span>
    </>
  )
}

/**
 * Scroll distance after which the header commits to a solid background.
 *
 * Small on purpose. The point is to be clear of the page top before any real
 * content can reach the header, not to wait for a particular section.
 */
const SOLID_AFTER_PX = 40

export function SiteHeader() {
  const [solid, setSolid] = useState(false)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const reducedMotion = usePrefersReducedMotion()
  // The string replaces the CSS hairline, so the border goes transparent
  // only when the string is actually there to draw it. Mouse and touch both.
  const string = !reducedMotion

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel) return
    // An observer on a strip covering the first SOLID_AFTER_PX of the page,
    // not a scroll listener. The listener ran on every scroll event, read
    // window.scrollY (forcing a layout whenever styles were dirty, which
    // during the Hero sequence is every frame) and handed React a state
    // update each time: measured at about 9% of the main thread over a
    // throttled scroll through the Hero, to answer one yes/no question. The
    // observer is told only when the strip crosses the top of the viewport.
    // Its first callback fires on observe, so a reload partway down the page
    // (or a link straight to #work) still starts solid.
    const io = new IntersectionObserver(([entry]) => setSolid(!entry.isIntersecting))
    io.observe(sentinel)
    return () => io.disconnect()
  }, [])

  return (
    <>
    {/* Absolutely positioned against the document, so it scrolls with the
        page while the header stays fixed. */}
    <div
      ref={sentinelRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0"
      style={{ height: SOLID_AFTER_PX }}
    />
    {/* The background is opaque once scrolled, and there is no backdrop-blur.
        Blur was what this used while the page was near-black, where smearing
        dark violet under a dark header was invisible. Against white it turned
        the display type passing underneath into grey mush directly behind the
        wordmark. Opaque is the only treatment that reliably separates a fixed
        bar from type this heavy; the hairline is what stops the white bar from
        dissolving into the white page. */}
    <header
      ref={headerRef}
      className={`fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b px-6 py-5 transition-colors duration-300 max-[359px]:px-4 sm:px-gutter ${
        solid ? `${string ? 'border-transparent' : 'border-edge'} bg-bg` : 'border-transparent bg-transparent'
      }`}
    >
      {/* py-2 takes the tap targets from 15px tall to 32px. Nav links set in
          12px mono are a fussy thing to hit on a phone otherwise, and 24px is
          the floor WCAG suggests. The bar grows with them, 64px to 73px, which
          is no problem: the header is fixed, so it displaces no content, and
          the 6rem scroll-padding-top that keeps anchor links clear of it was
          already generous enough to cover the difference. */}
      <a
        href="#hero"
        className="py-2 font-mono text-xs tracking-[0.18em] whitespace-nowrap text-fg uppercase transition-colors hover:text-accent max-[359px]:tracking-[0.12em]"
      >
        <RideText text={site.name} ride={string} />
      </a>

      {/* Phone gaps are tighter than desktop's 26px so the sound toggle fits:
          at 375px the bar needs name 112 + nav 190 + icon 14 + gaps + 48px
          padding, and with the old 24px gaps that came to 388px. Measure
          320, 360, 375 and 390 (string mounted) after touching any of this. */}
      <div className="flex items-center gap-2.5 max-[359px]:gap-2 sm:gap-[26px]">
        <nav aria-label="Primary">
          <ul className="flex gap-3.5 max-[359px]:gap-2.5 sm:gap-[26px]">
            {nav.map((item) => (
              <li key={item.href}>
                {/* With the string up, hovering a link plucks it and that
                    note is the hover sound, so the site-wide tick stands down. */}
                <a
                  href={item.href}
                  data-sfx-hover={string ? 'off' : undefined}
                  className="py-2 font-mono text-xs tracking-[0.14em] whitespace-nowrap text-muted uppercase transition-colors hover:text-accent max-[359px]:tracking-[0.1em]"
                >
                  <RideText text={item.label} ride={string} />
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <SoundToggle />
      </div>

      {string && <HeaderString header={headerRef} solid={solid} />}
    </header>
    </>
  )
}
