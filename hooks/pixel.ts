// Pure: the pixel-sponge look. Neighbouring pixels are merged into one path per color,
// because a pane drawing may hold at most 131072 characters.

export const CORAL = '#d97757'
export const LIGHT = '#eda788'
export const CREAM = '#f4e3cf'
export const DEEP = '#a9533a'
export const PORE = '#7d3a28'
const LIP = '#f6c3a6'
const GROUND = '#141722'
/** One pixel, in drawing units: two pane pixels at the map's zoom. */
export const PX = 1.82

const r1 = (value: number): string => (Math.round(value * 10) / 10).toString()

/** A fixed value in 0..1 for a number, so nothing wanders between two drawings. */
export const noise = (k: number): number => {
  const s = Math.sin(k * 127.1) * 43758.5453
  return s - Math.floor(s)
}

/** A color moved toward white (`by` above 0) or toward black. */
export function shade(color: string, by: number): string {
  const to = by > 0 ? 255 : 0
  const part = (at: number) => {
    const v = parseInt(color.slice(at, at + 2), 16)
    return Math.round(v + (to - v) * Math.abs(by))
      .toString(16)
      .padStart(2, '0')
  }
  return `#${part(1)}${part(3)}${part(5)}`
}

/** Pixels on a grid, kept sparse; a later one covers an earlier one. */
export type Bits = Map<number, number>
const WIDE = 4096
export const set = (bits: Bits, i: number, j: number, code: number): void => {
  if (i >= 0 && j >= 0 && i < WIDE) bits.set(j * WIDE + i, code)
}

/** One path per color: each run of pixels in a row is one short stroke. */
export function paint(bits: Bits, colors: readonly string[], x = 0, y = 0, u = PX, opacity: readonly number[] = []): string {
  const paths: { d: string; i: number; j: number }[] = colors.map(() => ({ d: '', i: 0, j: 0 }))
  const keys = [...bits.keys()].sort((a, b) => a - b)
  for (let k = 0; k < keys.length; ) {
    const key = keys[k]!
    const code = bits.get(key)!
    const i = key % WIDE
    const j = (key - i) / WIDE
    let len = 1
    while (i + len < WIDE && keys[k + len] === key + len && bits.get(key + len) === code) len++
    const path = paths[code]!
    path.d += path.d ? `m${i - path.i} ${j - path.j}h${len}` : `M${i} ${j}.5h${len}`
    path.i = i + len
    path.j = j
    k += len
  }
  const body = paths
    .map((path, code) =>
      path.d ? `<path d="${path.d}" stroke="${colors[code]}"${opacity[code] === undefined ? '' : ` opacity="${opacity[code]}"`}/>` : '',
    )
    .join('')
  return body ? `<g transform="translate(${r1(x)} ${r1(y)}) scale(${u})" fill="none" stroke-width="1.08">${body}</g>` : ''
}

/** Pixels of a disc around `cx, cy` (in pixels). */
function disc(cx: number, cy: number, r: number, each: (i: number, j: number, d: number) => void): void {
  for (let j = Math.floor(cy - r); j <= Math.ceil(cy + r); j++) {
    for (let i = Math.floor(cx - r); i <= Math.ceil(cx + r); i++) {
      const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy)
      if (d <= r) each(i, j, d)
    }
  }
}

const TONES = [CORAL, CORAL, LIGHT, DEEP, PORE, LIP] as const
const HALO = 0
const BODY = 1
const LIT = 2
const SHADE = 3
const HOLE = 4
const UNDER = 5

export type Spot = { x: number; y: number }
export type Frame = { body: string; pores: Spot[]; line: number }

type Grain = { line: number; step: number; base: number; vary: number; pore: number }
const THICK: Grain = { line: 12, step: 9, base: 7.2, vary: 3.4, pore: 2.8 }
const THIN: Grain = { line: 7, step: 6, base: 4, vary: 2.2, pore: 1.7 }
const kept = new Map<string, Frame>()

/** Points along the edge of a rectangle. */
export function ring(x: number, y: number, w: number, h: number, step: number): Spot[] {
  const out: Spot[] = []
  const side = (x1: number, y1: number, x2: number, y2: number) => {
    const count = Math.round(Math.hypot(x2 - x1, y2 - y1) / step)
    for (let i = 0; i < count; i++) out.push({ x: x1 + ((x2 - x1) * i) / count, y: y1 + ((y2 - y1) * i) / count })
  }
  side(x, y, x + w, y)
  side(x + w, y, x + w, y + h)
  side(x + w, y + h, x, y + h)
  side(x, y + h, x, y)
  return out
}

