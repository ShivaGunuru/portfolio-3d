/**
 * The complement of a token colour, so that under `mix-blend-mode: difference`
 * on the white page the ink comes out as exactly that token. Read through a
 * canvas, which normalises any CSS colour string to `#rrggbb`.
 *
 * Shared by the Contact ink layers (`InkCursor`, `InkFluid`).
 */
export function complementOf(token: string): string | null {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx || !raw) return null
  ctx.fillStyle = raw
  const hex = ctx.fillStyle
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null
  const n = parseInt(hex.slice(1), 16)
  const c = (shift: number) => (255 - ((n >> shift) & 255)).toString(16).padStart(2, '0')
  return `#${c(16)}${c(8)}${c(0)}`
}
