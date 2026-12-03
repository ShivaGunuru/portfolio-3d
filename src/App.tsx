import { useEffect } from 'react'

import { installSfx } from './audio/sfx'
import { BottomMarquee } from './components/BottomMarquee'
import { SiteFooter } from './components/SiteFooter'
import { SiteHeader } from './components/SiteHeader'
import { About } from './components/sections/About'
import { Contact } from './components/sections/Contact'
import { Hero } from './components/sections/Hero'
import { Work } from './components/sections/Work'
import { useSmoothScroll } from './hooks/useSmoothScroll'

export default function App() {
  useSmoothScroll()
  // Site-wide link and button sounds, by delegation. Silent until the
  // visitor switches sound on in the header.
  useEffect(installSfx, [])

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:border focus:border-accent focus:bg-bg focus:px-4 focus:py-2 focus:font-mono focus:text-xs focus:tracking-[0.14em] focus:text-accent focus:uppercase"
      >
        Skip to content
      </a>

      <SiteHeader />

      {/* 3D stages live inside Hero and About, scoped to their own layout
          column — there is no page-wide canvas anymore. */}
      <main id="main" className="relative px-6 sm:px-gutter">
        <Hero />
        <Work />
        <About />
        <Contact />
      </main>

      {/* Outside main, which carries the page's horizontal padding, so this
          band is free to run edge to edge. */}
      <BottomMarquee />

      <SiteFooter />
    </>
  )
}