/** The sponge around a `w` by `h` area whose corner is at 0, 0. */
export function sponge(w: number, h: number, isThin = false, coarse = 1): Frame {
  const name = `${Math.round(w)}x${Math.round(h)}${isThin ? 't' : ''}${coarse}`
  const known = kept.get(name)
  if (known) return known
  const grain = isThin ? THIN : THICK
  const u = PX * coarse
  const lumps = ring(grain.line, grain.line, w - 2 * grain.line, h - 2 * grain.line, grain.step).map((p, i) => ({
    x: p.x / u,
    y: p.y / u,
    r: (grain.base + grain.vary * noise(i)) / u,
  }))
  const cols = Math.floor(w / u)
  const rows = Math.floor(h / u)
  const halo = 2.2 / u
  const depth = new Map<number, number>()
  for (const lump of lumps) {
    disc(lump.x, lump.y, lump.r + halo, (i, j, d) => {
      if (i < 0 || j < 0 || i >= cols || j >= rows) return
      const key = j * WIDE + i
      depth.set(key, Math.max(depth.get(key) ?? -99, lump.r - d))
    })
  }
  const deep = (i: number, j: number) => depth.get(j * WIDE + i) ?? -99
  const solid = (i: number, j: number) => i >= 0 && deep(i, j) > 0
  const bits: Bits = new Map()
  const edge = grain.line / u
  const off = (i: number, j: number) =>
    Math.min(Math.abs(i + 0.5 - edge), Math.abs(i + 0.5 - (w / u - edge)), Math.abs(j + 0.5 - edge), Math.abs(j + 0.5 - (h / u - edge)))
  for (const key of depth.keys()) {
    const i = key % WIDE
    const j = (key - i) / WIDE
    let code = HALO
    if (solid(i, j)) {
      if (!solid(i, j - 1) || !solid(i - 1, j)) code = LIT
      else if (!solid(i, j + 1) || !solid(i + 1, j)) code = SHADE
      else code = off(i, j) < 0.7 || noise(i * 131 + j) > 0.9 ? LIT : BODY
    }
    bits.set(key, code)
  }
  const holes: { x: number; y: number; r: number }[] = []
  const tries = Math.min(4000, lumps.length * 12)
  for (let k = 0; k < tries; k++) {
    const lump = lumps[Math.floor(noise(k) * lumps.length)]!
    const x = lump.x + (noise(k + 0.3) - 0.5) * lump.r * 1.5
    const y = lump.y + (noise(k + 0.7) - 0.5) * lump.r * 1.5
    const r = 1.15 + (grain.pore / u) * noise(k + 1.9) ** 2
    if (holes.some(o => Math.hypot(o.x - x, o.y - y) < o.r + r + 1.1)) continue
    const inside: number[] = []
    let isClear = true
    disc(x, y, r, (i, j) => {
      if (deep(i, j) < 0.7) isClear = false
      else inside.push(j * WIDE + i)
    })
    if (!isClear || inside.length === 0) continue
    holes.push({ x, y, r })
    const mine = new Set(inside)
    for (const key of inside) bits.set(key, HOLE)
    for (const key of inside) if (!mine.has(key + WIDE) && bits.has(key + WIDE)) bits.set(key + WIDE, UNDER)
  }
  const frame: Frame = {
    body: paint(bits, TONES, 0, 0, u, [0.35]),
    pores: holes.filter(hole => hole.r > 1.5).map(hole => ({ x: hole.x * u, y: hole.y * u })),
    line: grain.line,
  }
  // A few sizes are enough: the pane changes shape rarely.
  if (kept.size > 12) kept.clear()
  kept.set(name, frame)
  return frame
}

const SHROOMS = {
  big: ['...ccccc...', '.ccwwccccc.', '.cwwcccwcc.', 'ccccccccccc', 'ccwccccwwcc', 'ddddddddddd', '....sss....', '....sss....', '...sssss...'],
  small: ['..ccc..', '.cwccc.', 'cccccwc', 'ddddddd', '..sss..', '..sss..'],
  tiny: ['.ccc.', 'cwccc', 'ddddd', '.sss.'],
}
export type Shroom = keyof typeof SHROOMS

/** A pixel mushroom standing on `x, y` (the middle of its foot), `u` units a pixel. */
export function mushroom(x: number, y: number, u: number, kind: Shroom, cap: string = CORAL, turn = 0): string {
  const art = SHROOMS[kind]
  const half = art[0]!.length / 2
  const colors = [GROUND, cap, CREAM, shade(cap, -0.22)]
  const ground: Bits = new Map()
  const bits: Bits = new Map()
  art.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch === '.') return
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) set(ground, i + dx, j + dy, 0)
      set(bits, i + 1, j + 1, ch === 'c' ? 1 : ch === 'd' ? 3 : 2)
    }),
  )
  const all = new Map([...ground, ...bits])
  return `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${turn})">${paint(all, colors, -(half + 1) * u, -(art.length + 1) * u, u)}</g>`
}

