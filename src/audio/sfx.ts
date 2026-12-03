import {
  BED,
  MAX_VOICES,
  PLUCK_NOTES,
  SOUNDS,
  canRepeat,
  chimeFor,
  pluckVoice,
  swishFor,
  type SoundName,
} from './sfxPlan'

/**
 * The site's sound engine: one AudioContext, created on the first click of
 * the sound toggle (a user gesture, which is what lets a browser start
 * audio), never before. Off by default, every visit: the choice is kept in
 * memory only, because the privacy and cookie pages promise that nothing is
 * written to the visitor's browser storage.
 *
 * Nothing loads until sound is switched on: the one-shots (about 100KB
 * together) first, then the 1.5MB bed. While sound is off the site makes no
 * audio requests and every `play` call returns at its first line.
 */

let enabled = false
const listeners = new Set<() => void>()

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<AudioBuffer | null>>()
const lastPlayed = new Map<SoundName, number>()
let voices = 0

let bed: AudioBufferSourceNode | null = null
let bedGain: GainNode | null = null
let suspendTimer = 0

export function isSoundOn() {
  return enabled
}

export function subscribeSound(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function emit() {
  for (const fn of listeners) fn()
}

function context(): AudioContext | null {
  if (ctx) return ctx
  // No webkitAudioContext fallback on purpose: the WebKit builds that only
  // have it (before Safari 14.1) decode by callback and cannot chain
  // connect(), so the toggle would read on while staying silent. There it
  // simply stays off.
  if (typeof window.AudioContext !== 'function') return null
  ctx = new AudioContext()
  master = ctx.createGain()
  master.connect(ctx.destination)
  return ctx
}

function load(url: string): Promise<AudioBuffer | null> {
  const ready = buffers.get(url)
  if (ready) return Promise.resolve(ready)
  let p = loading.get(url)
  if (!p) {
    const c = ctx
    p = c
      ? fetch(url)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((data) => c.decodeAudioData(data))
          .then((buf) => {
            buffers.set(url, buf)
            return buf
          })
          .catch(() => {
            // A missing or undecodable file is silence, never an error on screen.
            loading.delete(url)
            return null
          })
      : Promise.resolve(null)
    loading.set(url, p)
  }
  return p
}

/** Switch sound on or off. Call it from a click or tap: browsers only start audio inside one. */
export function setSoundOn(on: boolean) {
  if (on === enabled) return
  if (on) {
    const c = context()
    if (!c) return // no Web Audio at all: the toggle simply stays off
    enabled = true
    window.clearTimeout(suspendTimer)
    // The confirmation first, then the rest of the one-shots, then the bed.
    // It waits for the resume as well as the file: once on.mp3 is cached the
    // load resolves at once, while a context suspended by an earlier switch
    // off reports 'running' only some time after resume() is called.
    void Promise.all([c.resume(), load(SOUNDS.on.file)])
      .then(() => play('on'))
      .catch(() => {})
    for (const s of Object.values(SOUNDS)) void load(s.file)
    startBed()
  } else {
    play('off')
    enabled = false
    stopBed()
    // Let the off click and the bed's fade finish, then stop the audio
    // thread altogether so a muted site costs nothing.
    window.clearTimeout(suspendTimer)
    suspendTimer = window.setTimeout(() => {
      if (!enabled) void ctx?.suspend()
    }, (BED.fadeOutS + 0.4) * 1000)
  }
  emit()
}

/** Play one sound now. Silently does nothing while sound is off or the file is still loading. */
export function play(name: SoundName, { gain = 1, rate = 1 }: { gain?: number; rate?: number } = {}) {
  if (!enabled || !ctx || !master || ctx.state !== 'running') return
  const spec = SOUNDS[name]
  const buf = buffers.get(spec.file)
  if (!buf) return
  const now = performance.now()
  if (!canRepeat(name, lastPlayed.get(name), now) || voices >= MAX_VOICES) return
  lastPlayed.set(name, now)

  const src = ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = rate
  const g = ctx.createGain()
  g.gain.value = spec.gain * gain
  src.connect(g).connect(master)
  voices++
  src.onended = () => {
    voices--
    src.disconnect()
    g.disconnect()
  }
  src.start()
}

/** The header string, plucked at `x` (0 left to 1 right) with `strength` (0 to 1). */
export function pluck(x: number, strength: number) {
  if (!enabled) return
  const { note, gain } = pluckVoice(x, strength)
  const name = PLUCK_NOTES[Math.max(0, Math.min(PLUCK_NOTES.length - 1, Math.round(note)))]
  if (gain > 0) play(name, { gain: Math.min(1, gain) })
}

/** The About constellation's best match moved to `project` (an index into site.ts's projects). */
export function chime(project: number) {
  if (!enabled) return
  const name = chimeFor(project)
  if (name) play(name)
}

/** The Contact ink stirred at `speed` px per ms. */
export function swish(speed: number) {
  if (!enabled) return
  const v = swishFor(speed)
  if (v) play('swish', v)
}

function startBed() {
  const c = ctx
  if (!c || !master || bed) return
  void load(BED.file).then((buf) => {
    // Sound may have been switched off, or the bed started, while it loaded.
    if (!buf || !enabled || bed || !master) return
    const src = c.createBufferSource()
    src.buffer = buf
    src.loop = true
    src.loopStart = BED.loopStart
    src.loopEnd = BED.loopEnd
    const g = c.createGain()
    g.gain.setValueAtTime(0, c.currentTime)
    g.gain.linearRampToValueAtTime(BED.gain, c.currentTime + BED.fadeInS)
    src.connect(g).connect(master)
    src.start(c.currentTime, BED.loopStart)
    bed = src
    bedGain = g
  })
}

function stopBed() {
  const c = ctx
  const src = bed
  const g = bedGain
  bed = null
  bedGain = null
  if (!c || !src || !g) return
  const t = c.currentTime
  g.gain.cancelScheduledValues(t)
  g.gain.setValueAtTime(g.gain.value, t)
  g.gain.linearRampToValueAtTime(0, t + BED.fadeOutS)
  src.stop(t + BED.fadeOutS + 0.05)
  src.onended = () => {
    src.disconnect()
    g.disconnect()
  }
}

/**
 * Site-wide UI sounds, by delegation, so no link has to know about audio:
 * a quiet tick when the mouse comes onto a link or button, a click when one
 * is pressed (keyboard Enter included). An element that makes its own sound
 * opts out with `data-sfx="own"`; one whose hover is voiced elsewhere (the
 * nav links, which pluck the header string) with `data-sfx-hover="off"`.
 *
 * The audio thread is suspended while the tab is hidden and resumed on return.
 * Returns the cleanup.
 */
export function installSfx() {
  let hovered: Element | null = null

  const target = (e: Event) =>
    (e.target instanceof Element ? e.target.closest('a[href], button') : null) as HTMLElement | null

  const onOver = (e: PointerEvent) => {
    if (!enabled || e.pointerType !== 'mouse') return
    const el = target(e)
    if (!el || el === hovered) return
    hovered = el
    if (el.closest('[data-sfx="own"], [data-sfx-hover="off"]')) return
    play('tick')
  }
  const onOut = (e: PointerEvent) => {
    if (!hovered) return
    const to = e.relatedTarget
    if (!(to instanceof Node) || !hovered.contains(to)) hovered = null
  }
  const onClick = (e: MouseEvent) => {
    if (!enabled) return
    const el = target(e)
    if (!el || el.closest('[data-sfx="own"]')) return
    play('click')
  }
  const onVisibility = () => {
    if (!ctx || !enabled) return
    if (document.hidden) void ctx.suspend()
    else void ctx.resume()
  }

  document.addEventListener('pointerover', onOver, { passive: true })
  document.addEventListener('pointerout', onOut, { passive: true })
  document.addEventListener('click', onClick, { capture: true })
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    document.removeEventListener('pointerover', onOver)
    document.removeEventListener('pointerout', onOut)
    document.removeEventListener('click', onClick, { capture: true })
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
