# CLAUDE.md

## Project

3D personal portfolio website for Shiva Gunuru, an AI engineer, built to support an active AI engineering job search. Four project case studies, an about section, and contact. Hero plays a real video of the subject on a white background that merges into the page, scroll-locked and effect-free; About runs a generative 3D spherical-harmonic point field. See "The Hero cutout" and "The About field" below.

## Stack

- Vite
- React
- TypeScript
- React Three Fiber (`@react-three/fiber`) + drei (`@react-three/drei`)
- GSAP with ScrollTrigger
- Lenis (smooth scroll)
- Tailwind CSS

## Source of truth: read before touching content or styling

- **[docs/content-inventory.md](docs/content-inventory.md)**: all site copy. Positioning, hero, four project case studies (hook/problem/approach/stack/result), about, contact links, SEO metadata. Read at the start of any task that touches content.
- **[docs/direction/](docs/direction/)**: the locked visual direction, a Claude Design handoff bundle. `docs/direction/project/Utterance - Portfolio.dc.html` is the pixel reference for the whole site (palette, type scale, spacing, section layout, copy placement). `head-stage.js` is the reference implementation of the 3D head (Three.js, parametric surface, "points" treatment, scroll-driven phase). Read at the start of any task that touches styling or layout. Treat it as locked: match it, don't reinterpret it.

### Copy precedence

The two documents overlap and **their wording differs**. The prototype's copy is the inventory's copy edited to fit the locked layout: tightened throughout, and restructured in About, where the lead line is a display pull-quote whose short length is load-bearing. So:

1. **Prototype wording wins where it exists.**
2. **Inventory is canonical for facts** (links, stack lists, claims) and for anything the prototype doesn't cover.
3. **Inventory wins on substantive conflict**, as opposed to phrasing.

**Never invent copy.** Every rendered word must trace back to one of those two documents. In practice this is enforced by `src/content/site.ts`: all copy lives there, and components read from it rather than holding string literals. Add copy to that module, not to JSX.

### No em dashes

**The site uses no em dashes (—) anywhere.** This is a hard rule and it overrides verbatim transcription.

Both source documents in `docs/` still contain em dashes, and they have deliberately not been rewritten so their provenance stays intact. **Strip them when transcribing.** Don't substitute a hyphen or an en dash; restructure the sentence instead, using a comma, colon, parenthesis, or a full stop, whichever fits the cadence. `src/content/site.ts` has worked examples of all four.

En dashes are fine in numeric ranges (`1–10 scale`). Arrows (`↳`, `→`) are part of the visual direction and stay.

Check before committing copy:

```bash
grep -n "—" src/content/site.ts index.html
```

## Design tokens

Tailwind v4 is CSS-first, so **there is no `tailwind.config.js`**. Every token is declared in a `@theme` block in **[src/index.css](src/index.css)**, which is the only file in the project where a hex value or font name may appear. Tailwind generates utilities from each token (`--color-bg` → `bg-bg`, `text-bg`) *and* emits it as a real CSS custom property, which is how the Three.js layer reads the same values via `getComputedStyle` instead of keeping a second copy of the palette.

Colors: `bg`, `bg-soft`, `fg`, `body`, `muted`, `dim`, `faint`, `accent`, `edge`, `head-fg`, `head-glow`.
Fonts: `font-display` (Syne), `font-sans` (IBM Plex Sans), `font-mono` (IBM Plex Mono).

**The palette is light: near-black ink on white, one reserved amber accent.** It was violet-on-near-black until the Nike-inspired revamp (`docs/superpowers/plans/2026-09-02-nike-design-revamp.md`). If you find `bg-glow`, a radial-gradient background layer, or a marquee chromatic-glitch class, they are stale. `bg-soft` is not used by either section any more. The Hero deliberately never carries it: its baked frames keep their own white background, so its box has to be the page's white (see "The Hero keeps its background"). The About field dropped it too: a soft-cloud rectangle puts a hard edge around a form that is meant to be points in space. The token currently has no consumer in `src/`.

**A colour that cleared AA on the old dark background will usually fail on white,** because flipping the background flips which colour of the pair has to be the darker one. The original accent `#e8a33d` measured 9.12:1 on `#0b0a14` and only ~2.15:1 on white; it is now `#8b6225`. `src/__tests__/palette.test.ts` reads `index.css` directly and enforces this, so changing a token is enough to be checked.

Read `src/index.css` for the values and what each is for. Note `edge` is the hairline/border token, not `border`, which would collide with Tailwind's own `border-*` utilities.

Fonts are **self-hosted via `@fontsource`**, never loaded from the Google Fonts CDN. A CDN request sends every visitor's IP to Google, which is live GDPR exposure for a site meant to be found by EU recruiters. Syne and IBM Plex Sans use variable builds; IBM Plex Mono has no variable build, so its 400/500 weights are imported individually.

**Never hardcode a color or font in a component.** Use the utilities, or read the custom property.

## The Hero cutout and the About field

**The two sections render fundamentally different things, not two variants of one system.** Hero plays real video of the subject, a plain 2D canvas with no shader effects. About runs a generative 3D spherical-harmonic point field in WebGL, no source footage at all. They used to share a `Stage`/`HeadStage` R3F wrapper behind a `variant` prop; Hero doesn't use R3F any more, so that prop is gone. If you find a `mode` or `variant` prop on `Stage`, or references to `data-hero-field`, `VideoField`, `videoFieldShaders.ts`, `bakeHeroVideo.ts`, `HeadPoints.tsx`, `usePortraitPoints.ts`, or `portraitSampler.ts`, they're stale: two earlier Hero designs (a static-portrait particle head, then a full video-particle field) were both replaced after user feedback, most recently "no particle animation, background removed, subject as it is, no effects." The background removal itself was then dropped too, in favour of letting the clip's own white background merge into the white page. Neither pipeline exists any more.

**Work has no 3D or canvas at all. Contact has two canvases: the WebGL ink fluid and, on top of it, the 2D ink cursor (both below), mouse and touch.**

### Pointer effects: the Hero CTA and the Contact ink

All three are absent under reduced motion (plain pill, no ink canvas). Otherwise they run for mouse and touch alike, each handler branching on the input: a hover effect needs a touch equivalent, not just being switched on, because a phone has no hover. **Only the magnet stays mouse only** (`useFinePointer`): it needs a cursor near the button without touching it, which a finger cannot be. Keyboard focus moves and drips nothing. Pure maths lives in `src/effects/` and is tested in `effects.test.ts`.