// A little Claude crab wearing a spotted mushroom cap: c cap, w spot, g gills, b body, x speckle, e eye,
// 5-8 the legs, a and r the arms.
const CRAB = [
  '....ccccc....',
  '..ccwcccccc..',
  '.cccccccwccc.',
  '.cwccccccccc.',
  '..ggggggggg..',
  '..bbxbbbxbb..',
  'aabebbbbbebrr',
  'aabebbbbbebrr',
  '..bxbbbbbxb..',
  '..5.6...7.8..',
  '..5.6...7.8..',
]

/** The crab's colors, place by place: each leg, each arm, the body's speckles or patches, the cap's parts. */
export type Palette = {
  cap: string
  spot: string
  gill: string
  body: string
  speck: string
  legs: [string, string, string, string]
  armL: string
  armR: string
}

/** Claude orange all over, as the crab starts. */
export const CLAUDE = '#d97757'
export const startPalette = (body: string = CLAUDE): Palette => {
  const leg = body
  return { cap: shade(body, 0.28), spot: CREAM, gill: shade(body, -0.35), body, speck: body, legs: [leg, leg, leg, leg], armL: body, armR: body }
}

/** `a` moved `by` of the way toward `b`. */
export function mix(a: string, b: string, by: number): string {
  const part = (at: number) => {
    const from = parseInt(a.slice(at, at + 2), 16)
    const to = parseInt(b.slice(at, at + 2), 16)
    return Math.round(from + (to - from) * by)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${part(1)}${part(3)}${part(5)}`
}

/**
 * The places a note paints, in turn, spread over the crab: a leg, the body, the cap's spots, the next leg,
 * the left arm, … Every crab, big or small, takes the same places; past the last, the newest paint over the oldest.
 */
const SOAKS: ((p: Palette, color: string) => void)[] = [
  (p, c) => (p.legs[0] = c),
  (p, c) => (p.speck = c),
  (p, c) => (p.spot = shade(c, 0.2)),
  (p, c) => (p.legs[1] = c),
  (p, c) => (p.armL = mix(p.body, c, 0.6)),
  (p, c) => (p.legs[2] = c),
  (p, c) => (p.gill = shade(c, -0.25)),
  (p, c) => (p.legs[3] = c),
  (p, c) => (p.armR = mix(p.body, c, 0.6)),
  (p, c) => (p.cap = shade(c, 0.05)),
]
export const PLACES = SOAKS.length

/** The crab after landing on notes of these colors, oldest first: each landing paints the next place. */
export function soaked(colors: string[]): Palette {
  const palette = startPalette()
  palette.legs = [...palette.legs]
  colors.forEach((color, k) => SOAKS[k % SOAKS.length]!(palette, color))
  return palette
}

/**
 * The fungi crab standing on `x, y` (the middle of its feet), `u` units a pixel, in `look`'s colors
 * (a color alone: the crab in that color). With `blink` (an animation's timing) its eyes close now and then.
 */
export function crab(x: number, y: number, u: number, look: string | Palette, blink?: string): string {
  const p = typeof look === 'string' ? startPalette(look) : look
  const half = CRAB[0]!.length / 2
  const codes: Record<string, number> = { c: 1, w: 2, g: 3, b: 4, e: 5, x: 6, 5: 7, 6: 8, 7: 9, 8: 10, a: 11, r: 12 }
  const colors = [GROUND, p.cap, p.spot, p.gill, p.body, GROUND, p.speck, ...p.legs, p.armL, p.armR]
  const ground: Bits = new Map()
  const bits: Bits = new Map()
  const lids: Bits = new Map()
  CRAB.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch === '.') return
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) set(ground, i + dx, j + dy, 0)
      set(bits, i + 1, j + 1, codes[ch]!)
      if (ch === 'e') set(lids, i + 1, j + 1, 4)
    }),
  )
  const all = new Map([...ground, ...bits])
  const [left, top] = [-(half + 1) * u, -(CRAB.length + 1) * u]
  const closed = blink
    ? `<g opacity="0">${paint(lids, colors, left, top, u)}<animate attributeName="opacity" calcMode="discrete" values="0;0;0;0;0;0;0;0;0;1" ${blink}/></g>`
    : ''
  return `<g transform="translate(${r1(x)} ${r1(y)})">${paint(all, colors, left, top, u)}${closed}</g>`
}

/**
 * A mushroom grown out of the sponge: no outline, the stem running into a mound
 * with the sponge's own pores. `x, y` is the middle of its foot; the mound
 * reaches a little below it, into the sponge.
 */
export function rooted(x: number, y: number, u: number, kind: Shroom, cap: string = CORAL, turn = 0): string {
  const art = SHROOMS[kind]
  // Two mound pixels to one mushroom pixel.
  const fine = u / 2
  const wide = art[0]!.length * 2
  const tall = art.length * 2
  const span = Math.floor(wide * 0.62)
  const left = span - Math.floor(wide / 2)
  const stemTop = art.findIndex(row => row.includes('s'))
  const filled = (i: number, j: number) => (art[j]?.[i] ?? '.') !== '.'
  const colors = [cap, CREAM, shade(cap, -0.22), shade(cap, 0.35), CORAL, LIGHT, DEEP, PORE, LIP]
  const bits: Bits = new Map()
  art.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch === '.') return
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          let code = ch === 'c' ? 0 : ch === 'd' ? 2 : 1
          if (ch === 'c' && dy === 0 && !filled(i, j - 1)) code = 3
          // The foot of the stem takes on the sponge.
          const low = (j - stemTop + dy / 2) / (art.length - stemTop)
          if (ch === 's' && low > 0.6 && noise((i * 2 + dx) * 31 + j * 2 + dy) > 0.5) code = 5
          set(bits, left + i * 2 + dx, j * 2 + dy, code)
        }
      }
    }),
  )
  const seed = Math.round(x + y)
  for (let at = -span; at <= span; at++) {
    const top = Math.round(3 * (1 - (at / span) ** 2) + noise(seed + at) * 1.6)
    const col = seed + at
    const hx = ((col % 6) + 6) % 6
    for (let up = -5; up < top; up++) {
      // The middle of the stem stays in view.
      if (Math.abs(at) < 3 && up > 1) continue
      const n = noise(col * 13 + up * 7)
      const hy = (((up + Math.floor(col / 6) * 2) % 5) + 5) % 5
      const isHole = up < top - 2 && hx < 3 && noise(Math.floor(col / 6) * 7 + Math.floor(up / 5)) > 0.35
      let code = up === top - 1 ? 5 : n > 0.95 ? 7 : n > 0.88 ? 6 : 4
      if (isHole && hy < 2) code = 7
      else if (up < top - 2 && hx < 3 && hy === 2) code = 8
      set(bits, span + at, tall - 1 - up, code)
    }
  }
  return `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${turn})">${paint(bits, colors, -span * fine, -tall * fine, fine)}</g>`
}

