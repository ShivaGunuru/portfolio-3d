import { useLayoutEffect, useRef } from 'react'

import { contact, contactLinks } from '../../content/site'
import { useInkSwish } from '../../hooks/useInkSwish'
import { InkCursor } from '../InkCursor'
import { InkFluid } from '../InkFluid'
import { Reveal } from '../Reveal'
import { SectionHeading } from '../SectionHeading'

export function Contact() {
  const sectionRef = useRef<HTMLElement>(null)
  const headlineRef = useRef<HTMLHeadingElement>(null)
  const lineRef = useRef<HTMLDivElement>(null)
  useInkSwish(sectionRef)

  // Both ink layers are clipped to start at the section's top hairline
  // (`--ink-top`, read by their clip-path), never in the padding above it.
  // Measured, not a constant: the column is vertically centred inside a
  // min-height, so the rule's offset changes with the viewport. A clip only
  // hides drawing, so pointer coordinates and the fluid keep the full section.
  useLayoutEffect(() => {
    const section = sectionRef.current
    const line = lineRef.current
    if (!section || !line) return
    const set = () => section.style.setProperty('--ink-top', `${line.offsetTop}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(section)
    return () => ro.disconnect()
  }, [])

  return (
    // bg-bg is load-bearing: both ink layers blend with `difference`, which
    // sees only what is inside this section's stacking context (z-10). With
    // no background of its own there is nothing white for the ink to invert.
    <section
      ref={sectionRef}
      id="contact"
      aria-labelledby="contact-heading"
      className="page-shell relative z-10 flex min-h-[70svh] flex-col justify-center bg-bg pt-30 pb-35"
    >
      {/* Zero-height marker at the heading's top border: where the ink starts. */}
      <div ref={lineRef} aria-hidden="true" />
      <SectionHeading
        id="contact-heading"
        label={contact.eyebrow}
        meta={contact.meta}
      />

      <Reveal className="flex flex-col gap-9" stagger={0.1}>
        <h3
          ref={headlineRef}
          className="max-w-190 font-display text-[clamp(2.25rem,5vw,4.25rem)] leading-none font-extrabold tracking-[-0.025em] text-balance"
        >
          {contact.headline}
        </h3>

        <ul className="flex flex-wrap gap-x-16">
          {contactLinks.map((link) => (
            <li key={link.href} className="min-w-70 flex-1 border-b border-edge">
              <a
                href={link.href}
                {...(link.href.startsWith('http')
                  ? { target: '_blank', rel: 'noreferrer noopener' }
                  : {})}
                className="block py-3.5 font-mono text-[13px] tracking-[0.1em] uppercase transition-colors hover:text-accent"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <p className="mt-10 font-mono text-[11px] tracking-[0.14em] text-faint uppercase">
          {contact.signoff}
        </p>
      </Reveal>

      {/* Fluid first, trail last: both are difference layers painted over the
          copy so it inverts where ink sits behind it. Where the two overlap
          their differences cancel, which is intended. */}
      <InkFluid section={sectionRef} target={headlineRef} />
      <InkCursor section={sectionRef} />
    </section>
  )
}
