import { useSyncExternalStore } from 'react'

import { isSoundOn, setSoundOn, subscribeSound } from '../audio/sfx'
import { sound } from '../content/site'

/**
 * The header's sound switch: a speaker with waves when on, struck through
 * when off, and the state in words beside it from the sm breakpoint up (on a
 * phone the bar has no room).
 *
 * Both states' words sit in the same grid cell and the inactive one is only
 * made invisible, so the button is always as wide as the longer one and
 * switching never nudges the nav beside it.
 *
 * A switch, named "Sound" with its state in aria-checked, so a screen reader
 * says "Sound, switch, off" rather than a bare "Sound off, button", which
 * could be the state or the action. The visible words are hidden from it
 * (the switch already says the state) and contain the name, so a speech user
 * saying "click Sound" finds it.
 *
 * It voices itself (`data-sfx="own"`): the engine plays the on and off
 * clicks, so the site-wide press sound must not double them.
 *
 * Its words do not ride the header string, deliberately: the stacked pair
 * would need its own letter split for an effect nobody would miss here.
 */
export function SoundToggle() {
  const on = useSyncExternalStore(subscribeSound, isSoundOn, () => false)

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={sound.label}
      data-sfx="own"
      onClick={() => setSoundOn(!on)}
      className="flex items-center gap-2 py-2 font-mono text-xs tracking-[0.14em] text-muted uppercase transition-colors hover:text-accent"
    >
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" className="shrink-0">
        <path d="M1.5 5h2.5l3-2.5v9L4 9H1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        {on ? (
          <>
            <path d="M9.2 5.2a2.6 2.6 0 0 1 0 3.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            <path d="M10.9 3.5a5 5 0 0 1 0 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </>
        ) : (
          <path d="M9.5 5.3l3 3.4M12.5 5.3l-3 3.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        )}
      </svg>
      {/* Below sm there is no room for the words: the icon carries it. */}
      <span aria-hidden="true" className="hidden sm:grid">
        <span className={`[grid-area:1/1] ${on ? '' : 'invisible'}`}>{sound.on}</span>
        <span className={`[grid-area:1/1] ${on ? 'invisible' : ''}`}>{sound.off}</span>
      </span>
    </button>
  )
}