// 5 by 7 letters, one number per row, the left pixel the highest of five bits.
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 2, 4, 8, 31],
  3: [31, 2, 4, 2, 1, 17, 14],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12],
  '-': [0, 0, 0, 31, 0, 0, 0],
  _: [0, 0, 0, 0, 0, 0, 31],
  '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 12, 4, 8],
  ':': [0, 12, 12, 0, 12, 12, 0],
  '/': [0, 1, 2, 4, 8, 16, 0],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '…': [0, 0, 0, 0, 0, 21, 21],
  ' ': [0, 0, 0, 0, 0, 0, 0],
}

/** Whether every letter has a pixel shape; other scripts stay in the ordinary font. */
export const canSpell = (text: string): boolean => [...text.toUpperCase()].every(ch => ch in FONT)

/** Width of pixel lettering, `u` units a pixel. */
export const spellWidth = (text: string, u: number): number => Math.max(0, [...text].length * 6 - 1) * u

/** Pixel lettering with its baseline at `y`. */
export function spell(x: number, y: number, text: string, u: number, fill: string): string {
  const bits: Bits = new Map()
  ;[...text.toUpperCase()].forEach((ch, k) => {
    ;(FONT[ch] ?? FONT['?']!).forEach((row, j) => {
      for (let i = 0; i < 5; i++) if (row & (16 >> i)) set(bits, k * 6 + i, j, 0)
    })
  })
  const label = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return `<g aria-label="${label}">${paint(bits, [fill], x, y - 7 * u, u)}</g>`
}

/** A rectangle with stepped corners. */
export function steps(x: number, y: number, w: number, h: number, k: number): string {
  return `M${r1(x + 2 * k)} ${r1(y)}h${r1(w - 4 * k)}v${k}h${k}v${k}h${k}v${r1(h - 4 * k)}h${-k}v${k}h${-k}v${k}h${r1(4 * k - w)}v${-k}h${-k}v${-k}h${-k}v${r1(4 * k - h)}h${k}v${-k}h${k}z`
}

