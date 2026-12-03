import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  BED,
  CHIME_NOTES,
  PLUCK_NOTES,
  SOUNDS,
  SWISH_FROM,
  SWISH_FULL,
  canRepeat,
  chimeFor,
  pluckVoice,
  swishFor,
} from '../audio/sfxPlan'

const publicFile = (url: string) => join(process.cwd(), 'public', url)

describe('sound files', () => {
  it('has a file in public/ for every sound and the bed', () => {
    for (const { file } of [...Object.values(SOUNDS), BED]) {
      expect(existsSync(publicFile(file)), file).toBe(true)
    }
  })

  it('keeps the one-shots light: under 150KB together', () => {
    const files = new Set(Object.values(SOUNDS).map((s) => s.file))
    const total = [...files].reduce((n, f) => n + statSync(publicFile(f)).size, 0)
    expect(total).toBeLessThan(150 * 1024)
  })

  it('never plays a sound louder than its file', () => {
    for (const [name, s] of Object.entries(SOUNDS)) {
      expect(s.gain, name).toBeGreaterThan(0)
      expect(s.gain, name).toBeLessThanOrEqual(1)
    }
    expect(BED.gain).toBeLessThan(0.1)
  })
})

describe('bed loop', () => {
  it('loops a long stretch, so the repeat is not heard as one', () => {
    expect(BED.loopEnd - BED.loopStart).toBeGreaterThanOrEqual(60)
  })

  it('keeps padding before the loop for MP3 decoder delay', () => {
    expect(BED.loopStart).toBeGreaterThanOrEqual(0.5)
  })
})

describe('canRepeat', () => {
  it('lets a sound play the first time and after its gap, not before', () => {
    expect(canRepeat('tick', undefined, 0)).toBe(true)
    expect(canRepeat('tick', 1000, 1000 + SOUNDS.tick.minGapMs - 1)).toBe(false)
    expect(canRepeat('tick', 1000, 1000 + SOUNDS.tick.minGapMs)).toBe(true)
  })
})

describe('swishFor', () => {
  it('is silent below the threshold and for nonsense input', () => {
    expect(swishFor(0)).toBeNull()
    expect(swishFor(SWISH_FROM - 0.01)).toBeNull()
    expect(swishFor(Number.NaN)).toBeNull()
  })

  it('gets louder and higher with speed, then holds', () => {
    const slow = swishFor(SWISH_FROM)!
    const fast = swishFor(SWISH_FULL)!
    expect(fast.gain).toBeGreaterThan(slow.gain)
    expect(fast.rate).toBeGreaterThan(slow.rate)
    expect(swishFor(SWISH_FULL * 10)).toEqual(fast)
    expect(fast.gain).toBeLessThanOrEqual(1)
  })
})

describe('chimeFor', () => {
  it('gives each project its own note, in order', () => {
    const notes = [0, 1, 2, 3].map(chimeFor)
    expect(notes).toEqual([...CHIME_NOTES])
    expect(new Set(notes).size).toBe(CHIME_NOTES.length)
  })

  it('is silent for anything that is not a project index', () => {
    for (const p of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(chimeFor(p), String(p)).toBeNull()
  })

  it('repeats the scale for a fifth project rather than going silent', () => {
    expect(chimeFor(CHIME_NOTES.length)).toBe(CHIME_NOTES[0])
  })
})

describe('pluckVoice', () => {
  it('always names one of the five notes and a gain from 0 to 1', () => {
    for (const x of [-0.5, 0, 0.13, 0.5, 0.99, 1, 1.5]) {
      for (const strength of [0, 0.3, 0.65, 1, 2]) {
        const { note, gain } = pluckVoice(x, strength)
        expect(Number.isInteger(note), `${x}/${strength}`).toBe(true)
        expect(note).toBeGreaterThanOrEqual(0)
        expect(note).toBeLessThan(PLUCK_NOTES.length)
        expect(gain).toBeGreaterThanOrEqual(0)
        expect(gain).toBeLessThanOrEqual(1)
      }
    }
  })

  it('runs low to high, left to right, and uses every note across the width', () => {
    const notes = Array.from({ length: 101 }, (_, i) => pluckVoice(i / 100, 0.7).note)
    for (let i = 1; i < notes.length; i++) expect(notes[i]).toBeGreaterThanOrEqual(notes[i - 1])
    expect(new Set(notes).size).toBe(PLUCK_NOTES.length)
  })

  it('is louder plucked harder', () => {
    expect(pluckVoice(0.5, 1).gain).toBeGreaterThan(pluckVoice(0.5, 0.3).gain)
  })
})