**Touch equivalents:** the CTA drips for touch as it does for a mouse (continuously), and a press sheds an extra burst of 3 drops. The Contact ink follows the finger through a scroll, from **`touchmove` on `window`, not pointer events:** pointer events stop with `pointercancel` the moment the browser takes the gesture as a scroll, and a touch's events stay with the element it began on, so a drag that started above Contact would draw nothing on the section. Those window listeners exist only while Contact is within half a screen (IntersectionObserver), because each one reads the section's rect, which during the Hero would force a layout per event. The `scroll` reset of the stroke is skipped while a finger is down, since there the scroll is the stroke. Measured on a 390x844 phone at 2x CPU with touchmove firing throughout: 9 drops in 1912 frames over 8 Hero passes, against the documented 7 in ~980.

- **Magnetic pull (`useMagnetic`, `src/effects/magnetic.ts`).** Hero CTA only: the email link sits too close (overlapping pull zones), Contact's rows would slide off their dividers, header links are packed. Up to 14px within 140px of the button's edge, fading to zero at the edge so it never snaps. **Measured from a wrapper that never moves, never from the button itself,** or each offset feeds into the next and it jitters. **It writes the individual CSS `translate` property (`.magnetic` in `index.css`), never `transform`,** so it composes with the Reveal lift and the Hero camera; for the same reason the CTA must never carry a Tailwind `translate-*` utility. The window listener exists only while the CTA is in view.
- **Ink drip (`useInkDrip`).** Drops fall continuously, hovered or not, all the time the button is in view and the tab is visible (the owner wanted it dripping by default; only the magnet waits for the cursor). Up to 5 drops gather under the pill and fall ~18px, merged with it by an SVG goo filter (blur plus alpha threshold). A finger press sheds an extra burst of 3. The pill's fill lives in an aria-hidden layer with the drops, not on the `<a>`, so the label stays crisp above the filter. **The filter is set only while a drop exists**, and off screen nothing spawns.
- **Both switch off the moment the Hero push starts (`isPushing` in `heroTimeline.ts`)**, and live drops are cleared: the button is about to be magnified ~40x.
- **Ink cursor (`InkCursor.tsx`, `src/effects/inkTrail.ts`).** Overlapping circles along the mouse path that shrink (0.93 per 60fps frame) and sink, goo-filtered into one stroke, on a canvas with `mix-blend-mode: difference`. The ink colour is the complement of `--color-fg`, computed at runtime, so on white it reads as exactly `fg` and text under it inverts to light. **Contact's `bg-bg` is load-bearing:** `difference` blends only inside the section's stacking context (its `z-10`), and without its own background there is nothing white to invert. No frame is requested and the canvas is `visibility: hidden` whenever no ink is left. Measured: Hero scroll at 2x CPU drops the same frames as before the effects (57/1-3 live vs 59/1-4 with them).

### Contact: the ink fluid

Under the 2D ink cursor, Contact runs **a real stable-fluids ink simulation** (`src/components/InkFluid.tsx`, shaders in `src/effects/inkFluidShaders.ts`, pure scheduling and stage maths in `src/effects/inkFluid.ts`, tested in `inkFluid.test.ts`). When Contact first enters, one drop falls and blooms behind the headline; scroll velocity stirs a current; the cursor or a finger stirs with its velocity (a still cursor injects nothing) and lays a thin ink thread; after 4s without new ink it starts clearing, fully by 12s, and the loop then sleeps. Leaving and re-entering re-arms the arrival drop.

- **Both ink layers are `mix-blend-mode: difference` painted over the copy, fluid first, trail last,** with ink = complement of `--color-fg` (`src/components/inkColour.ts`, shared with InkCursor), so text inverts to light over ink. Where the trail crosses fluid ink the two differences cancel and the trail carves clear water: intended. Contact's `bg-bg` stays load-bearing for both.
- **Ink never shows above Contact's top hairline.** A zero-height marker sits right before `SectionHeading`; Contact writes its `offsetTop` to `--ink-top` on the section (ResizeObserver), and both ink layers clip with `clip-path: inset(var(--ink-top) ...)`. Measured, not a constant: the column is vertically centred in a min-height, so the rule moves with the viewport. A clip only hides drawing, so pointer mapping and the fluid keep the full section (an arriving drop simply emerges from the line).
- **The fluid layer is also clipped 1px inside the section's left, right and bottom edges.** Its canvas is opaque black where there is no ink, and `difference` turns that into nothing only over the section's own white. Above 1440px the centred section starts on a fractional pixel, so its edge pixel is only partly white and a grey seam ran down the side. Snapping the layer to whole pixels does not fix it (tried: the edge pixel is still partly outside the section); keeping the layer inside does.
- No hex in the shaders: ink and wisp colours arrive as uniforms read from the tokens.
- Velocity/dye grids are halved under 768px, DPR is capped at 1.25, the loop runs only while Contact is near the viewport and the tab is visible, and it stops when the ink has cleared and no input arrives. Without WebGL or half-float targets it renders nothing and the 2D trail still works. Not mounted under reduced motion.
- Measured cost: about 0.9-1.3ms of JS per frame at 2x CPU while active.

### The header string

The header's bottom hairline is a plucked string (`HeaderString.tsx`, physics in `src/effects/hairlineString.ts`, tested in `hairlineString.test.ts`). Mouse and touch; absent under reduced motion, where the header keeps its CSS `border-edge`, which is transparent whenever the string is mounted, because the SVG draws the line instead.

- **Touch:** a tap anywhere on the header plucks the string under the finger (`TOUCH_PLUCK`) and a tapped link keeps the highlight for 1.1s; a finger dragged across the line while scrolling catches it, through `touchmove` for the reason given under the Contact ink. **A tap is an impulse, not a shape:** `tapAt` adds displacement with no matching velocity, so the string swings to about 6x the value (2.6 peaks near 16px, 3 near 19px; a test pins both). A first touch version used 6 and swung 37px, half the header's height.

- **Cross the line and it catches,** holding as straight lines from each end to the cursor; past `STRING_MAX_PULL` (22px) it slips off and rings. Hovering a nav link taps it (2.6px) and an accent highlight glides along to that link. Every letter in the header rides the line at 0.4x its displacement.
- **Tension 0.40 and damping 0.985 were picked by the owner from a slider preview.** That preview's ring-time label was wrong (it read 25 while the slider was at 15), so the owner's "25" is the value they saw, which is damping 0.985. Physics runs at a fixed 120 steps/s, so it rings the same on any refresh rate. Keep tension below 1 or the scheme diverges.
- **The loop stops when nothing moves by a tenth of a pixel** (`STRING_REST`). Waiting for true zero kept it alive ~9s per pluck while the slowest mode crept home; now ~5s. When still, a pointermove costs one comparison unless the pointer is within 40px of the line.
- **Letters are split into spans only when the string is mounted,** with the real label in an `sr-only` span and the letters `aria-hidden`, because some screen readers spell out a word made of separate elements.
- **At the page top the header has no hairline,** so the line is drawn only while it moves, fading out as it settles (`SHOW_AT_PX`).