/** A card: a soft fill, a stepped coral edge and a few pores in it. */
export function card(x: number, y: number, w: number, h: number): string {
  const k = 2
  let out =
    `<path d="${steps(x, y, w, h, k)}" fill="${CORAL}" opacity=".1" data-card=""/>` +
    `<path d="${steps(x + 1, y + 1, w - 2, h - 2, k)}" fill="none" stroke="${CORAL}" stroke-width="2" opacity=".75"/>`
  const seed = Math.round(w * 7 + h)
  for (let i = 0; i < Math.floor(w / 46); i++) {
    const px = x + 8 + noise(seed + i) * (w - 18)
    const isTop = noise(seed + i + 0.5) > 0.5
    out += `<path d="M${r1(px)} ${r1(isTop ? y : y + h - 2)}h${noise(seed + i + 0.2) > 0.6 ? 4 : 2}v2h${noise(seed + i + 0.2) > 0.6 ? -4 : -2}z" fill="${PORE}"/>`
  }
  return out
}

/** A note as a small spongy cluster: lit above, shaded below, with a pore when large. */
export function cluster(x: number, y: number, r: number, color: string, opacity = 1, seed = 0): string {
  const u = PX
  const size = Math.max(1.4, r / u)
  const span = Math.ceil(size)
  const bits: Bits = new Map()
  disc(span, span, size, (i, j) => {
    const dx = i + 0.5 - span
    const dy = j + 0.5 - span
    const d = Math.hypot(dx, dy)
    set(bits, i, j, d > size - 1.1 ? (dx + dy < 0 ? 1 : 2) : 0)
  })
  if (size >= 2.6) {
    const i = span + (noise(seed) > 0.5 ? 0 : -1)
    const j = span + (noise(seed + 1) > 0.5 ? 0 : -1)
    set(bits, i, j, 3)
    if (size >= 3.4) set(bits, i + 1, j, 3)
  }
  const out = paint(bits, [color, shade(color, 0.4), shade(color, -0.3), shade(color, -0.55)], x - span * u, y - span * u, u)
  return opacity === 1 ? out : `<g opacity="${r1(opacity)}">${out}</g>`
}

/** A ring of single pixels. */
export function halo(x: number, y: number, r: number, color: string, u = PX): string {
  const bits: Bits = new Map()
  const size = r / u
  const span = Math.ceil(size) + 1
  const count = Math.ceil(size * 7)
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2
    set(bits, Math.floor(span + size * Math.cos(a)), Math.floor(span + size * Math.sin(a)), 0)
  }
  return paint(bits, [color], x - span * u, y - span * u, u)
}

/** The pixels a curve passes, `wide` pixels thick, added to `bits`; `gap` leaves it dotted. */
export function trace(bits: Bits, at: (t: number) => Spot, length: number, wide: number, code: number, u = PX, gap = 1): void {
  const count = Math.max(2, Math.ceil(length / (u * 0.8)))
  for (let k = 0; k <= count; k++) {
    if (gap > 1 && k % gap) continue
    const p = at(k / count)
    const i = Math.round(p.x / u - wide / 2)
    const j = Math.round(p.y / u - wide / 2)
    for (let dx = 0; dx < wide; dx++) for (let dy = 0; dy < wide; dy++) set(bits, i + dx, j + dy, code)
  }
}

// ── Movement. Every timing starts in the past, so a redraw does not restart it. ──

export type Clock = (seconds: number, offset?: number) => string

const square = (x: number, y: number, size: number, fill: string, body: string): string =>
  `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(size)}" height="${r1(size)}" fill="${fill}" opacity="0">${body}</rect>`

/** At rest: a pore catches the light now and then, and a spore leaves a mushroom. */
export function idle(frame: Frame, caps: Spot[], loop: Clock): string {
  let out = ''
  const step = Math.max(1, Math.floor(frame.pores.length / 7))
  for (let k = 0; k < 7 && k * step < frame.pores.length; k++) {
    const p = frame.pores[k * step + (k % step)]!
    const timing = loop(9 + (k % 3) * 2, k * 2.7)
    out += square(p.x - PX, p.y - PX, PX * 2, CREAM, `<animate attributeName="opacity" values="0;0;.95;0;0" keyTimes="0;.86;.91;.96;1" ${timing}/>`)
  }
  caps.forEach((cap, k) => {
    const timing = loop(11 + k * 2, k * 4.1)
    const drift = k % 2 ? -9 : 9
    out += square(
      -PX / 2,
      -PX / 2,
      PX * 1.5,
      LIGHT,
      `<animateMotion path="M${r1(cap.x)} ${r1(cap.y)}q${drift} -16 ${r1(drift / 3)} -38" keyPoints="0;1;1" keyTimes="0;.4;1" calcMode="linear" ${timing}/>` +
        `<animate attributeName="opacity" values="0;.9;0;0" keyTimes="0;.12;.4;1" ${timing}/>`,
    )
  })
  return out
}

/** A bud of sponge, `r` units across, with one pore. */
function bud(x: number, y: number, r: number): string {
  return cluster(x, y, r, CORAL, 1, Math.round(x + y))
}

