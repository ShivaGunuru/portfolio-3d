/**
 * The site's sound, as data and pure rules. `sfx.ts` plays it; this file only
 * decides what, how loud and when, so it can be tested without an AudioContext.
 *
 * Every file in public/sfx was chosen or made with earshot and measured before
 * it was given a gain here. The gains are not taste: each brings its file's
 * measured loudness to the level its job needs (`target` below is the
 * momentary loudness the sound should peak at, in LUFS, before the listener's
 * own volume). Where those measurements came from is in public/sfx/CREDITS.md.
 */

export type SoundName =
  | 'tick'
  | 'click'
  | 'press'
  | 'drop'
  | 'on'
  | 'off'
  | 'swish'
  | 'pluck0'
  | 'pluck1'
  | 'pluck2'
  | 'pluck3'
  | 'pluck4'
  | 'chime0'
  | 'chime1'
  | 'chime2'
  | 'chime3'

interface SoundSpec {
  file: string
  /** Linear gain bringing the file to its target level. */
  gain: number
  /** Ignore a repeat of this sound sooner than this, in ms (0: never). */
  minGapMs: number
}

const f = (name: string) => `/sfx/${name}.mp3`

export const SOUNDS: Record<SoundName, SoundSpec> = {
  // Hover tick on links. File -25 LUFS momentary max, target -34: barely there.
  tick: { file: f('tick'), gain: 0.35, minGapMs: 70 },
  // Press on links and buttons. File -21.8, target -30.
  click: { file: f('click'), gain: 0.39, minGapMs: 40 },
  // "See the work" press: a recorded water drop. File RMS -26 dBFS (sparse), target about -24.
  press: { file: f('press'), gain: 0.8, minGapMs: 120 },
  // One per ink drop that falls while the CTA is hovered. A dense tone,
  // RMS -14 dBFS, and it repeats every 380ms: target -36, so far below everything else.
  drop: { file: f('drop'), gain: 0.08, minGapMs: 150 },
  // Sound toggle. on -18.3, off -21.1, both to about -27.
  on: { file: f('on'), gain: 0.39, minGapMs: 0 },
  off: { file: f('off'), gain: 0.55, minGapMs: 0 },
  // Contact ink stirred fast. File -14.7; the loudest stir reaches -30.
  swish: { file: f('swish'), gain: 0.17, minGapMs: 260 },
  // Header string, C D E G A (C5 to A5), the bed's A minor, about -8 each. A full pluck reaches -22.
  pluck0: { file: f('pluck-0'), gain: 0.2, minGapMs: 45 },
  pluck1: { file: f('pluck-1'), gain: 0.2, minGapMs: 45 },
  pluck2: { file: f('pluck-2'), gain: 0.2, minGapMs: 45 },
  pluck3: { file: f('pluck-3'), gain: 0.2, minGapMs: 45 },
  pluck4: { file: f('pluck-4'), gain: 0.2, minGapMs: 45 },
  // About constellation, the best match moving to another project: a real
  // glockenspiel (CC0), G6 A6 B6 C7, an octave above the string. File about
  // -6.8 momentary max each, target -26: just under a full pluck. The gap
  // stops a pointer sweeping across cluster borders from ringing a run.
  chime0: { file: f('chime-0'), gain: 0.11, minGapMs: 250 },
  chime1: { file: f('chime-1'), gain: 0.11, minGapMs: 250 },
  chime2: { file: f('chime-2'), gain: 0.11, minGapMs: 250 },
  chime3: { file: f('chime-3'), gain: 0.11, minGapMs: 250 },
}

/** The string's notes, low to high, left to right. */
export const PLUCK_NOTES = ['pluck0', 'pluck1', 'pluck2', 'pluck3', 'pluck4'] as const

/** The constellation's notes, one per project, in `site.ts` order. */
export const CHIME_NOTES = ['chime0', 'chime1', 'chime2', 'chime3'] as const

/**
 * The note for a project's cluster in the About constellation, or null for
 * anything that is not a project index (a fifth project would repeat the
 * scale from the bottom rather than go silent).
 */
export function chimeFor(project: number): (typeof CHIME_NOTES)[number] | null {
  if (!Number.isInteger(project) || project < 0) return null
  return CHIME_NOTES[project % CHIME_NOTES.length]
}

/**
 * The background bed, the owner's pick: "calm space music" by Clavier-Music
 * (Pixabay Content License, credited in CREDITS.md), an ambient synth-pad
 * piece in E minor. E minor holds every note the string plays (C D E G A), so
 * no pluck can clash with it. The whole song is the loop
 * (tools/make-bed-loop.py): it starts just before the first note and its own
 * fade is folded back under the opening, so the end runs into the start with
 * no gap and no click; a slow level rider halves its swings in loudness. The
 * file carries one second of the loop's own continuation either side; looping
 * between `loopStart` and `loopEnd` stays seamless whatever silence the MP3
 * decoder leaves at the head.
 */
export const BED = {
  file: f('bed'),
  loopStart: 1,
  /** 1 + the loop's exact length, 7208578 samples at 48 kHz. */
  loopEnd: 151.17871,
  /** Loop -16.9 LUFS integrated, played at about -37: under everything. */
  gain: 0.099,
  fadeInS: 2.5,
  fadeOutS: 0.6,
} as const

/** Never more than this many one-shots sounding at once. */
export const MAX_VOICES = 12

/** True when a sound last played at `last` (ms) may play again at `now`. */
export function canRepeat(name: SoundName, last: number | undefined, now: number): boolean {
  return last === undefined || now - last >= SOUNDS[name].minGapMs
}

/** Pointer speed (px per ms) below which stirring the ink makes no sound. */
export const SWISH_FROM = 1.2
/** Speed at which the swish is as loud and as high as it gets. */
export const SWISH_FULL = 4

/**
 * How a stir of the Contact ink sounds at a given pointer speed, or null when
 * it is too slow to make any. Faster is louder and a little higher, the way a
 * hand through water sounds: the sound follows the motion rather than firing
 * the same sample at every move.
 */
export function swishFor(speed: number): { gain: number; rate: number } | null {
  if (!(speed >= SWISH_FROM)) return null
  const t = Math.min(1, (speed - SWISH_FROM) / (SWISH_FULL - SWISH_FROM))
  return { gain: 0.35 + 0.65 * t, rate: 0.9 + 0.25 * t }
}

/**
 * Which note a pluck of the header string plays, and how loud.
 *
 * `x` is where along the string it was plucked, 0 at the left edge and 1 at
 * the right. `strength` is how hard, 0 to 1 (a hover tap is about 0.65, a
 * finger tap 0.75, a full pull released at the snap point 1).
 *
 * Returns `note`, an index into PLUCK_NOTES (0 to 4, low to high), and `gain`,
 * 0 to 1, which multiplies the note's own level.
 */
export function pluckVoice(x: number, strength: number): { note: number; gain: number } {
  const at = Math.min(1, Math.max(0, x || 0))
  const s = Math.min(1, Math.max(0, strength || 0))
  // Five equal zones across the width; x = 1 belongs to the last one.
  const note = Math.min(PLUCK_NOTES.length - 1, Math.floor(at * PLUCK_NOTES.length))
  // A floor keeps a gentle hover tap audible (loudness is heard roughly
  // logarithmically, so a linear gain would bury the soft plucks); no pluck
  // at all stays silent.
  return { note, gain: s === 0 ? 0 : 0.25 + 0.75 * s ** 0.8 }
}