### Sound

Site sound (`src/audio/sfx.ts` plays, `src/audio/sfxPlan.ts` decides, tested in `sfxPlan.test.ts`; files and their provenance in `public/sfx/` and `public/sfx/CREDITS.md`). The owner's reference was igloo.inc: sound that follows the motion, plus a subtle bed.

- **Off by default on every visit, and never remembered.** The privacy and cookie pages promise nothing is written to browser storage, so the choice lives in memory only. Persisting it means rewriting those pages in the same commit.
- **Nothing loads or plays before the header toggle is clicked.** The click is the user gesture that lets the AudioContext start; one-shots (about 145KB) load first, then the 1.5MB bed. Switching off fades the bed and suspends the context; a hidden tab suspends it too.
- **Every sound was chosen and checked with earshot, and every gain comes from a measurement** (the comments in `SOUNDS` give each file's level and target). Do not swap a file without re-measuring it and re-deriving its gain.
  - **The CTA press and drip are real CC0 water-drop recordings:** every water-drop sound earshot's built-in bank could make read as "a wooden block hit".
  - **The drip sounds only while the mouse is over the pill.** It drips all the time it is on screen, and an endless drip would wear on anyone. It is gated on both a mouse-entered flag and `:hover`, so a phone's sticky hover stays silent and a page scrolled under a resting cursor stops it.
- **The bed is "calm space music" by Clavier-Music, a Pixabay track the owner picked** (Pixabay Content License: no attribution needed, editing allowed, distributing it unchanged on its own is not; credited in CREDITS anyway). It replaced an original piano piece composed for the site. The owner had first asked for the Interstellar main theme itself, tweaked; it is copyrighted and a recognisable variation would be too, so that was declined. Never put the film's music here.
- **The bed is in E minor (earshot, r 0.71), which holds every note the string plays.**
- **The string plays C5 D5 E5 G5 A5, left to right (`pluckVoice`), all inside the bed's E minor,** so no pluck can clash with it. Change the bed and check its key: if the five notes fall outside it, the pluck files must be re-rendered to match.
- **The bed loops exactly** (`tools/make-bed-loop.py`, its command line in the file): the whole song is the loop, starting 4 ms before its first note (with a 2 ms ramp, or that note clicks) and ending where its last full bar ends; its 6 s fade is folded back under the opening. Starting at the file's head instead left a 0.8 s dip at every repeat (the song's 0.3 s lead-in plus a soft first bar). Measured on the decoded file: no level dip across the seam and no high-frequency burst there (0.3 dB over the median, against 13 dB for the song's own notes). A slow level rider, computed around the loop so it is periodic too, halves the song's loudness swings (LRA 10.7 to 7.5 LU), so a soft section does not vanish under the site and the -10 LUFS peak does not jump out. The file is padded with 1 s of its own continuation each side (`loopStart` 1, `loopEnd` 151.17871), so MP3 decoder delay cannot open a seam either.
- **UI sounds are delegated** (`installSfx`, mounted in `App`): a tick on mouse hover of any link or button, a click on press. An element that voices itself opts out with `data-sfx="own"` (the CTA, the toggle). One whose hover is voiced elsewhere uses `data-sfx-hover="off"` (nav links while the string is up: their hover sound is the pluck).
- **The About constellation chimes when the best match moves to another project** (`chime`, `chimeFor`): one real glockenspiel note per project, G6 A6 B6 C7 in `site.ts` order, an octave above the string and all in the bed's E minor. It fires where the label switches titles, and only while `presS > 0.4`, the same "a person is steering" threshold the focus logic uses: the ghost query drifts between clusters on its own and would ring forever. At most one every 250ms per note. Recorded, not the bank: every bank bell and ding read as a kalimba or a beep. **Do not pick these by earshot's glockenspiel-versus-kalimba forced choice:** the same note scored 80% glockenspiel with 0.13 s of room before the strike and 98% kalimba without it. They differ from the string by measurement instead (an octave higher, 1.7 kHz against 980 Hz brightness, 1.35 s against 0.93 s decay), and the owner approved them by ear.
- **The Contact swish follows stir speed** (`useInkSwish`, `swishFor`): silent below 1.2 px/ms, louder and higher up to 4 px/ms, at most one every 260ms.
- **The toggle is a switch** (`role="switch"`, `aria-checked`, named "Sound"), so a screen reader hears "Sound, switch, off", never an ambiguous "Sound off, button". The visible "Sound on" / "Sound off" (from `site.ts`, recorded in the content inventory) contain that name for speech users. Both words share one grid cell and the inactive one is `invisible`, so the width never changes; below sm only the icon shows.
- **Adding the toggle tightened the phone header:** gaps of 14px and 10px below sm (10px and 8px under 360px, where nav tracking also drops to 0.1em), and `whitespace-nowrap` on every header link, because RideText's inline-block letters wrap one letter at a time when squeezed. Measured with the string mounted, all one 73px line: 320 has 8px to spare, 360 5px, 375 21px. Re-measure all four widths after touching the header.
- **One sound per touch tap in the header:** a tap on a link or button plays its own press sound, so the string moves but stays silent; a tap on the bare header plucks.
- **Not voiced, deliberately:** the swish under reduced motion (no ink is drawn); a finger drag that begins above Contact (touch events stay with the element they started on; the swish keeps to the section's own listeners); the toggle's words do not ride the string. Browsers with only `webkitAudioContext` (before Safari 14.1) keep the toggle off, as decoding there takes callbacks and the engine would read on while silent.

### Work: the typed project hooks

Each project's hook line types itself out as it scrolls into view, led by a drawn pointer that moves in, clicks the insertion point, and hands over to a blinking caret (`src/components/TypeOnScroll.tsx`). Only the hook is typed, not the detail bodies: a hook is around 90 characters and lands in about 1.5s, where a 250-character detail body would read as waiting rather than typing.

**Two ordering rules keep it from breaking the site's content guarantees, and both are easy to undo by accident:**

- **The split happens when the ScrollTrigger fires, never at mount.** An earlier revision built the character spans in the effect body, which left every hook sitting at `color: transparent` from load until its trigger fired. A trigger that never fires (a script error, a refresh landing oddly) would then have hidden that copy permanently. Verified after the fix: before scrolling, all four hooks are plain text with zero spans.
- **Characters are hidden with `color: transparent`, not `visibility` or `display`.** Transparent text stays in the accessibility tree and keeps its layout box, so the line is readable to assistive tech while animating and nothing reflows as it fills in. The other two would drop it from the tree and, for `display`, collapse the line.

**The pointer must be anchored `left: 0; top: 0`.** It is absolutely positioned inside the paragraph, and an absolutely-positioned element with no offsets keeps its *static* position, which for one appended after the text is wherever the text flow ended. Without the anchor every transform is measured from the end of the last line: measured, the pointer settled 256px right of its target. With it, the pointer lands exactly on the first character.

**Split characters use a plain space, never `&nbsp;`.** An early revision substituted U+00A0 for every space, reasoning that spaces might collapse while their neighbours were hidden. They would not have: collapsing applies to *sequences* of whitespace, and each space here sits alone inside its own span. What it did do was make the entire line unbreakable, so the hook ran straight out of its grid column and across the detail column beside it. The regression check that catches this is comparing line count before and after the split: they must match, since the split is not supposed to change layout at all.

**The caret is re-inserted into the DOM after the last revealed character each frame**, rather than positioned by coordinate. Line breaking then carries it onto the next line for free, which a tracked coordinate would get wrong the moment the text wraps.

The drawn pointer is skipped under `(pointer: coarse)`, since imitating a mouse cursor on a touch device is a lie. Typing still runs there. Under `prefers-reduced-motion` nothing runs at all and the text is simply never touched.

### The Hero cutout

`src/components/HeroCutoutStage.tsx` (hidden on compact screens, matches `Stage.tsx`'s shape) renders `HeroCutout.tsx`, a `<canvas>` that steps through a baked sprite sheet of the subject, driven by the same `usePinnedStage` scroll progress every other stage uses. No WebGL, no shader, no glow, no hover effect: the brief was explicitly "clean... subject as it is... no effects."

**The current bake removes no background at all (`matte: 'none'`), and that is the whole point.** Read "The Hero keeps its background" below before touching any of the keying machinery, because most of that machinery is not currently in the path.

| File | Role |
|---|---|
| `src/three/chromaKey.ts` | Green-screen keyer plus despill. **Not currently in the path**; kept for footage whose backdrop is not the page colour. Pure per-pixel function: pixels in, soft alpha out |
| `src/three/backgroundSeparation.ts` | Bounded flood-fill separation, for footage with an ordinary (non-green) backdrop. Pure function of pixel data in, mask out. Not React/Three-specific despite living in `three/` |
| `src/dev/bakeHeroCutout.ts` | Dev-only, committed (not throwaway): video frames → baked cutout sprite sheet. Read it before touching the Hero visual |
| `src/dev/bake.html` | Run this in the dev server to re-bake after the source video changes; see its own instructions |
| `src/hooks/useHeroCutout.ts` | Loads and decodes `hero-cutout.webp` + `.json`, slices per-frame bitmaps, degrades to `unavailable` on any failure |
| `src/components/HeroCutout.tsx` | The canvas: crops the current frame out of the sprite sheet and draws it, `object-fit: contain` |

**Motion is scroll-scrubbed by stepping to the nearest baked frame, never crossfading two.** Crossfading two independently-masked frames overlays two full poses at partial opacity mid-transition, which reads as a double-exposure ghost wherever the pose changed between frames, exactly the "effect" this design removed. Stepping is also what real scroll-scrubbed video does: decode and show the one frame nearest the scroll position.

**Frame positions in the sprite share one fixed crop window, computed as a union across every sampled frame,** the same reasoning the deleted particle bake used: frames must line up pixel-for-pixel when stepped through, or the subject would visibly jump on every frame change instead of moving the way it does in the source clip.

**That union's bounding box is trimmed by mass, not raw min/max.** A single frame's stray misclassified pixel (a corner vignette a hair's-breadth outside the backdrop bound, in a frame the clip's own exposure had drifted for) otherwise dictates the crop for all 36 frames on its own. Walking each axis's per-column/row subject-pixel count until it passes a small fraction (0.03%) of the total mass finds the real edge and ignores that kind of speck, the way a percentile ignores a handful of outliers.

#### The poster into lens sequence

The Hero is one pinned sequence, 250% of the viewport long. Spec: `docs/superpowers/specs/2026-10-22-poster-into-lens-hero-design.md`.

| Pin progress | Phase |
|---|---|
| 0 to 0.55 | **Poster.** Frames scrub. Three layers drift at three speeds: a giant pale `site.name` behind the head (16% of width, left), the portrait (3.5%, left, kept small so the raised hand stays clear of the headline), and an ink band of `site.role` over the chest cut (22%, right) |
| 0.55 to 0.9 | **Push.** The whole Hero (text, name, portrait, band) scales into the left lens as one CSS transform |
| 0.84 to 1 | **Inside the lens.** A fixed ink card; the four project titles rise in |
| after the pin | **Bands.** As `#work` scrolls up behind the card, six strips slide off alternately |

| File | Role |
|---|---|
| `src/hero/heroTimeline.ts` | Pure: phases, cover zoom, push zoom, camera transform, title and strip offsets. Tested |
| `src/hooks/useHeroCamera.ts` | Measures the layout, then one rAF loop of direct style writes |
| `src/components/HeroLensCard.tsx` | The ink card, portalled to `body` |
| `src/assets/hero-lens-still.png` + `.json` | Last poster pose at source resolution, plus its lens centre |

**The portrait is a true cut-out, composited with ordinary blending. Never bring back `mix-blend-mode: multiply`.** The frames and the still carry a real alpha channel (made offline by `src/dev/grade-to-white.py`), so the back name shows only around the subject. Multiply was the old way of hiding the frames' white background, and it caused the "face goes dark while zooming" bug twice over: it darkened the subject wherever the pale name sat behind it (by about 10%, warm-shifted, in letter shapes the push magnified across the face, with a hard diagonal edge where a stroke crossed the forehead), and once the still swapped in over a still-visible canvas, it multiplied the image by itself, squaring every colour value (a 160 skin tone came out near 100). Both were confirmed by toggling one layer at a time on screen, and `heroCutoutAssets.test.ts` now fails if multiply or a non-alpha asset returns. Without a blend mode there is no stacking-context constraint any more: the portrait drifts with a compositor-only `transform`. **The camera layer is promoted (`will-change: transform`) only while its zoom is under `PROMOTE_MAX_ZOOM` (2.5), set per frame by `useHeroCamera`, never as a static class.** Unpromoted, the early push re-rasterises every glyph of the giant name each frame (0-4 drops per pass). But a promoted layer keeps the raster scale it was promoted at: promoted for the whole push, it came back on the way up at ~40x and kept that scale, so every pass through the Hero after scrolling back up dropped ~40 frames. Measured with promotion always on vs. never: 40 vs. 4 drops on that path. The push aims at the lens's drifted position, not the measured one, since the drift is at its full extent when the push begins.

**Smoothness, four more measured fixes (1440x900 production build):**
- **96 frames, sliced into one `ImageBitmap` each** (`useHeroCutout`). Drawing crops out of one 26MP sheet made Chrome re-upload the whole sheet as a texture whenever its GPU cache evicted it: 52 of 64 dropped frames in one pass. Per-frame bitmaps keep each draw's texture small: 0 drops in 505 frames forward. **Decode the sheet once, from the blob, and crop from the decoded bitmap (`sliceFrames`). Never pass an `<img>` plus a crop to `createImageBitmap`:** that decodes the whole image again on the main thread for every call. Shipped that way it froze the page at load for 75s on desktop and 20s on a phone-sized screen, and the preloader's 6s cap could not fire, because a blocked thread cannot run its timer. Reveal is now 2.8s with a longest task of 190ms. Watch `longtask` entries during load after touching this; a tool's "navigation timeout" was the visible symptom and was misread as a slow tool.
- **The still is `decode()`d before it can be shown** (`ensureStillDecoded` in `useHeroCamera`, plus a decode task in the preloader). Swapping in an undecoded `<img>` showed nothing for ~700ms on the first push after each reload: the "character vanishes once, then comes back" bug. Now ~13ms.
- **The lens card is hidden with `display: none`, not `visibility`**, so its layers do not stay composited while the page is in the poster.
- Repeated scrolls to the bottom and back measured 0-2 drops per pass. The very first pass after a cold reload can drop more while the rest of the page warms up.

**The push zoom is capped relative to the cover zoom, not at a fixed number.** `pushZoom` goes up to 1.15 times the zoom at which the lens covers the viewport, so the cut to ink lands at the same moment for every window size. A fixed cap was tried in the prototype: 40x never covered the lens at all, and 150x overshot and spent the end of the push on solid black.

**The bands cannot open inside the pin.** `#work` sits below the pinned Hero, so opening there reveals an empty Hero. The card is fixed and portalled to `body`, and its strips are driven by a second ScrollTrigger on `#work` (`top bottom` to `top 35%`).

**The hi-res still REPLACES the frame canvas at the start of the push, with `visibility`, never a fade, and never on top of it.** `useHeroCamera` hides the canvas whenever it shows the still; leaving both visible is what squared the colours under the old multiply blend, and would double-draw under any blend. The still is cut from the graded frame 36 at the clip's native resolution, located by template match against the sprite, and saved as WebP with alpha. **Re-extracting it means re-measuring the lens** in `hero-lens-still.json`. The lens centre is set by eye and checked with a marker, because automatic darkest-pixel detection keeps catching the black frame, the beard and the hair. **Hide the still explicitly when inside the lens.** Visibility is the one hiding property a child can override, and the still's own inline `visible` once kept the zoomed lens showing beneath the opening bands.

**The desktop headline is sized by height as well as width** (`min(4.2vw, 6.8svh)`), and the card titles by `min(3.3vw, 6.4svh)`. Syne is wide: the width-only headline wrapped to seven lines at 1366x768 and pushed the subline and CTA under the band. Measured clearance above the band after the change: 38px at 1280x720, 50 at 1366x768, 58 at 1440x900, 54 at 1024x768. At 800x600 the CTA still sits under the band, which is a known limit at that size.

**The pinned section has no margins of its own.** Its edge-to-edge negative margins live on a wrapper div, because GSAP moves a pinned element's margins onto its pin spacer and fixes its width at the content width, which cut the band and the name a gutter short of the right edge.

#### The Hero keeps its background

**`matte: 'none'` is the default, and it is why this Hero finally stopped flickering.** Every matte in this module is an estimate recomputed per frame, so wherever the estimate is marginal it wobbles frame to frame, and that wobble *is* the flicker. Three separate attempts fought it with better estimates (flood fill with a shared reference, then a green screen, then tuning both). The fix was to stop estimating. The source clip `no bg 1.mp4` arrives already matted onto pure white, and the Hero now sits on a pure white page, so the background can simply be **kept**: the frame's white and the page's white are the same colour, so the rectangle has no visible edge, and the silhouette that used to shimmer is no longer a boundary between two different things. **A matte that is never computed cannot drift.**

**The current clip is `new(argon).mp4`** (Gemini/Veo, 1280x720, 10s), which replaced `no bg 1.mp4`. Unlike that one it did not arrive on pure white: the background was light grey with a vignette (223 in the top corners, 244 at mid-edges, no pixel at 255), which on the page would have shown as a grey box with dark corners. **It is graded to white before baking by `src/dev/grade-to-white.py`**, one fixed curve that lifts bright *neutral* pixels to 255 and leaves coloured ones alone. That still honours the rule above: it is a constant function of each pixel, not an estimate fitted per frame, so it cannot drift or flicker (the background varied by under 1 level across frames to begin with). The chroma gate is what keeps skin untouched: the wall measured 0-2 in chroma and bright skin 30+, so skin changed by exactly 0.00 on average, where a brightness-only curve had flattened the forehead and hand. After grading, 99.8% of the background is 255 on every sampled frame, with zero non-white pixels on the top, left and right frame borders. The bake for it used `sampleWidth: 800` (not the default 560), because this clip frames the subject smaller; that gives 593x444 frames against the old 517x353. Its `bottomCutFraction` is 1: the shoulders run to the bottom edge, which the role band covers. The lens still was re-cut from the graded frame 36 at native resolution (949x710, located by template match, error 1.29) and its lens re-measured by eye: `x 0.5975, y 0.3681, r 0.0423` (949x709 after the cut-out re-bake).

The measurements below are for the previous clip and are kept for the reasoning. Measured on that clip before committing to it: background exactly `255,255,255` at every sampled point in all 36 sampled frames, 86.4% of pixels pure white, **zero** non-white pixels touching the frame border, and the antialiased edge only 0.41% of pixels, concentrated at 252-254. Left/right/top edges of the union crop are 0-0.15% subject, i.e. real white margin. The browser decodes those frames to exactly 255 and canvas-downscales them to exactly 255, so the merge is pixel-exact rather than merely close.

**This works only while three things stay true, and all three are easy to break:**

1. **The Hero stage box must have no background of its own.** It deliberately does *not* carry `bg-bg-soft`, and the About field's box no longer does either. Staging it on soft-cloud would put a `#f5f5f5` frame around a `#ffffff` rectangle, drawing a box around the very thing that is supposed to have no edges.
2. **`--color-bg` must stay pure white.** Change the page background and the Hero rectangle becomes visible immediately.
3. **(Superseded by the cut-out.)** While the frames were opaque, the sprite had to be lossless: WebP q92 pushed background pixels up to 30 levels off white, a visible speckled box. Now the background is transparent, so there is no white left for compression to nudge, and the sprite and still ship as **WebP q92 with lossless alpha**: 788 KB + 50 KB, against 5.1 MB + 0.3 MB as PNG, with alpha bit-identical and a mean colour error of 1.2/255 on the subject. Encode with Pillow (`quality=92, method=6, exact=True`); this ffmpeg build's libwebp has no alpha-quality option. The preloader waits on the sprite, so its size is reveal time.

**Everything from here down describes the two matte paths, which are not currently used.** They are kept because footage will not always arrive pre-matted onto the page colour, and because their failure modes are expensive to rediscover.

**`matte: 'chroma'` is what to reach for if the page ever stops being the backdrop colour, and shoot green if there is a choice.** Shoot green whenever there is a choice. A key green backdrop is a colour nothing on a person is, so the matte becomes a per-pixel function with no reference sampled from the footage at all, which means there is no mechanism by which it can drift or flicker between frames, and alpha comes out genuinely soft (from the greenness falloff across an antialiased edge) rather than being a hard mask that has to be eroded and blurred back into softness. Measured on this clip: backdrop greenness 0.992 against every sampled subject region at 0.04 or below (white shirt -0.02, jacket -0.016, hair -0.075, skin -0.141, beard -0.192), with almost no pixel mass in between, so `keyLow`/`keyHigh` of 0.08/0.32 sit inside a very wide gap. Stability against the flood-fill path on comparable footage: **max frame-to-frame jump 0.351% versus 0.979%, mean pair difference 0.423% versus 1.153%.** Green spill is neutralised by clamping green to the next-highest channel (`despill`), without which the backdrop leaves a green rim on hair and shoulders once it is gone.

**Everything below this point describes the `floodfill` path**, kept because it is what handles footage that does *not* have a green backdrop, and because its failure modes are expensive to rediscover.

**Every frame is separated against one shared backdrop reference, averaged across the whole clip, never a per-frame one.** This is the main defence against flicker, and it is worth understanding why: with a per-frame reference, an exposure or white-balance drift between frames moves the classification threshold itself, so the silhouette breathes frame to frame even where the subject is perfectly still. The thing being measured did not change, the ruler did. Measured on this clip, frame-to-frame standard deviation of subject area: **3.443% with per-frame references, 0.869% with one shared reference**, a 4x improvement from this change alone. Residual frame-to-frame pixel churn of roughly 1.2% is genuine subject motion (sampled frames are 0.28s apart), not flicker.

**Enclosed backdrop pockets are recovered by hue, not by distance, and that distinction is load-bearing.** A patch of backdrop that the subject's own silhouette walls off from every seeded border (hair plus a raised hand can enclose one completely) is unreachable by a border-seeded flood fill at *any* tolerance, because the barrier is topological, not chromatic. The obvious fix, widening `backdropBound` until the fill reaches it, is a trap, and the measurement that proves it is worth not repeating: on this clip every connected region larger than 300px sitting within Euclidean distance 0.32 of the backdrop reference was **skin** (RGB around 149, 112, 86), so widening far enough to reach the real pocket would have dissolved the face and hand. Plain RGB distance cannot tell lit backdrop from skin. Hue can: the backdrop is neutral (R-B of 14 against a reference of 117, 115, 103) while skin is strongly warm (R-B of 63). `pocketChromaTolerance` gates on that spread and leaves brightness slack, which matches how a real backdrop actually varies, since uneven lighting moves brightness and leaves hue alone. With the gate in place every recovered region came back neutral (167, 164, 151 and similar) and no skin region qualified at any tolerance tried (14, 18, 24 all behaved identically, so this is not a knife-edge setting).

**The pocket area floor protects hair, and must not be lowered to chase specks.** Hair *highlights* are neutral grey, the same signature the backdrop has, so the hue gate cannot hold them out; only the area floor can. Lowering `pocketMinAreaFraction` from 0.001 to 0.0005 was tried to clear the last 149-160px specks, and it bit visible chunks out of the hairline, because lit hair forms neutral regions in exactly that size range. A few small specks are a far smaller problem than holes in the hair. **Known remaining limitation:** a handful of ~150px backdrop specks survive per frame, bridged to the main subject blob through thin connections so `keepLargestComponent` cannot see them either. Removing them needs something that can distinguish a highlight from a gap, not a looser threshold.

**`backdropBound` is 0.32, and an earlier revision's 0.4 was a workaround, not a tuning.** That value existed only to muscle the fill into enclosed pockets; `pocketBound` handles those directly now, so this is back to governing what it actually should: how far a pixel may sit from the reference before it stops being credible as backdrop at all. Keeping it tight is what protects hair and beard edges.

**Historical note, previous source video:** the paragraph below documents a since-superseded tuning from the AI-matted clip that briefly replaced this one. Kept because the reasoning about per-pixel filters still applies.

**`backdropBound` was raised to 0.4 for one revision, not the portrait-era 0.3.** This clip's backdrop isn't evenly lit: a patch of it can sit far enough from the single top-strip reference colour to fail a tighter bound while still plainly being backdrop, and because it's real fabric texture (not a flat colour) that patch can be large enough to fully wall itself off from every seeded border, which local-continuity flood fill can't cross no matter how patient it is. Measured on the clip's darkest stretch: subject-classified area drops from 54.5% at bound 0.3 to 46.5% at 0.4, then flattens, so 0.4 is the point past which more tolerance stops buying anything. **A per-pixel colour-distance cleanup pass was tried first instead of raising this bound, and rejected**: being neighbour-blind, it also ate into beard and hair detail wherever a stray pixel's colour happened to fall inside the bound by chance. Raising the bound instead keeps the fix inside the flood fill, which only ever admits a pixel that is both colour-plausible *and* continuous with an already-admitted neighbour, so it can't do that. **If a future source video leaks background in an isolated patch, reach for this bound (and `keepLargestComponent` in `bakeHeroCutout.ts`, which discards every subject-classified island except the largest) before reaching for a blanket colour filter.**

**On the matte paths, alpha is feathered, not a hard cutout** (the `none` path writes every pixel opaque and skips all of this), via an erosion (`erodePx`, strips the ring of mixed subject/backdrop colour the source video's own encoding leaves right at the silhouette edge) followed by a 2-pixel box blur. Erosion first matters: blurring the raw mask straight from `separateBackground` would smear that mixed-colour ring into a visible fringe instead of removing it. **How deep the erosion needs to be depends on the backdrop, not just the subject.** 1px was enough against this clip's muted grey/beige backdrop, where the leftover ring reads as a faint colour fringe easy to miss. Against the white backdrop of an AI-matted clip that briefly replaced it, the exact same leftover ring read as a stark, obviously-wrong white outline around the whole silhouette, since white is about as far from this subject's actual colours (skin, dark hair, black jacket) as a colour gets. `erodePx` is 3, which covers both. If a future video reintroduces edge fringing, this is the first knob to reach for, and re-check it visually against the site's actual dark background, not a white preview background, which hides a white fringe by definition.

**If you are going to pull a matte, prefer a raw clip with its real backdrop over a pre-matted one.** A clip run through an AI background remover arrives with per-frame independent mattes and no temporal coherence, so its edges wobble frame to frame and no amount of work in this pipeline can undo that: the information is already gone. One such clip was tried and reverted for exactly this reason. The matte paths here apply one shared, deterministic rule to every frame, which is what makes their output temporally stable. **Note the twist:** the clip once rejected for having a baked-in wobbly matte is the one now in use, because on the `none` path its matte is never re-derived and its wobble is between white and white.

**The reserved box's aspect ratio comes from the baked manifest, not a fixed Tailwind class.** `HeroCutoutStage.tsx` imports `hero-cutout.json` directly (a small bundled JSON import, not a fetch, so this is known synchronously at first render) and sets `style={{ aspectRatio: frameWidth / frameHeight }}` on the wrapper. A mismatched box (the original shipped with a forced `aspect-square`, while the baked crop is never square) letterboxes under `object-fit: contain`, which is what read as the cutout "floating" with dead space above and below instead of filling its column. Matching the box to the content's real proportions removes that gap without needing to fake it any other way. **If the box ever looks like it has dead margin again, check whether its aspect ratio still matches the current manifest before touching sizing or positioning.**

**There is no bottom fade any more: the chest cut is covered by the role band.** The source clip cuts the subject off mid-chest, and the bake reports where as `bottomCutFraction`. It used to be hidden with a CSS mask that dissolved the bottom of the frame; the poster sequence below replaced that with an ink band, and `useHeroCamera` positions the portrait box so the cut sits 30% of the way down into the band. If you ever bring a fade back, the lesson from the old one still holds: it had to reach full transparency *above* the cut, because a straight line at even 7% opacity rendered as a visible 450px rule.

Same lesson as the aspect ratio above: **anything that depends on the crop must be read from the manifest, because the crop is recomputed on every bake.**

**The first paint does not wait on `requestAnimationFrame`.** `HeroCutout.tsx` calls its draw function directly on mount, then lets it reschedule itself via rAF for every update after that. rAF never fires for a tab that mounts this while backgrounded (there's nothing to sync to until the tab is foregrounded), so gating the *first* draw behind it left the canvas blank until the user switched to the tab. Scroll-driven updates still run through rAF, which is fine: a user can't scroll a tab they can't see.

**`reducedMotion` holds one representative frame** (`still` prop, frame index `round(0.5 * (frameCount - 1))`, not the near-empty first or last frame of the clip) instead of stepping.

**Hero's grid column split favours the visual side** (`md:grid-cols-[1fr_1.2fr]` in `Hero.tsx`, not an even `grid-cols-2`), a direct response to "keep it a bit bigger... rather than floating." The text column doesn't need the space it gave up: its content already sits well under its own `max-w-160`, so narrowing the column slightly doesn't change how the copy wraps.

### The About figure: the embedding constellation

About shows **an embedding constellation** (`src/components/EmbeddingField.tsx`, pure logic in `src/effects/embedding.ts`, tested in `embedding.test.ts`): a 3D cloud of points in four clusters, one per project in `site.ts`. The cursor (or a dragged finger) is a retrieval query: its five nearest points light up, threads draw to them, and the best match takes the accent and shows its project's title. Scroll moves it through three stages: noise, then the points flow into clusters, then the camera dollies into the cluster nearest the query. It replaced Hairline's `exploded` figure at the owner's request, which also removed `@lucasmarkes/hairline`. If you find `ExplodedFigure`, `.hairline-figure` or `--hairline-*`, they are stale (the header string's `hairlineString` files are unrelated and live).

- **Points are WebGL (`gl.POINTS`); query, threads and label are a 2D overlay canvas.** WebGL loss falls back to 2D points on the light cloud, and the GL canvas is hidden so its opaque clear never shows as a black box.
- **The label is a project title and nothing else.** The approved demo printed a similarity score ("0.71") and "k = 5"; both were invented numbers and are gone. Never add them back without a real computation behind them.
- **2000 points on desktop, 1200 under 768px.** The demo's 3000 cost 6.5ms of JS per frame at 2x CPU and dropped ~40% more frames than the live site through About and Contact (warm passes ~10.6 vs 7.2). The per-point loop is CPU-side (projection, shading, lens, nearest-k): its drift uses sin/cos of each point's phases precomputed once per cloud (angle addition), so the frame does 3 trig calls instead of 9000. After both changes, warm passes measured 0-4 drops against the live site's 6-10, and the phone matched the live site (40 cold, then 0-3).
- The loop runs only while the box is within 160px of the viewport and the tab is visible; it never sleeps in view, because the ghost query and slow yaw always move. Under reduced motion it draws one still frame (clusters formed) and attaches no input.
- The box keeps `aspect-[5/4]` with `bg-bg`, so nothing shifts when it draws. About is not pinned; progress comes from one rect read per frame inside rAF.

The `head-fg` and `head-glow` tokens are left over from the point field and currently unused (palette.test.ts still checks they exist).

### The preloader

Six ink bands drift the role, the name and the four project titles (all from `site.ts`) until the page is ready, then slide off alternately and the whole site is revealed at once. It plays on every load, including cached reloads. Spec: `docs/superpowers/specs/2026-10-20-marquee-shutters-preloader-design.md`.

| File | Role |
|---|---|
| `src/preloader/bands.ts`, `markup.ts` | Pure: content → static HTML. Run in Node at build time |
| `vite.config.ts` `preloaderHtml()` | Replaces `<!-- preloader -->` in `index.html` with that HTML |
| `src/preloader/gate.ts` | Pure: when to lift. Opens once every task has settled **and** 1200ms has passed, or at 6000ms regardless |
| `src/preloader/run.ts` | DOM wiring, called from `main.tsx` before React renders. Exposes `whenRevealed()` / `isPreloading()` |

**The overlay is static HTML on purpose.** A React loader cannot paint until the bundle has downloaded and run, which shows a blank page first, the exact thing being prevented. In production `index.css` is a render-blocking `<link>`, so the overlay paints styled on frame one. In dev, CSS is injected by JS, so the unstyled markup flashes briefly. That is expected, and not a bug to chase.

**The gate waits for fonts, `window` `load`, and the Hero sprite (non-compact screens only), never the About field**, which is far below the fold and lazy by design. A rejected task counts as settled: the overlay gates the reveal, it does not validate assets. **`HeroCutoutStage` no longer defers to `requestIdleCallback`** for the same reason. The idle wait would let the Hero pop in after the reveal.

**The scroll lock is `html:has(#preloader) { overflow: hidden }`, so it releases itself when the node is removed.** That only works without a layout jump because `scrollbar-gutter: stable` sits on `html`; it used to be on `body`, where it did nothing. Lenis scrolls programmatically, which `overflow: hidden` does not stop, so `useSmoothScroll` also calls `lenis.stop()` until `whenRevealed()`.

**The reveal removes the node on the last band's `transitionend`, with a 1600ms fallback timer.** The fallback is not optional: transitionend never fires in a page that is not compositing (verified in the Claude browser pane, where even a bare 300ms test transition never ends). Without the fallback, the page would stay locked forever.

Fonts: the band text is `opacity: 0` until `document.fonts.ready` adds `has-fonts`, so the bands never visibly swap from a fallback face.

### Shared by both

**Pinning is compatible with Lenis's default configuration** (`wrapper: window`, native scrollTop, no transformed wrapper div), so ScrollTrigger's `pin: true` works with GSAP's default `pinType: 'fixed'` and needs no extra config. Confirmed by reading Lenis's source, not just its docs. `scrub: true` (not a numeric lerp) is deliberate: Lenis already smooths scroll, so a second lerp on top would compound lag.

**Both sections are hidden entirely on compact screens**, not shrunk.

**"Compact" means short, or narrow and held sideways, and it is defined exactly once.** `COMPACT_QUERY` in `src/hooks/useIsCompact.ts` is `(max-height: 540px), (max-width: 767.98px) and (orientation: landscape)`; every JS check goes through `useIsCompact` or that constant, and the CSS side is the `poster:` custom variant in `index.css`, its exact complement. `breakpoints.test.ts` fails if the two drift. Use `poster:`, never `md:`, for anything belonging to the poster Hero. Landscape phones (844x390) stay compact because the poster cannot fit: the copy once sat 266px under the band. And `max-width: 768px` in JS against `min-width: 768px` in CSS are both true at exactly 768, which gave the iPad mini the band but no portrait and no pin. **The variant must stay in block form (`@custom-variant poster { @media a, b { @slot; } }`):** the one-line form splits on the comma and silently drops everything after it.

**Upright phones get the whole sequence, on a lighter path.** `PHONE_QUERY` in JS, `poster:max-md:` in CSS. It was once a rule that phones got no animation at all; the owner asked for it, so the rule became these four differences, each with a reason:

- **`position: sticky`, never a GSAP pin** (`usePinnedStage`'s `phone: 'sticky'`). Touch scrolling runs on the compositor thread and a JS pin corrects the position afterwards, so it lags the finger and jumps with the address bar. The parent is the tall track. The section is `100lvh`, so nothing resizes as the bar moves, and the band grows by `--bar` (`100lvh - 100svh`) so its ink runs on under the bar with the text above it. Emulation has no moving address bar, so **this one part is only verified on a real phone.**
- **A 48-frame sprite** (`hero-cutout-phone.webp`, made by `src/dev/make-phone-sprite.py`; **re-run it after every re-bake**). The reason is memory, not bytes: 96 decoded frames are ~100 MB, and the desktop sheet is 26 MP against the 16.7 MP iOS decodes at full size.
- **About is not held at all** (`phone: 'track'`). The stacked section is ~1580px tall, too tall to hold, so its progress runs while the field passes by. It runs the light 1200-point cloud.
- **The headline, band, CTA and portrait are sized for the room left.** The email is hidden below 600px of height, since Contact has it. Measured clear of the copy at 320x568, 360x640, 390x844 and 430x932.

**Keep the moving layers demoted on phones too.** Promoting the camera, the box, the name and the band for the whole sequence, and resetting the camera's transform while hidden, looked right on paper (a 1x texture holds nearly all the still's detail at phone width) and measured far worse: 4 drops going down, 231 coming back up. It is the stuck raster scale from `PROMOTE_MAX_ZOOM` again, and resetting while hidden does not prevent it. Without it, at 2x CPU: 7 drops in about 980 frames across four passes.

**Do not rank changes with 4x CPU throttling through the DevTools connection.** About 60% of the main thread in that trace was `v8::Debugger::AsyncTaskRun`, the instrumentation itself, multiplied by the throttle: the page dropped frames sitting idle, while a blank page dropped none. 2x tells the changes apart honestly.

**On portrait screens the poster stacks:** copy on top, portrait beneath it (`poster:portrait:grid-cols-1`). `useHeroCamera`'s `measure()` sizes the portrait to the room left between the copy and the band, because how much room there is depends on how the headline wraps. Measured: 612px wide with 23px clear of the copy at 768x1024, 725px at 820x1180, 736px (capped) at 1024x1366, against 361px in the old two-column layout.

**Background separation is a bounded flood fill inward from the border**, in `backgroundSeparation.ts`, used by the Hero bake tool. Two failed approaches are worth not repeating: comparing each pixel to a reference colour (however carefully modelled, per-row included) keeps misreading the dark end of a vignette as subject, and an unbounded flood fill leaks through soft edges and hollows the subject into an outline. The fill needs *both* local step continuity and a global bound on how far a filled pixel may sit from the backdrop reference. `seedEdges` is configurable per side; the hero video seeds top/left/right only, since the subject's shoulders run off the bottom edge in every frame.

## Non-negotiables

- **Real DOM content.** Every section must have real, semantic HTML in the DOM independent of the canvas. Headings, paragraphs and links must exist and be readable/crawlable/accessible whether or not WebGL runs. The 3D canvas is a decorative/enhancement layer, never the only place content lives.
- **Respect `prefers-reduced-motion` everywhere.** GSAP/ScrollTrigger animations, Lenis smooth scroll, and any R3F/Three.js motion must check for and honor this media query, not just the CSS `scroll-behavior` fallback.
- **Mobile is a deliberate lighter experience**, not a shrunken desktop scene. Same sequence, a cheaper way of running it: see "Upright phones" above. Measure on a phone before adding anything expensive.
- **No layout shift on load.** Fonts, canvas mounting, and async-loaded 3D assets must not cause CLS. Reserve space, use font-display strategies, etc.

## Working rules

- **Plan before executing** for any task touching more than 3 files. Produce a plan and wait for approval before making changes.
- **Ask before adding any new dependency.** Don't `npm install` anything not already in the stack list above without checking first.