type Growth = { x: number; y: number; turn: number; isShroom: boolean }

/** Where things grow: spread over the sponge, clear of the standing mushrooms. */
function sites(frame: Frame, w: number, h: number): Growth[] {
  const inner = frame.line + 7
  return [
    { x: w * 0.3, y: inner, turn: 180, isShroom: false },
    { x: w - inner, y: h * 0.62, turn: -90, isShroom: true },
    { x: inner, y: h * 0.36, turn: 90, isShroom: false },
    { x: w * 0.56, y: h - inner, turn: 0, isShroom: true },
    { x: w - inner, y: h * 0.25, turn: -90, isShroom: false },
    { x: inner, y: h * 0.72, turn: 90, isShroom: false },
  ]
}

const stageOf = (site: Growth, stage: number): string =>
  site.isShroom
    ? rooted(site.x, site.y, 1.6 + stage * 0.75, stage === 0 ? 'tiny' : 'small', stage === 2 ? CORAL : LIGHT, site.turn)
    : bud(site.x, site.y, 3.6 + stage * 3)

/** While Claude works: buds swell and small mushrooms come up, then draw back, one after another. */
export function growing(frame: Frame, w: number, h: number, loop: Clock): string {
  // Each size shows for its own part of the cycle; between them the spot is bare.
  const shown = ['0;1;0;0;0;1;0', '0;0;1;0;1;0;0', '0;0;0;1;0;0;0']
  return sites(frame, w, h)
    .map((site, k) => {
      const timing = loop(9, k * 1.5)
      return shown
        .map(
          (values, stage) =>
            `<g opacity="0">${stageOf(site, stage)}<animate attributeName="opacity" calcMode="discrete" values="${values}" keyTimes="0;.05;.13;.22;.55;.64;.72" ${timing}/></g>`,
        )
        .join('')
    })
    .join('')
}

/** Spores carried from the sponge to the note in use. */
export function feeding(frame: Frame, w: number, h: number, to: Spot, loop: Clock): string {
  return sites(frame, w, h)
    .filter((_, k) => k % 2 === 0)
    .map((from, k) => {
      const timing = loop(4.5, k * 1.5)
      const via = { x: (from.x + to.x) / 2 + (k - 1) * 26, y: (from.y + to.y) / 2 - 18 }
      return square(
        -PX,
        -PX,
        PX * 2,
        LIGHT,
        `<animateMotion path="M${r1(from.x)} ${r1(from.y)}Q${r1(via.x)} ${r1(via.y)} ${r1(to.x)} ${r1(to.y)}" ${timing}/>` +
          `<animate attributeName="opacity" values="0;.85;.85;0" ${timing}/>`,
      )
    })
    .join('')
}

/** Just after a turn: what grew draws back once and is gone. */
export const SETTLE_MS = 1500
export function settling(frame: Frame, w: number, h: number, since: number): string {
  const timing = `begin="-${r1(since / 1000)}s" dur="${SETTLE_MS / 1000}s" fill="freeze"`
  const shown = ['0;0;1;0', '0;1;0;0', '1;0;0;0']
  return sites(frame, w, h)
    .map(site =>
      shown
        .map(
          (values, stage) =>
            `<g opacity="0">${stageOf(site, stage)}<animate attributeName="opacity" calcMode="discrete" values="${values}" keyTimes="0;.3;.6;.9" ${timing}/></g>`,
        )
        .join(''),
    )
    .join('')
}

// ── The big crab: the same fungi crab, larger, for the empty room under a tab's list. ──
// c cap, d cap's shaded rim, w spot, g gills, b body, u body's shaded foot, e eye, l leg,
// (a long arm is body with an r splotch; a short nub is all a or r), 1 patches on the body (one note's color, spread like the cap's spots), 5-8 a splotch on each leg, a left arm, r right arm (each painted by a note),
// p paper, i ink, t cover or roller, m metal, h glint, q quill, o glass (seen through).
const BIG_BASE = [
  '.....ccccccwwc.....',
  '...cccwwccccwwccc..',
  '..ccwwwccccccccccc.',
  '.cccwwccccccccwwccc',
  'cccccccccwcccwwcccc',
  'dddcdddddddddddddcd',
  '..ggggggggggggggg..',
  '...b111bbbbbbbbb...',
  '...b11bbbbbbbbbb...',
  '...bbbbbbbbbbbbb...',
  '...bbbbbbbbbbb1b...',
  '...bbbbbbbbbb11b...',
  '...b1bbbbbbbbb1b...',
  '...b11bbbbbbbbbb...',
  '...uuuuuuuuuuuuu...',
  '...ll.ll...ll.ll...',
  '...55.l6...7l.88...',
  '...l5.66...77.8l...',
]
/** Where the body sits on the pose's canvas, and the canvas size. */
const BIG_AT = { row: 4, col: 6 }
const BIG_SIZE = { rows: 23, cols: 31 }
type Layer = { row: number; col: number; art: string[] }
const eyes = (row: number, left: number, right = left + 6): Layer[] => [
  { row, col: left, art: ['ee', 'ee', 'ee'] },
  { row, col: right, art: ['ee', 'ee', 'ee'] },
]
const arm = (row: number, col: number): Layer => ({ row, col, art: ['aaa', 'aaa'] })

