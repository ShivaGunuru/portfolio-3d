import { useCallback, useRef, type CSSProperties } from 'react'

import { hero, marquee, site } from '../../content/site'
import { HERO_PIN_DISTANCE, isPushing } from '../../hero/heroTimeline'
import { CtaLink } from '../CtaLink'
import { useHeroCamera } from '../../hooks/useHeroCamera'
import { useIsCompact } from '../../hooks/useIsCompact'
import { usePinnedStage } from '../../hooks/usePinnedStage'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { HeroCutoutStage } from '../HeroCutoutStage'
import { HeroLensCard } from '../HeroLensCard'
import { Reveal } from '../Reveal'

/** One run of the band: long enough to span its 200vw box plus the drift. */
const BAND_RUN = Array.from({ length: 14 }, () => `${site.role} ${marquee.separator} `).join('')

/**
 * The Hero is one pinned sequence (see src/hero/heroTimeline.ts): a poster
 * lock-up, then a camera push into the left lens of the sunglasses, then an
 * ink card of the project titles whose bands open onto Work.
 *
 * Layer order inside the camera: the back name is painted first, so the
 * portrait (a true cut-out with a transparent background) sits in front of
 * it with ordinary blending. The name shows only around the subject, never
 * through them.
 */
export function Hero() {
  const sectionRef = useRef<HTMLElement>(null)
  const progress = usePinnedStage(sectionRef, { distance: HERO_PIN_DISTANCE, phone: 'sticky' })
  const posterProgress = useRef(0)
  const reducedMotion = usePrefersReducedMotion()
  const compact = useIsCompact()
  const active = !reducedMotion && !compact
  // Stable, so the CTA's effects are not torn down on every render.
  const ctaPaused = useCallback(() => isPushing(progress.current), [progress])

  const cameraRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const backNameRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLDivElement>(null)
  const bandRunRef = useRef<HTMLDivElement>(null)
  const stillRef = useRef<HTMLImageElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  useHeroCamera(
    {
      camera: cameraRef,
      box: boxRef,
      backName: backNameRef,
      band: bandRef,
      bandRun: bandRunRef,
      still: stillRef,
      card: cardRef,
    },
    { progress, posterProgress, active, compact },
  )

  return (
    // Negative margins undo main's side padding so the band and the back name
    // can run edge to edge; the grid puts the padding back. They sit on this
    // wrapper, not on the section, because the section is what gets pinned:
    // GSAP moves a pinned element's margins onto its pin spacer and fixes its
    // width at the content width, which silently cut both layers off a
    // gutter short of the right edge.
    //
    // On an upright phone this wrapper is also the tall track the section
    // sticks inside (see usePinnedStage). The section there is 100lvh, the size
    // of the screen with the address bar gone, so nothing resizes as the bar
    // moves. While the bar is showing it covers the section's bottom --bar
    // pixels, which is why the band grows by --bar: its ink runs on underneath
    // the bar, with its text in the part above it.
    <div
      className="-mx-6 sm:-mx-gutter poster:max-md:motion-safe:h-[calc(100lvh+var(--pin))]"
      style={{ '--pin': `${HERO_PIN_DISTANCE}svh` } as CSSProperties}
    >
    <section
      id="hero"
      aria-labelledby="hero-heading"
      ref={sectionRef}
      className="relative min-h-svh overflow-hidden [--band-h:clamp(5rem,15svh,9rem)] [--bar:0px] poster:h-svh poster:max-md:sticky poster:max-md:top-0 poster:max-md:h-lvh poster:max-md:[--band-h:clamp(3.75rem,10svh,5.5rem)] poster:max-md:[--bar:calc(100lvh-100svh)]"
    >
      {/* GPU promotion (will-change) for this layer is set per frame by
          useHeroCamera, only while the zoom is modest: see PROMOTE_MAX_ZOOM. */}
      <div
        ref={cameraRef}
        className="flex min-h-svh origin-top-left flex-col justify-center poster:absolute poster:inset-0 poster:block poster:min-h-0"
      >
        <div
          ref={backNameRef}
          aria-hidden="true"
          className="pointer-events-none absolute left-0 hidden font-display text-[clamp(9rem,30svh,22rem)] leading-[0.8] font-extrabold tracking-[-0.03em] whitespace-nowrap text-poster uppercase poster:block"
        >
          {site.name}
          {'   '}
          {site.name}
        </div>

        {/* The grid stops at the band's top edge, so the band can never sit
            over the headline or the call to action. On portrait screens
            (tablets held upright) two columns squeezed the portrait into a
            corner, 361px wide on an iPad Air with half the screen empty above
            it, so there it stacks: copy on top, portrait beneath it, sized by
            useHeroCamera to fill the room left above the band. */}
        <div className="page-shell grid w-full items-center gap-16 px-6 pt-24 pb-16 sm:px-gutter poster:absolute poster:inset-x-0 poster:top-0 poster:bottom-[calc(var(--band-h)+var(--bar))] poster:grid-cols-[1fr_1.2fr] poster:pt-20 poster:pb-6 poster:portrait:grid-cols-1 poster:portrait:content-start poster:portrait:gap-8 poster:max-md:gap-3 poster:max-md:pt-[4.5rem] poster:max-md:pb-0">
          <Reveal className="flex max-w-160 flex-col gap-6 sm:gap-[26px] poster:max-md:gap-3" stagger={0.1} delay={0.15}>
            <p className="font-mono text-xs tracking-[0.2em] text-dim uppercase">{hero.eyebrow}</p>

            {/* On desktop the headline is sized by viewport height as well as
                width: the whole column has to fit above the band, and Syne is
                wide enough that the width-only size wrapped this line to seven
                lines (501px of headline at 1366x768), pushing the subline and
                the call to action under the band. */}
            <h1
              id="hero-heading"
              className="font-display text-[clamp(2.5rem,5.4vw,4.875rem)] leading-[0.98] font-extrabold tracking-[-0.025em] text-balance poster:min-md:text-[clamp(2rem,min(4.2vw,6.8svh),4.25rem)] poster:min-md:portrait:text-[clamp(2.25rem,6.2vw,4.25rem)] poster:max-md:text-[clamp(1.625rem,min(8.4vw,4svh),2.75rem)]"
            >
              {hero.headline}
            </h1>

            <p className="max-w-130 text-lg leading-relaxed font-light text-muted text-pretty sm:text-[19px] poster:max-md:text-[clamp(0.875rem,min(3.9vw,2svh),1.0625rem)] poster:max-md:leading-snug">
              {hero.subline}
            </p>

            <div className="mt-1.5 flex flex-wrap items-center gap-5 font-mono text-xs tracking-[0.14em] uppercase poster:max-md:mt-0 poster:max-md:gap-x-4 poster:max-md:gap-y-1 poster:max-md:tracking-[0.06em]">
              <CtaLink
                href={hero.cta.href}
                label={hero.cta.label}
                paused={ctaPaused}
                className="px-8 py-4 poster:max-md:px-5 poster:max-md:py-3"
              />
              <a
                href={`mailto:${site.email}`}
                className="py-1 text-muted normal-case transition-colors hover:text-accent poster:max-md:[@media(max-height:600px)]:hidden"
              >
                {site.email}
              </a>
            </div>
          </Reveal>

          {/* No background on this box: the frames are cut out, so the back
              name and the page show through around the subject. */}
          <HeroCutoutStage
            progress={posterProgress}
            boxRef={boxRef}
            stillRef={stillRef}
            className="w-full max-w-2xl justify-self-center poster:portrait:max-w-[46rem] poster:max-md:-mx-6 poster:max-md:w-[calc(100%+3rem)] poster:max-md:max-w-none sm:poster:max-md:-mx-gutter sm:poster:max-md:w-[calc(100%+5rem)]"
          />
        </div>

        {/* 200vw wide and starting half a viewport off-screen, so neither end
            ever comes into view while the camera pushes in. */}
        <div
          ref={bandRef}
          aria-hidden="true"
          className="absolute bottom-0 -left-[50vw] hidden h-[calc(var(--band-h)+var(--bar))] w-[200vw] items-start overflow-hidden bg-fg poster:flex"
        >
          <div
            ref={bandRunRef}
            className="flex h-(--band-h) shrink-0 items-center font-display text-[calc(var(--band-h)*0.58)] leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap text-bg uppercase"
          >
            {BAND_RUN}
          </div>
        </div>
      </div>

      {active && <HeroLensCard cardRef={cardRef} />}
    </section>
    </div>
  )
}