/** One pose a tab: reading what was used, looking things over, writing the log, at work with the tools. */
export const POSES = {
  used: [
    ...eyes(11, 11),
    { row: 14, col: 6, art: ['...pppppp.pppppp...', 'aatpiiiiptpiiiiptrr', 'aatpppppptpppppptrr', '..tpiiiiptpiiiipt..', '...ttttttttttttt...'] },
  ],
  look: [
    // Both eyes are the crab's; the lens shows the one under it larger, wherever the lens is.
    ...eyes(12, 10, 17),
    arm(14, 6),
    {
      row: 9,
      col: 14,
      art: [
        '..mmmmm..',
        '.mhoooom.',
        'mhoooooom',
        'mooooooom',
        'mooooooom',
        'mooooooom',
        'mooooooom',
        '.mooooom.',
        '..mmmmmt.',
        '........tt',
        '.......rrt',
        '.......rrr',
      ],
    },
  ],
  changes: [
    ...eyes(13, 10),
    { row: 11, col: 0, art: ['ttttttt', '.ppppp.', '.piiip.', '.ppppp.', '.piiiiaaa', '.pppppaaa', '.piiip.', '.ppppp.', '.piip..', '.ppppp.', 'ttttttt'] },
    { row: 14, col: 22, art: ['b', 'b', 'b'] },
    { row: 9, col: 23, art: ['.....qq', '....qqq', '...qqq.', '..qqq..', '.qq....', 'bqr....', 'brr....', 'bb.....'] },
  ],
  links: [
    ...eyes(13, 12),
    arm(14, 6),
    {
      row: 0,
      col: 23,
      art: ['..mm.mm', '..mm.mm', '..mmmmm', '...mmm.', '....m..', '....m..', '....m..', '...brr.', '..brrr.', '.bbr...', '.bb....', 'bb.....', 'rb.....', 'r......', 'b......'],
    },
    { row: 12, col: 22, art: ['r', 'b', 'b'] },
    { row: 1, col: 30, art: ['h'] },
    { row: 3, col: 21, art: ['h'] },
  ],
} satisfies Record<string, Layer[]>
export type Pose = keyof typeof POSES
/** What the crab holds: drawn apart from it, bobbing out of step. */
const HELD = 'pitmq'

/** The pose as rows of letters, every layer laid over the base. Glass keeps what is under it apart. */
export function poseArt(pose: Pose): { solid: string[]; glass: string[]; under: string[] } {
  const solid = Array.from({ length: BIG_SIZE.rows }, () => [...'.'.repeat(BIG_SIZE.cols)])
  const glass = Array.from({ length: BIG_SIZE.rows }, () => [...'.'.repeat(BIG_SIZE.cols)])
  // What a held thing covers: the crab goes on under it, so nothing is empty when it bobs.
  const under = Array.from({ length: BIG_SIZE.rows }, () => [...'.'.repeat(BIG_SIZE.cols)])
  const lay = (layer: Layer) =>
    layer.art.forEach((line, j) =>
      [...line].forEach((ch, i) => {
        const row = layer.row + j
        const col = layer.col + i
        if (ch === '.' || row >= BIG_SIZE.rows || col >= BIG_SIZE.cols) return
        if (ch === 'o') glass[row]![col] = 'o'
        else {
          const was = solid[row]![col]!
          if (HELD.includes(ch) && !HELD.includes(was)) under[row]![col] = was
          solid[row]![col] = ch
        }
      }),
    )
  lay({ ...BIG_AT, art: BIG_BASE })
  // The plain eyes and arms belong to the body; a pose brings its own.
  POSES[pose].forEach(lay)
  const text = (grid: string[][]) => grid.map(row => row.join(''))
  return { solid: text(solid), glass: text(glass), under: text(under) }
}

/** The big crab's width and height in pixels, before scaling. */
export const BIG = BIG_SIZE

/**
 * The big crab in `pose`, its top-left at `x, y`, `u` units a pixel, painted by the colors of the
 * notes it has landed on, oldest first, place by place as the small crab is. With `loop` it breathes a
 * little and blinks now and then, and what it holds bobs out of step with it.
 */
export function bigCrab(x: number, y: number, u: number, pose: Pose, landed: string[], loop?: Clock): string {
  const p = soaked(landed)
  const colors: Record<string, string> = {
    c: p.cap, d: shade(p.cap, -0.22), w: p.spot, g: p.gill, b: p.body, u: shade(p.body, -0.18),
    e: GROUND, l: startPalette().legs[0], p: CREAM, i: '#8d94a8', t: startPalette().gill, m: '#c3c9da', h: '#ffffff', q: CREAM,
    1: p.speck, 5: p.legs[0], 6: p.legs[1], 7: p.legs[2], 8: p.legs[3], a: p.armL, r: p.armR,
  }
  const keys = Object.keys(colors)
  const palette = [GROUND, ...keys.map(k => colors[k]!)]
  const { solid, glass, under } = poseArt(pose)
  // The crab, and what it holds: each with its own dark edge, so the held thing reads apart.
  const parts = { crab: { ground: new Map() as Bits, bits: new Map() as Bits }, held: { ground: new Map() as Bits, bits: new Map() as Bits } }
  const lids: Bits = new Map()
  const lid = keys.indexOf('b') + 1
  solid.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch === '.') return
      const isHeld = HELD.includes(ch)
      const part = isHeld ? parts.held : parts.crab
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) set(part.ground, i + dx, j + dy, 0)
      set(part.bits, i + 1, j + 1, keys.indexOf(ch) + 1)
      const below = under[j]![i]!
      if (isHeld && below !== '.') {
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) set(parts.crab.ground, i + dx, j + dy, 0)
        set(parts.crab.bits, i + 1, j + 1, keys.indexOf(below) + 1)
      }
      if (ch === 'e') set(lids, i + 1, j + 1, lid)
    }),
  )
  const panes: Bits = new Map()
  glass.forEach((row, j) => [...row].forEach((ch, i) => ch === 'o' && set(panes, i + 1, j + 1, 0)))
  // The held thing's dark edge stops at the crab, so it never cuts into a claw or the cap.
  for (const key of parts.crab.bits.keys()) parts.held.ground.delete(key)
  const draw = (part: { ground: Bits; bits: Bits }) => paint(new Map([...part.ground, ...part.bits]), palette, x - u, y - u, u)
  const body = draw(parts.crab)
  const held = parts.held.bits.size ? draw(parts.held) + paint(panes, ['#bfe6ff'], x - u, y - u, u, [panes.size ? 0.22 : 0]) : ''
  const shut = loop
    ? `<g opacity="0">${paint(lids, palette, x - u, y - u, u)}<animate attributeName="opacity" calcMode="discrete" values="0;0;0;0;0;0;0;0;0;1" ${loop(5.2, 2.1)}/></g>`
    : ''
  // A slow, eased breath up and down; what it holds follows a little behind, so it reads as held.
  const ease = '.45 0 .55 1'
  const rise = (lift: number, offset: number) =>
    loop
      ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keyTimes="0;.5;1" keySplines="${ease};${ease}" values="0 0;0 ${r1(-lift)};0 0" ${loop(2.8, offset)}/>`
      : ''
  const crabRise = rise(u * 0.5, 0)
  const heldRise = rise(u * 0.6, 2.2)
  // Through a lens: the crab under it, larger, seen only through the glass. The glass moves with
  // the lens and the view with the crab, so the eye slides about inside the lens as they bob.
  let lens = ''
  if (panes.size) {
    const cells = [...panes.keys()].map(key => ({ i: (key % 4096) - 1, j: Math.floor(key / 4096) - 1 }))
    const [left, right] = [Math.min(...cells.map(c => c.i)), Math.max(...cells.map(c => c.i)) + 1]
    const [top, bottom] = [Math.min(...cells.map(c => c.j)), Math.max(...cells.map(c => c.j)) + 1]
    const cx = x + ((left + right) / 2) * u
    const cy = y + ((top + bottom) / 2) * u
    const id = `lens${++lensCount}`
    const glassShape = cells.map(c => `M${r1(x + c.i * u)} ${r1(y + c.j * u)}h${r1(u)}v${r1(u)}h${r1(-u)}z`).join('')
    lens =
      `<clipPath id="${id}"><path d="${glassShape}">${heldRise}</path></clipPath>` +
      `<g clip-path="url(#${id})"><g transform="translate(${r1(cx)} ${r1(cy)}) scale(1.5) translate(${r1(-cx)} ${r1(-cy)})"><g>${crabRise}${body}${shut}</g></g></g>`
  }
  return `<g>${crabRise}${body}${shut}</g>${lens}` + (held ? `<g>${heldRise}${held}</g>` : '')
}
let lensCount = 0
