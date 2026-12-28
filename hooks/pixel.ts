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

/** One path's shape per color: each run of pixels in a row is one short stroke. */
function strokes(bits: Bits, count: number): string[] {
  const paths = Array.from({ length: count }, () => ({ d: '', i: 0, j: 0 }))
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
  return paths.map(path => path.d)
}

/** The pixels, drawn: a path to a color. */
export function paint(bits: Bits, colors: readonly string[], x = 0, y = 0, u = PX, opacity: readonly number[] = []): string {
  const paths = strokes(bits, colors.length)
  const body = paths
    .map((d, code) =>
      d ? `<path d="${d}" stroke="${colors[code]}"${opacity[code] === undefined ? '' : ` opacity="${opacity[code]}"`}/>` : '',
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

// A little octopus wearing a spotted mushroom cap: c cap, w spot, g gills, b body, x speckle, e eye,
// a and r the arms at its sides, 5-8 the ones it stands on.
const CRAB = [
  '....ccccc....',
  '..ccwcccccc..',
  '.cccccccwccc.',
  '..ggggggggg..',
  '...bbbbbbb...',
  '..bbebbbebb..',
  '..bbebbbebb..',
  '.bbbxbbbxbbb.',
  'aabbbbxbbbbrr',
  '..5.6.b.7.8..',
  '.55.6...7.88.',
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

/** The octopus's own colours, before any note: a purple body, a pink cap, three arm tips in the ring's colours. */
export const PURPLE = '#8f5fdc'
const CAP = '#f070a8'
const TIPS = { green: '#6fe0a0', gold: '#e6b45a', blue: '#78b4f4' }
export const startPalette = (body: string = PURPLE): Palette => {
  const tip = shade(body, -0.25)
  if (body !== PURPLE) return { cap: shade(body, 0.28), spot: CREAM, gill: shade(body, -0.35), body, speck: body, legs: [tip, tip, tip, tip], armL: tip, armR: tip }
  return { cap: CAP, spot: CREAM, gill: '#7a2a5c', body, speck: body, legs: [tip, TIPS.gold, tip, TIPS.blue], armL: TIPS.green, armR: tip }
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
  (p, c) => (p.armL = c),
  (p, c) => (p.legs[2] = c),
  (p, c) => (p.gill = shade(c, -0.25)),
  (p, c) => (p.legs[3] = c),
  (p, c) => (p.armR = c),
  (p, c) => (p.cap = shade(c, 0.05)),
]
export const PLACES = SOAKS.length

/** The crab after landing on notes of these colors, oldest first: each landing paints the next place. */
export function soaked(colors: string[]): Palette {
  const palette = startPalette()
  palette.legs = [...palette.legs]
  // An empty one is a place left as it was (a step that was no landing).
  colors.forEach((color, k) => color && SOAKS[k % SOAKS.length]!(palette, color))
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

// ── The big one: the same octopus, larger, for the empty room under a tab's list. ──
// c cap, d cap's shaded rim, w spot, g gills, b body (k its lit side, s its shaded one, so the head reads round), e eye, 1 patches on the body (one note's color, spread like the
// cap's spots), a left arm, r right arm (each painted by a note; its other arms are the tentacles below),
// p paper, i ink, t cover or roller, m metal, h glint, q quill, o glass (seen through).
const BIG_BASE = [
  '.....ccccccwwc.....',
  '...cccwwccccwwccc..',
  '..ccwwwccccccccccc.',
  '.cccwwccccccccwwccc',
  'cccccccccwcccwwcccc',
  'dddcdddddddddddddcd',
  '..ggggggggggggggg..',
  '...k11bbbbbbbbbs...',
  '..kk1bbbbbbbbbbbs..',
  '..kkbbbbbbbbbbbss..',
  '.kkbbbbbbbbbbbb1ss.',
  'kkbbbbbbbbbbbb1bsss',
  'kb1bbbbbbbbbbbbbbss',
  '..bb11bbbbbbb1bbb..',
]
/** Where the body sits on the pose's canvas, and the canvas size. */
const BIG_AT = { row: 4, col: 6 }
const BIG_SIZE = { rows: 23, cols: 31 }
/** A layer of a pose; a `side` layer is a second thing held, moving apart from the first. */
type Layer = { row: number; col: number; art: string[]; piece?: 'side' }
/** Where the eyes sit: the top-left pixel of each 2 by 3 eye. */
type Face = { row: number; left: number; right: number }
// A free arm, a nub that can wave: A left, R right. Two by two on the body's fifth and sixth rows, as Claude's.
const arm = (row: number, col: number, ch = 'A'): Layer => ({ row, col, art: [ch.repeat(2), ch.repeat(2)] })

/** One pose a tab, and one for thinking: reading, looking things over, writing, at work with the tools. */
export const POSES = {
  used: {
    face: { row: 11, left: 11, right: 17 },
    layers: [{ row: 14, col: 6, art: ['...pppppp.pppppp...', 'aatpiiiiptpiiiiptrr', 'aatpppppptpppppptrr', '..tpiiiiptpiiiipt..', '...ttttttttttttt...'] }],
  },
  look: {
    // Both eyes are the crab's; the lens shows the one under it larger, wherever the lens is.
    face: { row: 12, left: 11, right: 18 },
    layers: [
      arm(15, 7),
      // The lens held out in front by its handle, whole, so it comes out in one piece; the arm's tip wraps it (`grips`).
      {
        row: 9,
        col: 14,
        art: ['..mmmmm', '.mhoooom', 'mhoooooom', 'mooooooom', 'mooooooom', 'mooooooom', 'mooooooom', '.mooooomtt', '..mmmmm.ttt', '.........ttt'],
      },
    ],
  },
  changes: {
    face: { row: 13, left: 11, right: 17 },
    layers: [
      { row: 11, col: 0, piece: 'side', art: ['ttttttt', '.ppppp.', '.ppppp.', '.ppppp.', '.pppppaaa', '.pppppaaa', '.ppppp.', '.ppppp.', '.ppppp.', '.ppppp.', 'ttttttt'] },
      { row: 14, col: 22, art: ['b', 'b', 'b'] },
      { row: 9, col: 23, art: ['.....qq', '....qqq', '...qqq.', '..qqq..', '.qq....', 'bqr....', 'brr....', 'bb.....'] },
    ],
  },
  links: {
    face: { row: 13, left: 12, right: 18 },
    layers: [
      arm(15, 7),
      // A short arm: the wrench held close, just off the cap's edge.
      { row: 3, col: 22, art: ['..mm.mm', '..mm.mm', '..mmmmm', '...mmm.', '....m..', '....m..', '....m..', '...br..', '..brr..', '.bbr...', 'rbb....', 'bb.....'] },
      { row: 2, col: 30, art: ['h'] },
      { row: 2, col: 22, art: ['h'] },
    ],
  },
  // At work, tending: a watering can held low at the side by its handle, its spout out to the right.
  water: {
    face: { row: 13, left: 11, right: 17 },
    layers: [arm(15, 7), { row: 11, col: 24, art: ['.iiii..', '.i..i..', 'mmmmm.m', 'mmmmmmi', 'mmmmm..', 'iiiii..'] }, arm(15, 22, 'R')],
  },
  // A little laptop on its lap, over its legs: its screen faces the funguy, so we see the back of the lid (a cream
  // mark for a logo) and the screen's light on its front; both claws on the keys at the sides.
  laptop: {
    face: { row: 11, left: 11, right: 17 },
    layers: [{ row: 16, col: 7, art: ['...iiiiiiiiiii...', 'AA.immmmmmmmmi.RR', 'AA.immmmpmmmmi.RR', '..iiiiiiiiiiiii..'] }],
  },
  // A gear held up on its axle, turning (its teeth drawn with the motion).
  gear: {
    face: { row: 13, left: 12, right: 18 },
    layers: [arm(15, 7), { row: 9, col: 26, art: ['m'] }, { row: 10, col: 22, art: ['...br..', '..brr..', '.bbr...', 'rbb....', 'bb.....'] }],
  },
  // Audit: the lens held up high, like the wrench, looking everything over.
  audit: {
    face: { row: 13, left: 12, right: 18 },
    layers: [
      arm(15, 7),
      {
        row: 0,
        col: 22,
        art: ['..mmmmm..', '.mhoooom.', 'mhoooooom', 'mooooooom', 'mooooooom', '.mooooom.', '..mmmmm..', '....m....', '....m....', '...br....', '..brr....', '.bbr.....', 'rbb......', 'bb.......'],
      },
    ],
  },
  // Sort inbox: a letter held out at the side, ready to be filed.
  inbox: {
    face: { row: 13, left: 11, right: 17 },
    layers: [
      arm(15, 7),
      { row: 10, col: 22, art: ['ttttttttt', 'tptppptpt', 'tpptptppt', 'tppptpppt', 'tpppppppt', 'ttttttttt'] },
      arm(16, 21, 'R'),
    ],
  },
  think: {
    face: { row: 13, left: 11, right: 17 },
    layers: [arm(15, 7), arm(15, 22, 'R')],
  },
  // Nothing held, both arms free: beside the map.
  idle: {
    face: { row: 13, left: 11, right: 17 },
    layers: [arm(15, 7), arm(15, 22, 'R')],
  },
} satisfies Record<string, { face: Face; layers: Layer[] }>
export type Pose = keyof typeof POSES
/** The poses that hold a tool up in the right claw, its arm drawn apart so it can reach. */
const HOLDS_UP: Pose[] = ['links', 'gear']
/** The poses that get what they hold out from under the cap when they start. */
const TAKES_OUT: Pose[] = ['links', 'water', 'laptop', 'gear', 'used', 'look', 'changes']
/** What the crab holds: drawn apart from it, moving on its own. */
const HELD = 'pitmqeh'

/** A cell of the wrench arm: below the cap and right of the body, or right of the cap. */
const isReach = (row: number, col: number) => (row >= 10 && row <= 11 && col >= 24) || (row >= 12 && col >= 22 && row <= 15)

/** The pose as rows of letters, every layer laid over the base. Glass keeps what is under it apart. */
export function poseArt(pose: Pose): { solid: string[]; glass: string[]; under: string[]; side: string[]; face: Face } {
  const grid = () => Array.from({ length: BIG_SIZE.rows }, () => [...'.'.repeat(BIG_SIZE.cols)])
  const [solid, glass, under, side] = [grid(), grid(), grid(), grid()]
  const lay = (layer: Layer) =>
    layer.art.forEach((line, j) =>
      [...line].forEach((ch, i) => {
        const row = layer.row + j
        const col = layer.col + i
        if (ch === '.' || row >= BIG_SIZE.rows || col >= BIG_SIZE.cols) return
        if (ch === 'o') glass[row]![col] = 'o'
        else {
          const was = solid[row]![col]!
          // What a held thing covers: the crab goes on under it, so nothing is empty when it moves.
          if (HELD.includes(ch) && !HELD.includes(was)) under[row]![col] = was
          solid[row]![col] = ch
          if (layer.piece === 'side') side[row]![col] = 's'
        }
      }),
    )
  lay({ ...BIG_AT, art: BIG_BASE })
  POSES[pose].layers.forEach(lay)
  const text = (g: string[][]) => g.map(row => row.join(''))
  return { solid: text(solid), glass: text(glass), under: text(under), side: text(side), face: POSES[pose].face }
}

/** The big crab's width and height in pixels, before scaling. */
export const BIG = BIG_SIZE

// Faces: the pixels of each eye, from its top-left. Simple shapes, a pixel or two apart.
type Px = [number, number][]
const box = (dc: number, dr: number): Px => [0, 1].flatMap(c => [0, 1, 2].map(r => [c + dc, r + dr] as [number, number]))
const FACES: Record<string, { l: Px; r: Px }> = {
  open: { l: box(0, 0), r: box(0, 0) },
  left: { l: box(-1, 0), r: box(-1, 0) },
  right: { l: box(1, 0), r: box(1, 0) },
  up: { l: box(0, -1), r: box(0, -1) },
  upLeft: { l: box(-1, -1), r: box(-1, -1) },
  upRight: { l: box(1, -1), r: box(1, -1) },
  down: { l: box(0, 1), r: box(0, 1) },
  downLeft: { l: box(-1, 1), r: box(-1, 1) },
  downRight: { l: box(1, 1), r: box(1, 1) },
  closed: { l: [[0, 2], [1, 2]], r: [[0, 2], [1, 2]] },
  // Shut while it chews: higher, so the bite at its mouth does not hide them.
  chew: { l: [[-1, 1], [0, 1], [1, 1], [2, 1]], r: [[-1, 1], [0, 1], [1, 1], [2, 1]] },
  happy: { l: [[-1, 1], [0, 0], [1, 0], [2, 1]], r: [[-1, 1], [0, 0], [1, 0], [2, 1]] },
  squint: { l: [[0, 0], [1, 1], [0, 2]], r: [[1, 0], [0, 1], [1, 2]] },
  // Lids half down: tired, or wilting.
  heavy: { l: [[0, 1], [1, 1], [0, 2], [1, 2]], r: [[0, 1], [1, 1], [0, 2], [1, 2]] },
  // Sad: each eye higher at its inner corner, as under a worried brow; and the same, heavy.
  sad: { l: [[1, 0], [0, 1], [1, 1], [0, 2], [1, 2]], r: [[0, 0], [0, 1], [1, 1], [0, 2], [1, 2]] },
  sadHeavy: { l: [[1, 1], [0, 2], [1, 2]], r: [[0, 1], [0, 2], [1, 2]] },
  // Annoyed: the other way from sad, each eye lower at its inner corner, under a frown.
  annoyed: { l: [[0, 0], [0, 1], [1, 1], [0, 2], [1, 2]], r: [[1, 0], [0, 1], [1, 1], [0, 2], [1, 2]] },
}
export type FaceName = keyof typeof FACES
/** A glint in the top corner of a wide-open eye. */
const glint = (bits: Bits, eye: Px, left: number, row: number): void => {
  if (eye.length === 6) set(bits, left + eye[0]![0] + 1, row + eye[0]![1] + 1, 1)
}

type Pt = [number, number]
const other = (path: Pt[]): Pt[] => path.map(([x, y]) => [31 - x, y])
/** The arms it stands on, left ones first (the right ones mirror them), each with the letter of its tip's colour. */
const STAND: { path: Pt[]; tip: string }[] = (() => {
  const left: { path: Pt[]; tip: string }[] = [
    { path: [[12, 15.5], [8, 18], [4.6, 19.8], [2, 19], [2.6, 17]], tip: '5' },
    { path: [[13, 16.5], [10.4, 19.6], [8, 22], [4.8, 22]], tip: '6' },
    { path: [[14.4, 16.5], [14, 20], [13, 22.3], [10.8, 22.3]], tip: 'l' },
  ]
  const tips: Record<string, string> = { 5: '8', 6: '7', l: 'l' }
  return [...left, ...left.map(one => ({ path: other(one.path), tip: tips[one.tip]! }))]
})()
/** The two free arms, by what they do. Drawn for the left; the right one mirrors it. */
const REACH = {
  curl: [[9.6, 16.8], [6, 17.5], [3, 16.2], [2.2, 13], [4.6, 12]],
  // Up over the cap, to scratch it.
  cap: [[10, 16.6], [5, 16.4], [2, 12.6], [2.4, 6.6], [5, 4], [8.6, 5.6]],
  // Out and back in under the face, to rub the chin.
  chin: [[10, 16.8], [6.5, 18.4], [5.4, 20.4], [9, 20.8], [12.6, 19.6]],
  // Holding: its tip is drawn again over the thing's edge (`grips`), so it wraps round it.
  book: [[10, 16.6], [6.4, 17.6], [5.4, 15.6], [8.6, 15.4]],
  lens: [[10, 16.6], [7, 18.4], [4, 18], [6.4, 15.8]],
  can: [[10, 16.6], [7.6, 16], [6.8, 13.4], [5.2, 11.8]],
  letter: [[10, 16.6], [8.4, 19], [6, 18], [6.8, 14.8]],
  keys: [[10, 16], [6.6, 15.6], [5.4, 17.8], [9.4, 18.2]],
  // Low and out at the side, to pick, push and sweep.
  low: [[10, 16.6], [8, 18], [5.6, 18.6], [6.2, 16.6]],
  sweep: [[10, 16.6], [7.6, 16.2], [5, 17], [3.4, 18.6]],
  up: [[10, 16.6], [6, 16.6], [3, 14], [3, 10]],
  wilt: [[11, 16.6], [7, 17.4], [5, 19.4], [4, 22]],
} satisfies Record<string, Pt[]>
type ReachName = keyof typeof REACH

/** One round of the arms' sway, in seconds, and its steps. */
const SWAY_S = 2.4
const SWAY_N = 6

/** Arms already worked out: the same few come back at every drawing. */
const tentacles = new Map<string, Map<number, number>>()
/** The pixels of an arm along `path`, thick at the root and thin at its tip: each one's place along it, 0 to 1. */
function tentacle(path: Pt[], wide = 2.5, thin = 1.3): Map<number, number> {
  const name = `${path.map(p => p.map(v => v.toFixed(2)).join()).join(' ')} ${wide}`
  const known = tentacles.get(name)
  if (known) return known
  const all = [path[0]!, ...path, path[path.length - 1]!]
  const out = new Map<number, number>()
  const parts = path.length - 1
  for (let k = 0; k < parts; k++) {
    const [a, b, c, d] = [all[k]!, all[k + 1]!, all[k + 2]!, all[k + 3]!]
    for (let s = 0; s <= 14; s++) {
      const t = s / 14
      const on = (i: 0 | 1) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t ** 3)
      const [x, y] = [on(0), on(1)]
      const f = (k + t) / parts
      const r = Math.max(0.71, (wide + (thin - wide) * f) / 2)
      for (let j = Math.floor(y - r); j <= y + r; j++)
        for (let i = Math.floor(x - r); i <= x + r; i++)
          if (i >= -1 && j >= -1 && j < 23 && Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) out.set((j + 1) * WIDE + i + 1, f)
    }
  }
  if (tentacles.size > 400) tentacles.clear()
  tentacles.set(name, out)
  return out
}

/** How the big crab moves: calm at rest, and while Claude works a pattern for what it is doing. */
export type Motion = 'calm' | 'thinking' | 'reading' | 'searching' | 'editing' | 'shell' | 'water' | 'typing' | 'gear' | 'ready' | 'strolling' | 'harvesting' | 'refusing' | 'cleaning' | 'brushing' | 'flicking' | 'blowing' | 'tugging' | 'stomping' | 'tired' | 'wilting'

/**
 * How your Myco-Brawn feels, from the plan's limits and the prompt cache: tired when the 5-hour limit is nearly spent,
 * wilting when the 7-day one is, shivering now and then in falling snow in the last 15
 * minutes before the cache goes cold (`chillLeft` ms left), snow piling on the floor as it nears; once cold, still,
 * frosted, in a full drift. Wilting wins over tired; the
 * weather goes with either.
 */
export type Mood = { tired?: boolean; wilting?: boolean; chill?: 'cooling' | 'cold'; chillLeft?: number }

/** A pattern: steps of whole pixels for the crab, frame by frame; its things held move freely. */
type Script = {
  face: [FaceName, number][]
  body?: [number, number, number][]
  walk?: [number, number][]
  legsA?: [number, number][]
  legsB?: [number, number][]
  armL?: [number, number, number][]
  armR?: [number, number, number][]
}

/** A walk: steps of a pixel, the legs taking turns, the eyes on the way it goes. */
function walking(): Script {
  const path = [-1, 0, 1, 2, 2, 1, 0, -1, -1]
  const times = [0.5, 0.3, 0.3, 0.3, 1.4, 0.3, 0.3, 0.3, 0.9]
  const walk: [number, number][] = path.map((dx, k) => [dx, times[k]!])
  const moving = path.map((dx, k) => k > 0 && dx !== path[k - 1])
  const legsA: [number, number][] = moving.map((m, k) => [m && k % 2 ? -1 : 0, times[k]!])
  const legsB: [number, number][] = moving.map((m, k) => [m && !(k % 2) ? -1 : 0, times[k]!])
  const armL: [number, number, number][] = moving.map((m, k) => [0, m && k % 2 ? -1 : 0, times[k]!])
  const face: [FaceName, number][] = path.map((dx, k) => {
    const next = path[k + 1] ?? dx
    return [next > dx ? 'right' : next < dx ? 'left' : k === 4 ? 'up' : 'open', times[k]!]
  })
  return { face, walk, legsA, legsB, armL }
}

/**
 * At rest in its pocket: a long while still (a blink, a look about), then a little stroll, three steps left, a look
 * up, back past the middle two steps right, and home. One clock for all of it, so the view pans in step.
 */
function strolling(): Script {
  const rest: [FaceName, number][] = [['open', 4.2], ['closed', 0.15], ['open', 3.4], ['left', 0.9], ['open', 2.6], ['closed', 0.15], ['open', 1.2]]
  const resting = rest.reduce((sum, one) => sum + one[1], 0)
  const path = [-1, -2, -3, -3, -2, -1, 0, 1, 2, 2, 1, 0]
  const times = [0.35, 0.35, 0.35, 1.3, 0.35, 0.35, 0.35, 0.35, 0.35, 0.9, 0.35, 0.35]
  const moving = path.map((dx, k) => dx !== (k ? path[k - 1] : 0))
  const walk: [number, number][] = [[0, resting], ...path.map((dx, k) => [dx, times[k]!] as [number, number])]
  const legsA: [number, number][] = [[0, resting], ...moving.map((m, k) => [m && k % 2 ? -1 : 0, times[k]!] as [number, number])]
  const legsB: [number, number][] = [[0, resting], ...moving.map((m, k) => [m && !(k % 2) ? -1 : 0, times[k]!] as [number, number])]
  const face: [FaceName, number][] = [
    ...rest,
    ...path.map((dx, k): [FaceName, number] => {
      const next = path[k + 1] ?? 0
      return [next > dx ? 'right' : next < dx ? 'left' : k === 3 ? 'up' : 'happy', times[k]!]
    }),
  ]
  return { face, walk, legsA, legsB }
}

const SCRIPTS: Record<Motion, Script> = {
  // At rest: a look about, a blink, now and then a little hop, a wave, a tapped foot.
  calm: {
    face: [['open', 3.2], ['left', 0.9], ['open', 2.4], ['closed', 0.15], ['open', 2.6], ['right', 0.9], ['open', 1.6], ['closed', 0.15], ['open', 0.4], ['closed', 0.15], ['happy', 1.2]],
    body: [[0, 0, 2.6], [0, -1, 0.5], [0, 0, 3.4], [0, -1, 0.5]],
    armL: [[0, 0, 7.5], [0, -1, 0.3], [0, 0, 0.3], [0, -1, 0.3], [0, 0, 0.6]],
    legsA: [[0, 10.5], [-1, 0.25], [0, 0.25], [-1, 0.25], [0, 0.6]],
  },
  // Thinking: eyes up and about, a claw to the chin, a slow sway; thought bubbles above.
  // Thinking: eyes up and about and a claw tapping the chin while a thought bubble fills with dots,
  // then a "!", a happy face, the claw up and a hop: it has it.
  thinking: {
    face: [['upLeft', 1.0], ['closed', 0.12], ['upLeft', 0.6], ['up', 0.5], ['upRight', 0.78], ['happy', 1.2], ['open', 0.6]],
    body: [[0, 0, 3.0], [0, -1, 0.3], [0, 0, 1.5]],
    armR: [[0, -2, 1.2], [0, -1, 0.2], [0, -2, 0.3], [0, -1, 0.2], [0, -2, 1.1], [0, -3, 1.2], [0, 0, 0.6]],
  },
  // Reading: the eyes run along a line, then the next; a blink; the page turns.
  reading: {
    face: [['left', 0.45], ['open', 0.45], ['right', 0.45], ['left', 0.45], ['open', 0.45], ['right', 0.45], ['closed', 0.12], ['open', 0.38]],
    body: [[0, 0, 2.6], [0, -1, 0.6]],
  },
  searching: walking(),
  strolling: strolling(),
  // Harvest (at work on the shell, in its pocket): the right button breaks in through the screen's floor beside it;
  // it glances down, blinks, jumps in surprise, reaches down and picks it, eats it in three bites with its eyes shut,
  // hops happily; the stub sinks back to a button. `HARVEST` has the times the pocket draws the mushroom to.
  harvesting: {
    face: [['open', 0.8], ['downRight', 0.4], ['closed', 0.1], ['downRight', 0.5], ['happy', 0.2], ['happy', 0.5], ['happy', 0.2], ['chew', 0.2], ['happy', 0.2], ['chew', 0.2], ['happy', 0.2], ['happy', 0.7], ['open', 1.8]],
    body: [[0, 0, 1.2], [0, -1, 0.25], [0, 0, 0.55], [0, 0, 0.3], [0, 1, 0.2], [0, 0, 0.2], [0, 1, 0.2], [0, 0, 0.2], [0, 1, 0.2], [0, 0, 0.2], [0, -1, 0.3], [0, 0, 2.2]],
    armR: [[0, 0, 1.7], [1, 1, 0.3], [0, -2, 0.3], [-1, -1, 1.2], [0, 0, 2.5]],
  },
  // Overfed: the snack comes up and it will not have it. It sees it, frowns, shakes its head (eyes left, right) and
  // pushes it off with the claw; it huffs twice while the mushroom withers and sinks back. One loop of HARVEST.loop, like the harvest.
  refusing: {
    face: [['open', 0.5], ['downRight', 0.6], ['annoyed', 0.3], ['left', 0.15], ['right', 0.15], ['left', 0.15], ['right', 0.15], ['annoyed', 2.6], ['closed', 0.3], ['open', 1.1]],
    body: [[0, 0, 2.6], [0, 1, 0.3], [0, 0, 0.3], [0, 1, 0.3], [0, 0, 2.5]],
    armR: [[0, 0, 1.2], [1, -1, 0.3], [1, 0, 0.8], [0, 0, 3.7]],
  },
  // Cleaning up the rot at its left: eyes on it, squinting with effort, the left claw sweeping in three strokes with a
  // bob each, then a happy face at the clean floor. One loop of CLEAN_S.
  cleaning: {
    face: [['downLeft', 0.6], ['squint', 1.8], ['downLeft', 0.4], ['happy', 1.2], ['open', 1.0]],
    body: [[0, 0, 0.6], [0, 1, 0.3], [0, 0, 0.3], [0, 1, 0.3], [0, 0, 0.3], [0, 1, 0.3], [0, 0, 0.3], [0, 0, 0.4], [0, -1, 0.25], [0, 0, 1.95]],
    armL: [[0, 0, 0.6], [-1, 1, 0.3], [0, 0, 0.3], [-1, 1, 0.3], [0, 0, 0.3], [-1, 1, 0.3], [0, 0, 0.3], [0, 0, 2.6]],
  },
  // Flicking a bug: watching it crawl, a hop and a bonk on it at 1.3 (it flips over), then the right claw scoops it
  // up and out at 2.2, eyes after it as it flies.
  flicking: {
    face: [['downRight', 1.0], ['up', 0.3], ['squint', 0.2], ['downRight', 0.7], ['upRight', 0.8], ['happy', 1.2], ['open', 0.8]],
    body: [[0, 0, 1.0], [0, -1, 0.3], [0, 1, 0.15], [0, 0, 3.55]],
    armR: [[0, 0, 1.9], [0, 1, 0.3], [1, -2, 0.4], [0, 0, 2.4]],
  },
  // Blowing crumbs away: a look left and right, a big breath in, two puffs out both ways, arms wide.
  blowing: {
    face: [['left', 0.4], ['right', 0.4], ['up', 0.4], ['squint', 1.2], ['happy', 1.6], ['open', 1.0]],
    body: [[0, 0, 0.8], [0, -1, 0.4], [0, 1, 0.4], [0, -1, 0.3], [0, 1, 0.5], [0, 0, 2.6]],
    armL: [[0, 0, 0.8], [-1, -1, 0.4], [-1, 0, 1.2], [0, 0, 2.6]],
    armR: [[0, 0, 0.8], [1, -1, 0.4], [1, 0, 1.2], [0, 0, 2.6]],
  },
  // Tugging a knot down from the ceiling: eyes up at it, a jump to grab it with the right claw, a squat pulling it
  // taut till it snaps at 2.1, a blink, a look up at the loose end, pleased.
  tugging: {
    face: [['upRight', 0.8], ['squint', 1.3], ['closed', 0.3], ['up', 0.6], ['happy', 1.0], ['open', 1.0]],
    body: [[0, 0, 0.8], [0, -2, 0.3], [0, 0, 0.3], [0, 1, 0.7], [0, 0, 2.9]],
    armR: [[0, 0, 0.8], [1, -3, 0.3], [1, -2, 1.0], [0, 0, 2.9]],
  },
  // Stomping a puddle dry: three jumps landing at 0.9, 1.7 and 2.5, arms up each time, eyes on it, glad after.
  stomping: {
    face: [['downRight', 0.6], ['happy', 0.3], ['downRight', 0.5], ['happy', 0.3], ['downRight', 0.5], ['happy', 0.3], ['downRight', 0.6], ['happy', 1.4], ['open', 0.5]],
    body: [[0, 0, 0.6], [0, -2, 0.3], [0, 0, 0.5], [0, -2, 0.3], [0, 0, 0.5], [0, -2, 0.3], [0, 0, 2.5]],
    armL: [[0, 0, 0.6], [0, -1, 0.3], [0, 0, 0.5], [0, -1, 0.3], [0, 0, 0.5], [0, -1, 0.3], [0, 0, 2.5]],
    armR: [[0, 0, 0.6], [0, -1, 0.3], [0, 0, 0.5], [0, -1, 0.3], [0, 0, 0.5], [0, -1, 0.3], [0, 0, 2.5]],
  },
  // Brushing a cobweb off the screen's top-left corner: eyes up at it, the left claw reaching up in three strokes.
  brushing: {
    face: [['upLeft', 0.6], ['squint', 1.8], ['upLeft', 0.4], ['happy', 1.2], ['open', 1.0]],
    body: [[0, 0, 0.6], [0, -1, 0.3], [0, 0, 0.3], [0, -1, 0.3], [0, 0, 0.3], [0, -1, 0.3], [0, 0, 0.3], [0, 0, 0.4], [0, -1, 0.25], [0, 0, 1.95]],
    armL: [[0, 0, 0.6], [-1, -3, 0.3], [0, -2, 0.3], [-1, -3, 0.3], [0, -2, 0.3], [-1, -3, 0.3], [0, -2, 0.3], [0, 0, 2.6]],
  },

  // Writing: eyes on the quill, a pleased face at the end of a line, a little bounce.
  // The writing appears line by line on the scroll, then rolls up to clear the page; a pleased hop.
  editing: {
    face: [['right', 1.1], ['closed', 0.12], ['right', 1.98], ['happy', 0.8]],
    body: [[0, 0, 3.2], [0, -1, 0.3], [0, 0, 0.5]],
  },
  // Done, and waiting for the person: a happy face, the right claw waving high, a double hop now and then;
  // a speech bubble with a "!" above (drawn with the extras).
  ready: {
    face: [['happy', 1.6], ['open', 0.5], ['closed', 0.12], ['open', 0.4], ['happy', 1.43]],
    body: [[0, 0, 0.9], [0, -1, 0.25], [0, 0, 0.2], [0, -1, 0.25], [0, 0, 2.45]],
    armR: [[0, -3, 0.3], [0, -2, 0.3], [0, -3, 0.3], [0, -2, 0.3], [0, -3, 0.3], [0, -2, 0.3], [0, 0, 2.25]],
  },
  // At work: squinting with effort, the body (free arm and all) pushing down with each turn of the wrench.
  shell: {
    face: [['squint', 0.5], ['open', 0.5], ['squint', 0.5], ['open', 0.5], ['squint', 0.5], ['happy', 0.5]],
    body: [[0, 0, 0.5], [0, 1, 0.5]],
  },
  // Watering: eyes on the spot below the spout, a blink, a happy face as the little mushroom comes up.
  water: {
    face: [['downRight', 1.0], ['closed', 0.12], ['downRight', 0.68], ['happy', 0.6]],
    body: [[0, 0, 1.8], [0, -1, 0.3], [0, 0, 0.3]],
  },
  // Typing: eyes on the screen, the claws tapping in turn, a blink, a little hop when the output comes.
  typing: {
    face: [['down', 1.3], ['downLeft', 0.5], ['down', 1.0], ['closed', 0.12], ['down', 0.6], ['happy', 0.7]],
    body: [[0, 0, 2.6], [0, -1, 0.25], [0, 0, 1.37]],
    // The legs hop with it: left behind on the floor, a gap opened under the laptop.
    legsA: [[0, 2.6], [-1, 0.25], [0, 1.37]],
    legsB: [[0, 2.6], [-1, 0.25], [0, 1.37]],
    armL: [[0, -1, 0.18], [0, 0, 0.18]],
    armR: [[0, 0, 0.18], [0, -1, 0.18]],
  },
  // Tired (the 5-hour limit nearly used): heavy lids, long slow blinks, a yawn with a stretch now and then.
  tired: {
    face: [['heavy', 2.6], ['closed', 0.7], ['heavy', 1.8], ['closed', 1.3], ['heavy', 0.6], ['squint', 1.0], ['heavy', 2.0]],
    body: [[0, 0, 7.0], [0, -1, 1.0], [0, 0, 2.0]],
    legsA: [[0, 7.0], [-1, 1.0], [0, 2.0]],
    legsB: [[0, 7.0], [-1, 1.0], [0, 2.0]],
    armL: [[0, 0, 7.0], [0, -2, 1.0], [0, 0, 2.0]],
    armR: [[0, 0, 7.0], [0, -2, 1.0], [0, 0, 2.0]],
  },
  // Wilting (the 7-day limit nearly used): slumped a pixel, sad eyes, heavy and low, a slow blink.
  wilting: {
    face: [['sad', 3.0], ['closed', 0.6], ['sadHeavy', 2.4], ['down', 1.6], ['sad', 2.0], ['sadHeavy', 1.4]],
    body: [[0, 1, 11.0]],
    legsA: [[0, 11.0]],
  },
  // Turning a gear: eyes up on it, a blink, a small bob as it turns.
  gear: {
    face: [['upRight', 1.6], ['closed', 0.12], ['upRight', 1.2], ['happy', 0.6]],
    body: [[0, 0, 0.9], [0, 1, 0.3], [0, 0, 0.9], [0, 1, 0.3]],
  },
}

/**
 * The big crab in `pose`, its top-left at `x, y`, `u` units a pixel, painted by the colors of the
 * notes it has landed on, oldest first, place by place as the small crab is. With `loop` it moves to
 * `motion`'s pattern: its own body, eyes, arms and legs in whole pixels, the things it holds freely.
 */
export function bigCrab(x: number, y: number, u: number, pose: Pose, landed: string[], loop?: Clock, motion: Motion = 'calm', gaze?: FaceName, toolOut?: number, scratch?: number, inPlace = false, glow?: Glow, mood?: Mood): string {
  // Now and then at rest (`scratch` seconds ago) it lifts its cap and scratches the brain under it, eyes shut happy.
  const scratching = loop !== undefined && scratch !== undefined && scratch >= 0 && scratch < SCRATCH_S && (pose === 'idle' || pose === 'think')
  const colorsOf = (p: Palette): Record<string, string> => ({
    c: p.cap, d: shade(p.cap, -0.22), w: p.spot, g: p.gill, b: p.body, k: shade(p.body, 0.16), s: shade(p.body, -0.14),
    e: GROUND, l: startPalette().legs[0], p: CREAM, i: '#8d94a8', t: startPalette().gill, m: '#c3c9da', h: '#ffffff', q: CREAM,
    1: p.speck, 5: p.legs[0], 6: p.legs[1], 7: p.legs[2], 8: p.legs[3], a: p.armL, r: p.armR, A: p.armL, R: p.armR,
  })
  const colors = colorsOf(soaked(landed))
  // Wilting: the cap's colours dull toward a dry brown.
  if (mood?.wilting) for (const k of ['c', 'd', 'w']) colors[k] = mix(colors[k]!, '#7d6a5c', 0.45)
  const keys = Object.keys(colors)
  const palette = [GROUND, ...keys.map(k => colors[k]!)]
  const code = (ch: string) => keys.indexOf(ch) + 1
  const { solid, glass, under, side, face } = poseArt(pose)
  type Part = { ground: Bits; bits: Bits }
  // Which way each free arm goes: what the pose holds, or what the motion does with it. None where the art has it whole.
  const reachOf = (side: 'L' | 'R'): ReachName | undefined => {
    if (pose === 'used') return 'book'
    if (pose === 'inbox' || pose === 'look' || pose === 'water') return side === 'L' ? 'curl' : pose === 'look' ? 'lens' : pose === 'water' ? 'can' : 'letter'
    if (pose === 'laptop') return 'keys'
    if (pose === 'changes') return undefined
    if (HOLDS_UP.includes(pose) || pose === 'audit') return side === 'L' ? 'curl' : undefined
    if (scratching) return side === 'L' ? 'curl' : undefined
    if (pose === 'think') return side === 'L' ? 'cap' : 'chin'
    if (motion === 'wilting') return 'wilt'
    if (motion === 'cleaning') return side === 'L' ? 'sweep' : 'curl'
    if (motion === 'brushing') return side === 'L' ? 'up' : 'curl'
    if (motion === 'harvesting' || motion === 'refusing' || motion === 'flicking') return side === 'R' ? 'low' : 'curl'
    if (motion === 'tugging' || motion === 'ready') return side === 'R' ? 'up' : 'curl'
    return 'curl'
  }
  const part = (): Part => ({ ground: new Map(), bits: new Map() })
  const parts = { body: part(), held: part(), side: part(), grip: part(), reach: part() }
  const put = (to: Part, i: number, j: number, ch: string) => {
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) set(to.ground, i + dx, j + dy, 0)
    set(to.bits, i + 1, j + 1, code(ch))
  }
  solid.forEach((row, j) =>
    [...row].forEach((ch, i) => {
      if (ch === '.') return
      if (HELD.includes(ch)) {
        const to = side[j]![i] === 's' ? parts.side : parts.held
        // A glint moves with what is held but is light on it, not a thing of its own: no dark outline around it.
        if (ch === 'h') set(to.bits, i + 1, j + 1, code(ch))
        else put(to, i, j, ch)
        const below = under[j]![i]!
        // What is under it, kept for when it moves away; under a glint, without an outline either.
        if (below !== '.') {
          if (ch === 'h') set(parts.body.bits, i + 1, j + 1, code(below))
          else put(parts.body, i, j, below)
        }
      } else if (HOLDS_UP.includes(pose) && 'br'.includes(ch) && isReach(j, i)) put(j <= 11 ? parts.grip : parts.reach, i, j, ch)
      // The ends of its free arms: tentacles draw the whole arm (below).
      // Where one lies on the head, the head's own skin shows: left out, it was a hole.
      else if ('AR'.includes(ch) || (pose === 'used' && 'ar'.includes(ch))) {
        const skin = BIG_BASE[j - BIG_AT.row]?.[i - BIG_AT.col] ?? '.'
        if (skin !== '.') put(parts.body, i, j, skin)
      }
      else put(parts.body, i, j, ch)
    }),
  )
  // Each part's dark edge stops at the body, so no line runs between a leg or an arm and the body.
  const crabbed = [parts.body, parts.grip, parts.reach].flatMap(one => [...one.bits.keys()])
  for (const key of crabbed) for (const one of [parts.held, parts.side]) one.ground.delete(key)
  for (const key of parts.body.bits.keys()) for (const one of [parts.grip, parts.reach]) one.ground.delete(key)
  // The claw and the arm below it are one arm: no edge between them.
  for (const key of parts.grip.bits.keys()) parts.reach.ground.delete(key)
  for (const key of parts.reach.bits.keys()) parts.grip.ground.delete(key)
  // The arms it stands on: no dark edge of another arm or of a thing it holds cuts them.
  const standing = new Set(STAND.flatMap(one => [...tentacle(one.path).keys()]))
  // (The scroll keeps its edge: it stands right in front of them.)
  for (const key of standing) parts.held.ground.delete(key)
  // Nor does the body's edge cut the arms it stands on, which start under it.
  for (const key of [...parts.body.ground.keys()]) if (Math.floor(key / WIDE) > BIG_AT.row + BIG_BASE.length - 2) parts.body.ground.delete(key)
  // A colour just soaked up creeps over its part from the pixel nearest the ground, each ring of the old colour
  // fading out over the new one so it seeps into the skin, then a soft glow swells and fades: you see a leg or the cap catch.
  const infect = (() => {
    if (!glow || !loop || glow.history.length < 2) return (_: Part) => ''
    const RINGS = 5
    const CREEP = 1400
    const FADE = 1300
    // Each colour fades in from when it was soaked up. A place painted twice gets both, the older on top, so
    // it shows the first colour till the first landing, the second till the second, then the last.
    const looks = glow.history.map(one => colorsOf(soaked(one.landed)))
    const fresh = new Map<number, { old: string; start: number }[]>()
    for (const k of keys) {
      const changes: { old: string; start: number }[] = []
      for (let j = looks.length - 1; j > 0; j--) if (looks[j]![k] !== looks[j - 1]![k]) changes.push({ old: looks[j - 1]![k]!, start: glow.history[j]!.t })
      if (changes.length) fresh.set(code(k), changes)
    }
    if (!fresh.size) return (_: Part) => ''
    const all = Object.values(parts).flatMap(one => [...one.bits].filter(([, c]) => fresh.has(c)))
    // One seed per colour: its lowest pixel; the rings run out from there.
    const seeds = new Map<number, [number, number, number]>()
    for (const [key, c] of all) {
      const [i, j] = [key % 4096, Math.floor(key / 4096)]
      const seed = seeds.get(c)
      if (!seed || j > seed[1]) seeds.set(c, [i, j, 0])
    }
    for (const [key, c] of all) {
      const seed = seeds.get(c)!
      seed[2] = Math.max(seed[2], Math.hypot(key % 4096 - seed[0], Math.floor(key / 4096) - seed[1]))
    }
    const at = (ms: number) => Math.min(1, Math.max(0, ms / glow.total)).toFixed(4)
    const dur = `dur="${r1(glow.total / 1000)}s" fill="freeze"`
    // A smooth animation's times must run from 0 to exactly 1, or the browser drops it: hold the last value to the end.
    const smooth = (raw: [number, number][]) => {
      // Begun before this drawing (a landing a moment ago): start from where it has got to by now.
      const k0 = raw.findIndex(([ms]) => ms > 0)
      const points: [number, number][] =
        k0 > 0
          ? [[0, (() => { const [a, b] = [raw[k0 - 1]!, raw[k0]!]; return Number((a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0] || 1)).toFixed(3)) })()], ...raw.slice(k0)]
          : k0 < 0 ? [[0, raw[raw.length - 1]![1]]] : raw
      const all = [...points.map(([ms, v]) => [Number(at(ms)), v] as [number, number]), [1, points[points.length - 1]![1]] as [number, number]]
      const kept = all.filter((one, k) => k === 0 || one[0] > all[k - 1]![0] || k === all.length - 1).filter((one, k, list) => k === list.length - 1 || one[0] < list[k + 1]![0] || k === 0)
      return `values="${kept.map(one => one[1]).join(';')}" keyTimes="${kept.map(one => one[0].toFixed(4)).join(';')}"`
    }
    return (one: Part) => {
      let out = ''
      for (const [c, changes] of fresh) for (const { old, start } of changes) {
        const mine = [...one.bits].filter(([, cc]) => cc === c)
        if (!mine.length) continue
        const oldPalette: string[] = []
        oldPalette[c] = old
        const seed = seeds.get(c)!
        for (let ring = 0; ring < RINGS; ring++) {
          const bits: Bits = new Map()
          for (const [key] of mine) {
            const d = Math.hypot(key % 4096 - seed[0], Math.floor(key / 4096) - seed[1]) / (seed[2] || 1)
            if (Math.min(RINGS - 1, Math.floor(d * RINGS)) === ring) bits.set(key, c)
          }
          const from = start + (ring * CREEP) / RINGS
          if (bits.size) out += `<g><animate attributeName="opacity" ${smooth([[Math.min(-1, from - 1), 1], [from, 1], [from + FADE, 0]])} ${dur}/>${paint(bits, oldPalette, x - u, y - u, u)}</g>`
        }
        const lit: Bits = new Map(mine.map(([key]) => [key, 0]))
        const f = start + CREEP + FADE - 500
        out += `<g opacity="0"><animate attributeName="opacity" ${smooth([[Math.min(-1, f - 1), 0], [f, 0], [f + 400, 0.5], [f + 1000, 0]])} ${dur}/>${paint(lit, ['#fff6e0'], x - u, y - u, u)}</g>`
      }
      return out
    }
  })()
  const draw = (one: Part) => (one.bits.size ? paint(new Map([...one.ground, ...one.bits]), palette, x - u, y - u, u) + infect(one) : '')
  // Without its dark edge: a tool on its way out crosses the body, and an edge there draws a ring over the face.
  const bare = (one: Part) => (one.bits.size ? paint(new Map(one.bits), palette, x - u, y - u, u) : '')
  const script = SCRIPTS[scratching && motion === 'strolling' ? 'calm' : motion]
  const ease = '.45 0 .55 1'

  // Whole-pixel steps, frame by frame, all starting together so they keep in step.
  const steps = (frames: [string, number][]) => {
    if (!loop || frames.length < 2) return ''
    const total = frames.reduce((sum, f) => sum + f[1], 0)
    let at = 0
    const times = frames.map(f => ((at += f[1]) - f[1]) / total)
    return `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="${frames.map(f => f[0]).join(';')}" keyTimes="${times.map(t => t.toFixed(4)).join(';')}" ${loop(Math.round(total * 100) / 100)}/>`
  }
  const px = (dx: number, dy: number) => `${r1(dx * u)} ${r1(dy * u)}`
  const xy = (list?: [number, number, number][]) => steps((list ?? []).map(f => [px(f[0], f[1]), f[2]]))
  const yOnly = (list?: [number, number][]) => steps((list ?? []).map(f => [px(0, f[0]), f[1]]))
  const xOnly = (list?: [number, number][]) => steps((list ?? []).map(f => [px(f[0], 0), f[1]]))

  // The eyes: one face at a time, each shown for its turn.
  // Tired at work: every look goes heavy, its top row gone, as if the lids hang half down; a smile or a look up is
  // too bright for it and stays plain heavy. Wilting at work: every look goes sad.
  const droops = (mood?.tired || mood?.wilting) && motion !== 'tired' && motion !== 'wilting'
  // Wilting at work: sad, each eye's top row kept only at its inner corner, as under a worried brow.
  const sadOf = (name: FaceName): { l: Px; r: Px } => {
    const one = FACES[name === 'happy' || name === 'squint' || name === 'heavy' ? 'open' : name]!
    const top = (px: Px) => Math.min(...px.map(([, r]) => r))
    const inner = (px: Px, side: 1 | -1) => side * Math.max(...px.map(([c]) => side * c))
    const keep = (px: Px, side: 1 | -1) => px.filter(([c, r]) => r > top(px) || c === inner(px, side))
    return { l: keep(one.l, 1), r: keep(one.r, -1) }
  }
  const heavyOf = (name: FaceName): { l: Px; r: Px } => {
    if (!droops || name === 'closed' || name === 'chew' || name.startsWith('sad')) return FACES[name]!
    if (mood?.wilting) return sadOf(name)
    if (name === 'heavy') return FACES[name]!
    if (name === 'happy' || name === 'squint' || name.startsWith('up')) return FACES.heavy!
    const top = (px: Px) => Math.min(...px.map(([, r]) => r))
    const one = FACES[name]!
    return { l: one.l.filter(([, r]) => r > top(one.l)), r: one.r.filter(([, r]) => r > top(one.r)) }
  }
  const eyes = (name: FaceName): string => {
    const bits: Bits = new Map()
    const shape = heavyOf(name)
    for (const [c, r] of shape.l) set(bits, face.left + c + 1, face.row + r + 1, 0)
    for (const [c, r] of shape.r) set(bits, face.right + c + 1, face.row + r + 1, 0)
    if (!droops) for (const [px0, left] of [[shape.l, face.left], [shape.r, face.right]] as const) glint(bits, px0, left, face.row)
    return paint(bits, [GROUND, '#ffffff'], x - u, y - u, u)
  }
  const faces = (() => {
    // Looking at something: the eyes stay on it.
    const look = scratching ? 'happy' : gaze
    const frames = look ? [[look, 1] as [FaceName, number]] : loop ? script.face : [[motion === 'ready' ? 'happy' : 'open', 1] as [FaceName, number]]
    const names = [...new Set(frames.map(f => f[0]))]
    if (names.length === 1) return eyes(names[0]!)
    const total = frames.reduce((sum, f) => sum + f[1], 0)
    let at = 0
    const times = frames.map(f => ((at += f[1]) - f[1]) / total)
    return names
      .map(
        name =>
          `<g opacity="${frames[0]![0] === name ? 1 : 0}"><animate attributeName="opacity" calcMode="discrete" values="${frames.map(f => (f[0] === name ? 1 : 0)).join(';')}" keyTimes="${times.map(t => t.toFixed(4)).join(';')}" ${loop!(Math.round(total * 100) / 100)}/>${eyes(name)}</g>`,
      )
      .join('')
  })()

  // What it holds moves freely, on its own beat.
  const move = (type: string, values: string, seconds: number) =>
    loop
      ? `<animateTransform attributeName="transform" type="${type}" calcMode="spline" keyTimes="${values
          .split(';')
          .map((_, k, all) => (k / (all.length - 1)).toFixed(3))
          .join(';')}" keySplines="${values
          .split(';')
          .slice(1)
          .map(() => ease)
          .join(';')}" values="${values}" ${loop(seconds)}/>`
      : ''
  const at = (col: number, row: number) => `${r1(x + col * u)} ${r1(y + row * u)}`
  const sway = (lift: number, seconds: number, offset = 0) =>
    loop
      ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keyTimes="0;.5;1" keySplines="${ease};${ease}" values="0 0;0 ${r1(-lift)};0 0" ${loop(seconds, offset)}/>`
      : ''
  const d = r1(u * 0.5)
  // Watering is told once, timed from when the can came out (`toolOut` seconds ago): once it is in place, the can
  // tips, the drops fall and the little mushroom grows; then it stays, alive. Without that time: already grown.
  const watered = pose === 'water' && loop && toolOut !== undefined ? 0.55 * TOOL_OUT_S - toolOut : undefined
  const once = (seconds: number, after = 0) => `begin="${((watered ?? 0) + after).toFixed(2)}s" dur="${seconds}s" fill="freeze"`
  const heldMove =
    motion === 'reading'
      ? move('translate', `0 0;0 ${r1(u * 0.25)};0 0;0 ${r1(-u * 0.2)};0 0`, 1.6)
      : motion === 'searching'
        ? move('translate', `0 0;${d} ${r1(-u * 0.3)};0 0;-${d} ${r1(u * 0.3)};0 0`, 1.3)
        : motion === 'editing'
          ? move('translate', `0 0;${r1(u * 0.4)} ${r1(-u * 0.4)};${r1(-u * 0.2)} 0;${r1(u * 0.5)} ${r1(u * 0.2)};0 0`, 0.7)
          : motion === 'shell'
            ? move('rotate', `0 ${at(26.5, 10.5)};-14 ${at(26.5, 10.5)};0 ${at(26.5, 10.5)};10 ${at(26.5, 10.5)};0 ${at(26.5, 10.5)}`, 1)
            : motion === 'water'
              ? (watered !== undefined && -watered < WATER_S ? `<animateTransform attributeName="transform" type="rotate" calcMode="spline" keyTimes="0;.25;.5;.75;1" keySplines="${ease};${ease};${ease};${ease}" values="${[0, 0, 22, 22, 0].map(a => `${a} ${at(25, 12)}`).join(';')}" ${once(WATER_S)}/>` : '')
              : motion === 'typing' || motion === 'gear'
                ? ''
            : sway(u * 0.3, 2.8, 2.2)
  const sideMove = sway(u * 0.25, 2.4, 1.1)

  // Extras around it, free to glide: bubbles while thinking, a page turning while reading.
  let around = ''
  let behindCrab = ''
  let sprouts = ''
  if (loop && motion === 'thinking') {
    const T = 4.8
    // Pops in at `on` seconds and stays till `off` (or fades out at the end).
    const shown = (on: number, off = T) => {
      const [a, b] = [on / T, Math.min(off, T * 0.92) / T]
      return off >= T
        ? `values="0;0;1;1;0" keyTimes="0;${a.toFixed(3)};${(a + 0.005).toFixed(3)};${b.toFixed(3)};1"`
        : `values="0;0;1;1;0;0" keyTimes="0;${a.toFixed(3)};${(a + 0.005).toFixed(3)};${b.toFixed(3)};${(b + 0.005).toFixed(3)};1"`
    }
    const pixels = (cells: [number, number][], color: string, when: string) => {
      const bits: Bits = new Map()
      for (const [c, r] of cells) set(bits, c + 1, r + 2, 0)
      return `<g opacity="0"><animate attributeName="opacity" ${when} ${loop(T)}/>${paint(bits, [color], x - u, y - 2 * u, u)}</g>`
    }
    const cloud: [number, number][] = []
    ;['.ppppppp.', 'ppppppppp', 'ppppppppp', 'ppppppppp', 'ppppppppp', '.ppppppp.'].forEach((row, r) =>
      [...row].forEach((ch, c) => ch === 'p' && cloud.push([22 + c, r - 2])),
    )
    around =
      pixels([[26, 7]], CREAM, shown(0)) +
      pixels([[25, 5]], CREAM, shown(0.3)) +
      pixels(cloud, CREAM, shown(0.6)) +
      [1.0, 1.5, 2.0].map((on, k) => pixels([[24 + k * 2, 1]], GROUND, shown(on, 3.0))).join('') +
      pixels([[26, -1], [26, 0], [26, 2]], GROUND, shown(3.0))
  }
  if (pose === 'water') {
    // Tipped, the can lets three drops fall from its spout, smooth and quickening, and fade where they land. There the
    // mycelium wakes: the overgrowth (smooth, played once, never looped) spreads from that spot. In its pocket the
    // pocket draws it across the whole screen; here it fills the crab's own canvas.
    const since = watered !== undefined ? -watered : undefined
    const T = WATER_S
    const growing = watered !== undefined && since! < T
    const drops = growing
      ? [0.45, 0.53, 0.61]
          .map(a => {
            const k = (v: number) => Math.min(1, v).toFixed(3)
            return `<circle cx="${r1(x + 30.5 * u)}" cy="${r1(y + 14.6 * u)}" r="${r1(u * 0.38)}" fill="#8fd3ff" opacity="0">` +
              `<animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${k(a)};${k(a + 0.01)};${k(a + 0.12)};${k(a + 0.15)};1" ${once(T)}/>` +
              `<animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines="0 0 1 1;.55 0 1 .45;0 0 1 1" values="0 0;0 0;0 ${r1(8 * u)};0 ${r1(8 * u)}" keyTimes="0;${k(a)};${k(a + 0.15)};1" ${once(T)}/></circle>`
          })
          .join('')
      : ''
    around += drops
    if (!inPlace) ({ back: behindCrab, front: sprouts } = overgrowth({ x: x - u, y: y - u, w: (BIG_SIZE.cols + 2) * u, h: (BIG_SIZE.rows + 2) * u }, x + 30.5 * u, y + BIG_SIZE.rows * u, u, since, loop !== undefined, 0.4))
  }
  if (motion === 'ready') {
    // A speech bubble up at the right with a "!", its tail toward the cap; it pops a little with each hop.
    const bits: Bits = new Map()
    ;['.ppppp.', 'ppppppp', 'ppppppp', 'ppppppp', 'ppppppp', 'ppppppp', '.ppppp.', '.pp....', 'p......'].forEach((row, r) =>
      [...row].forEach((ch, c) => ch === 'p' && set(bits, 22 + c + 1, r + 1, 1)),
    )
    for (const r of [1, 2, 3, 5]) set(bits, 25 + 1, r + 1, 0)
    const pop = loop
      ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines="0 0 1 1;.3 0 .5 1;.5 0 .7 1;.3 0 .5 1;.5 0 .7 1;0 0 1 1" values="0 0;0 0;0 ${r1(-u)};0 0;0 ${r1(-u)};0 0;0 0" keyTimes="0;.21;.27;.33;.39;.45;1" ${loop(4.05)}/>`
      : ''
    // Its top rows stand above the crab's canvas, as the thinking bubble's do.
    around += `<g>${pop}${paint(bits, [GROUND, CREAM], x - u, y - 6 * u, u)}</g>`
  }
  // The moods' extras, in pixels that move smoothly: z's drifting up when tired, spores when wilting, snow falling
  // while the cache cools.
  // The falling snow: its own layer, so it falls on whatever the pal does.
  let weather = ''
  if (loop && mood) {
    const dot = (cx: number, cy: number, size: number, color: string, anim: string) =>
      `<rect x="${r1(cx)}" y="${r1(cy)}" width="${r1(size)}" height="${r1(size)}" fill="${color}" opacity="0" shape-rendering="crispEdges">${anim}</rect>`
    const drift = (dx: number, dy: number, dur: number, at: number, spline = '.2 .6 .4 1') =>
      `<animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines="${spline}" values="0 0;${r1(dx)} ${r1(dy)}" begin="${r1(-at)}s" dur="${dur}s" repeatCount="indefinite"/>` +
      `<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.15;.7;1" begin="${r1(-at)}s" dur="${dur}s" repeatCount="indefinite"/>`
    if (mood.tired) {
      // Three z's, each its own little pixel letter, rising from above the cap to the right and fading; at work,
      // just one now and then.
      const z = ['zzzz', '..z.', '.z..', 'zzzz']
      const h = u / 2
      around += (motion === 'tired' ? [0, 1.4, 2.8] : [0])
        .map((at, k) => {
          const bits: Bits = new Map()
          z.forEach((row, r) => [...row].forEach((ch, c) => ch === 'z' && set(bits, c, r, 0)))
          const body = paint(bits, [CREAM], x + 22 * u, y + 5 * u, h)
          return `<g opacity="0">${drift(2.5 * u, -4.5 * u, motion === 'tired' ? 4.2 : 9, at, motion === 'tired' ? undefined : '.2 .6 .4 1')}${body}</g>`
        })
        .join('')
    }
    if (mood.wilting && motion !== 'wilting') {
      // At work: one spore drifting off the cap now and then.
      around += `<g>${dot(x + 15 * u, y + 1.5 * u, u / 2, '#e6d3a8', drift(-2 * u, -6 * u, 8, 0))}</g>`
    }
    if (motion === 'wilting') {
      // Spores: one drifts off the cap now and then, and every few seconds a little puff of them.
      const spore = '#e6d3a8'
      const h = u / 2
      const lone = [0, 2.1, 4.3].map((at, k) => {
        const cx = x + (9 + k * 6) * u
        return `<g>${dot(cx, y + 1.5 * u, h, spore, drift((k - 1) * 2 * u, -6 * u, 6.3, at))}</g>`
      })
      // The puff: a ragged cloud of spores bursting from across the cap, each its own size, shade, way and pace,
      // wobbling as it drifts and thins; a few big pale motes hang in it like smoke.
      const PUFF_S = 5
      const shades = [spore, '#f2e6c8', '#cdb88e', '#e6d3a8']
      const puff = Array.from({ length: 20 }, (_, k) => {
        const rnd = (salt: number) => noise(k * 7.31 + salt)
        const cloud = k >= 16
        const size = cloud ? u * (1.2 + rnd(1) * 0.6) : [u / 4, u / 2, u / 2, (3 * u) / 4][Math.floor(rnd(1) * 4)]!
        const from = x + (11 + rnd(2) * 10) * u
        const a = -Math.PI * (0.08 + rnd(3) * 0.84)
        const far = (cloud ? 2.5 : 3 + rnd(4) * 5) * u
        const [ex, ey] = [Math.cos(a) * far, Math.sin(a) * far * 0.8 - rnd(5) * 2 * u]
        const wob = (rnd(6) - 0.5) * 2 * u
        const t0 = 0.6 + rnd(7) * 0.08
        const t1 = Math.min(0.9, t0 + 0.06 + rnd(8) * 0.06)
        const t2 = Math.min(0.97, t1 + 0.1 + rnd(9) * 0.1)
        const keys = `0;${t0.toFixed(3)};${t1.toFixed(3)};${t2.toFixed(3)};1`
        const path = `0 0;0 0;${r1(ex * 0.55 + wob)} ${r1(ey * 0.6)};${r1(ex * 0.85 - wob / 2)} ${r1(ey * 0.9)};${r1(ex + wob / 3)} ${r1(ey - u)}`
        const peak = cloud ? 0.3 : 0.75 + rnd(10) * 0.25
        return dot(from, y + (1.5 + rnd(11)) * u, size, cloud ? '#efe6d6' : shades[k % 4]!,
          `<animateTransform attributeName="transform" type="translate" calcMode="spline" keyTimes="${keys}" keySplines="0 0 1 1;.1 .7 .3 1;.3 0 .7 1;.3 0 .7 1" values="${path}" dur="${PUFF_S}s" repeatCount="indefinite"/>` +
          `<animate attributeName="opacity" values="0;0;${peak};${r1(peak * 0.6)};0" keyTimes="${keys}" dur="${PUFF_S}s" repeatCount="indefinite"/>`)
      })
      around += lone.join('') + puff.join('')
    }
    if (mood.chill === 'cooling') {
      // Snow, thicker in the last five minutes: half-pixel flakes falling with a little sway, gone at the floor.
      const many = (mood.chillLeft ?? 0) <= 5 * 60_000 ? 18 : 10
      weather += Array.from({ length: many }, (_, k) => {
        const cx = x + (noise(k * 3.7 + 1) * (BIG_SIZE.cols + 4) - 2) * u
        const dur = 4.5 + 2.5 * noise(k * 5.3)
        const fall = (BIG_SIZE.rows + 2) * u
        return dot(cx, y - 2 * u, u / 2, '#f4f8ff',
          `<animateTransform attributeName="transform" type="translate" calcMode="spline" keyTimes="0;.33;.66;1" keySplines=".4 0 .6 1;.4 0 .6 1;.4 0 .6 1" values="0 0;${r1(u * 0.6)} ${r1(fall / 3)};${r1(-u * 0.4)} ${r1((fall * 2) / 3)};${r1(u * 0.3)} ${r1(fall)}" begin="${r1(-dur * noise(k * 9.1))}s" dur="${r1(dur)}s" repeatCount="indefinite"/>` +
          `<animate attributeName="opacity" values="0;.95;.95;0" keyTimes="0;.08;.85;1" begin="${r1(-dur * noise(k * 9.1))}s" dur="${r1(dur)}s" repeatCount="indefinite"/>`)
      }).join('')
    }
  }
  let page = ''
  if (loop && motion === 'reading' && pose === 'used') {
    // The right-hand page lifts and folds over to the left, once a cycle.
    const spine = x + 16 * u
    page =
      `<g transform="translate(${r1(spine)} 0)"><g opacity="0"><animate attributeName="opacity" calcMode="discrete" values="0;1;0" keyTimes="0;.82;.97" ${loop(3.2)}/>` +
      `<g><animateTransform attributeName="transform" type="scale" calcMode="spline" keyTimes="0;.82;.97;1" keySplines="0 0 1 1;${ease};0 0 1 1" values="1 1;1 1;-1 1;-1 1" ${loop(3.2)}/>` +
      `<rect x="0" y="${r1(y + 14 * u)}" width="${r1(6 * u)}" height="${r1(4 * u)}" fill="${CREAM}"/>` +
      `<rect x="${r1(u)}" y="${r1(y + 15 * u)}" width="${r1(4 * u)}" height="${r1(u)}" fill="#8d94a8"/>` +
      `<rect x="${r1(u)}" y="${r1(y + 17 * u)}" width="${r1(4 * u)}" height="${r1(u)}" fill="#8d94a8"/></g></g></g>`
  }

  let writing = ''
  if (motion === 'editing' && pose === 'changes') {
    // Four lines, a pixel at a time, then the page rolls up and away. Still: the written page.
    const T = 4
    const lines = [[13, 3], [15, 4], [17, 3], [19, 2]] as const
    const ink = lines
      .flatMap(([row, length], k) =>
        Array.from({ length }, (_, m) => {
          const on = (k * 0.8 + (m + 1) * (0.8 / (length + 1))) / T
          const show = loop ? `<animate attributeName="opacity" calcMode="discrete" values="0;1" keyTimes="0;${on.toFixed(3)}" ${loop(T)}/>` : ''
          return `<rect x="${r1(x + (2 + m) * u)}" y="${r1(y + row * u)}" width="${r1(u)}" height="${r1(u)}" fill="#8d94a8" opacity="${loop ? 0 : 1}">${show}</rect>`
        }),
      )
      .join('')
    const roll = loop
      ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keyTimes="0;.8;1" keySplines="0 0 1 1;${ease}" values="0 0;0 0;0 ${r1(-9 * u)}" ${loop(T)}/>`
      : ''
    const id = `paper${++lensCount}`
    writing = `<clipPath id="${id}"><rect x="${r1(x + u)}" y="${r1(y + 12 * u)}" width="${r1(5 * u)}" height="${r1(9 * u)}"/></clipPath><g clip-path="url(#${id})"><g>${roll}${ink}</g></g>`
  }
  // The laptop's screen light on the funguy's front, just over the lid: a green glow that flickers as it types.
  let screen = ''
  if (pose === 'laptop') {
    // The screen's light on the face: what is on the screen, mirrored there as pixel lines of "text" (words a few
    // pixels long, gaps between), under the eyes, scrolling up smoothly as it reads down the page and fading out as they rise.
    const id = `screen${++lensCount}`
    const PAGE = 8
    const words = (seed: number) => {
      let col = 11 + Math.floor(noise(seed) * 2)
      const out: [number, number][] = []
      while (col < 20) {
        const len = 1 + Math.floor(noise(seed + col * 1.7) * 3)
        out.push([col, Math.min(len, 20 - col)])
        col += len + 1
      }
      return out
    }
    // A page of lines, nearly every row a line, some short; drawn twice, one under the other, so the scroll repeats seamlessly.
    let page = ''
    for (let r = 0; r < PAGE; r++) {
      if (noise(40 + r) < 0.2) continue
      const line = words(60 + r * 9).slice(0, noise(70 + r) < 0.3 ? 2 : 9)
      const shade = (0.6 + 0.35 * noise(80 + r)).toFixed(2)
      for (const [col, len] of line)
        for (const copy of [0, PAGE])
          page += `<rect x="${r1(x + col * u)}" y="${r1(y + (13 + r + copy) * u)}" width="${r1(len * u)}" height="${r1(u)}" fill-opacity="${shade}"/>`
    }
    const scroll = loop ? `<animateTransform attributeName="transform" type="translate" values="0 0;0 ${r1(-PAGE * u)}" ${loop(4.8)}/>` : ''
    screen =
      `<defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff"/></linearGradient>` +
      `<mask id="${id}" maskUnits="userSpaceOnUse" x="${r1(x + 10 * u)}" y="${r1(y + 14 * u)}" width="${r1(11 * u)}" height="${r1(2 * u)}"><rect x="${r1(x + 10 * u)}" y="${r1(y + 14 * u)}" width="${r1(11 * u)}" height="${r1(2 * u)}" fill="url(#${id}g)"/></mask></defs>` +
      `<g mask="url(#${id})" fill="#a6ec6c" shape-rendering="crispEdges"><g>${scroll}${page}</g></g>`
  }
  // The gear: drawn in its pixels, but turned smoothly round its axle, a turn every four seconds: only the funguy
  // itself moves in whole pixels.
  let cog = ''
  if (pose === 'gear') {
    const one = part()
    ;['...m...', '.mmmmm.', '.mmimm.', 'mmiiimm', '.mmimm.', '.mmmmm.', '...m...'].forEach((line, j) => [...line].forEach((ch, i) => ch !== '.' && put(one, 23 + i, 2 + j, ch)))
    const turn = loop ? `<animateTransform attributeName="transform" type="rotate" values="0 ${at(26.5, 5.5)};360 ${at(26.5, 5.5)}" ${loop(4)}/>` : ''
    cog = `<g>${turn}${draw(one)}</g>`
  }
  // A tool just picked: the cap tears up off the body, showing the mushroom's insides (gill ribs under the cap,
  // pink flesh, a dark wet hollow, strands still stretched between, a drip or two), the tool comes up out of the
  // hollow and the cap drops back shut. Played once, timed from when the tool was picked (`toolOut` seconds ago),
  // so a redraw does not play it again.
  let gore = ''
  let lid = ''
  let pull = ''
  let fetch = ''
  let settled = ''
  let scratchArm = ''
  if ((loop && toolOut !== undefined && toolOut < TOOL_OUT_S && TAKES_OUT.includes(pose)) || scratching) {
    // The scroll is held at the left: for it the lid hinges on the right and opens on the left.
    const isLeft = pose === 'changes' && !scratching
    const once = scratching
      ? `begin="-${scratch!.toFixed(2)}s" dur="${SCRATCH_S}s" fill="freeze"`
      : `begin="-${toolOut!.toFixed(2)}s" dur="${TOOL_OUT_S}s" fill="freeze"`
    const UP = scratching ? 7 : 5 // a scratch opens it a little wider, so the brain shows
    const isCap = (j: number, i: number) => j >= 4 && j <= 9 && 'cdw'.includes(solid[j]?.[i] ?? '.')
    // The insides, in the room the cap leaves: 1 flesh, 2 deep, 3 hollow, 4 wet shine, 5 strand, 6 gill rib.
    const FLESH = ['#ec9f86', '#b8402f', '#6b1d16', '#ffe6d8', '#f8dccb', '#c97a68']
    const inside: Bits = new Map()
    const cols = solid.map((row, j) => [...row].map((_, i) => i).filter(i => isCap(j, i)))
    // Torn, not cut, drawn by hand across the cap's width: ribs and flesh hanging from the underside, a dark red
    // hollow crossed by pale strands (one snapped), the body's ragged top shining wet in spots.
    const GORE = [
      '1611611161161116111',
      '1615116151161511161',
      '2353335133353315332',
      '2353335333353335332',
      '1121141121112114121',
    ]
    // A scratch shows the same insides: that is the brain it scratches.
    const across = cols[9] ?? []
    const l = Math.min(...across)
    // Only under the closed cap: at its rounded corners a pixel of the insides would show beside the hinge.
    GORE.forEach((line, k) =>
      [...(isLeft ? [...line].reverse().join('') : line)].forEach((ch, i) => {
        const j = 10 - GORE.length + k
        if (isCap(j, l + i) || solid[j]?.[l + i] === 'b' || j >= 9) set(inside, l + i + 1, j + 1, Number(ch))
      }),
    )
    // A vault lid, hinged at the cap's left edge: each column lifts by its distance from the hinge, in whole
    // pixels, so it tilts open on the side the tool comes out, a stage at a time.
    const [hinge, far] = [Math.min(...across), Math.max(...across)]
    const tilted = (open: number) => {
      const lid = part()
      solid.forEach((row, j) =>
        [...row].forEach((ch, i) => isCap(j, i) && put(lid, i, j - Math.round((open * (isLeft ? far - i : i - hinge)) / (far - hinge)), ch)),
      )
      // Its dark edge stops at the gills: over them it was a black band across the body.
      for (const key of parts.body.bits.keys()) if (Math.floor(key / WIDE) > 10) lid.ground.delete(key)
      return draw(lid)
    }
    const stage = (open: number, on: string[]) =>
      `<g opacity="${on[0]}"><animate attributeName="opacity" calcMode="discrete" values="${on.join(';')}" keyTimes="0;.04;.08;.7;.74" ${once}/>${tilted(open)}</g>`
    const drips = (isLeft ? [9, 13] : [17, 21])
      .map(
        (i, k) =>
          `<rect x="${r1(x + i * u)}" y="${r1(y + 6 * u)}" width="${r1(u)}" height="${r1(u)}" fill="${FLESH[0]}" opacity="0">` +
          `<animate attributeName="opacity" calcMode="discrete" values="0;1;0" keyTimes="0;${(0.2 + k * 0.08).toFixed(2)};.7" ${once}/>` +
          `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="0 0;0 ${r1(u)};0 ${r1(2 * u)}" keyTimes="0;${(0.35 + k * 0.08).toFixed(2)};${(0.5 + k * 0.08).toFixed(2)}" ${once}/></rect>`,
      )
      .join('')
    const gone = `<animate attributeName="opacity" calcMode="discrete" values="1;0" keyTimes="0;.8" ${once}/>`
    gore = `<g>${gone}${paint(inside, [GROUND, ...FLESH], x - u, y - u, u)}${scratching ? '' : drips}</g>`
    // Ajar, half open, wide open, half shut again, ajar; then it closes (the drawing under shows the cap at rest).
    lid = `<g>${gone}${stage(1, ['1', '0', '0', '0', '1'])}${stage(3, ['0', '1', '0', '1', '0'])}${stage(UP, ['0', '0', '1', '0', '0'])}</g>`
    if (scratching) {
      // The free right arm stretches up from its nub along the body's side, in under the lid, and scratches: the claw
      // goes back and forth a pixel while the eyes are shut happy; then it comes down and the lid shuts.
      const reachUp = part()
for (const [key, f] of tentacle([[20.5, 16], [25, 16], [26.6, 12], [25.4, 8.4], [21.6, 8]])) put(reachUp, (key % WIDE) - 1, Math.floor(key / WIDE) - 1, f > 0.45 ? 'r' : 'b')
      for (const key of parts.body.bits.keys()) reachUp.ground.delete(key)
      const rub = `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="0 0;${px(-1, 0)};0 0;${px(-1, 0)};0 0;${px(-1, 0)};0 0;${px(-1, 0)};0 0" keyTimes="0;.18;.26;.34;.42;.5;.58;.66;.74" ${once}/>`
      scratchArm = `<g opacity="0"><animate attributeName="opacity" calcMode="discrete" values="0;1;0" keyTimes="0;.08;.78" ${once}/>${rub}${draw(reachUp)}</g>`
    }
  }
  if (!scratching && loop && toolOut !== undefined && toolOut < TOOL_OUT_S && TAKES_OUT.includes(pose)) {
    const once = `begin="-${toolOut.toFixed(2)}s" dur="${TOOL_OUT_S}s" fill="freeze"`
    // The claw goes in under the lid, into the hollow, and pulls the tool out: the arm, claw and tool move as one,
    // drawn over the insides and under the lid. The laptop pops out of the cap and drops into the waiting claws.
    // The laptop starts inside the cap's open side, half under the lid, and comes down and across into the claws.
    // The book and the lens come out of it the same way; the scroll out of the left side, down to the left.
    const isLaptop = ['laptop', 'used', 'look', 'changes'].includes(pose)
    const path =
      pose === 'changes' ? [[5, -7], [5, -7], [5, -7], [3, -5], [1, -2], [0, 0]]
      : pose === 'look' ? [[3, -6], [3, -6], [3, -6], [2, -4], [1, -2], [0, 0]]
      : isLaptop ? [[3, -9], [3, -9], [3, -9], [2, -6], [1, -3], [0, 0]]
      : [[-1, -1], [-2, -3], [-2, -3], [-1, -2], [0, -1], [0, 0]]
    const times = '0;.08;.22;.32;.42;.52'
    pull = `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="${path.map(([dx, dy]) => px(dx!, dy!)).join(';')}" keyTimes="${times}" ${once}/>`
    // The tool is in the hollow till the claw has it; the laptop shows as soon as the cap is wide open.
    fetch = `<animate attributeName="opacity" calcMode="discrete" values="0;1" keyTimes="0;${isLaptop ? '.1' : '.3'}" ${once}/>`
    // Held still while it comes out, as the gear is; its own motion (a swing, a crank) starts once it is in place.
    settled = once
  }
  const panes: Bits = new Map()
  glass.forEach((row, j) => [...row].forEach((ch, i) => ch === 'o' && set(panes, i + 1, j + 1, 0)))
  const tint = panes.size ? paint(panes, ['#bfe6ff'], x - u, y - u, u, [0.22]) : ''
  // Its own dark edge lies under all of it (`edges`): over an arm, it looked like holes in the skin.
  const skin = bare(parts.body) + infect(parts.body)
  const body = skin + faces
  // Through a lens: the crab under it, larger, seen only through the glass. The glass moves with
  // the lens and the view with the crab, so the eye slides about inside the lens.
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
      `<clipPath id="${id}"><path d="${glassShape}">${heldMove}</path></clipPath>` +
      `<g clip-path="url(#${id})"><g transform="translate(${r1(cx)} ${r1(cy)}) scale(1.5) translate(${r1(-cx)} ${r1(-cy)})">${body}</g></g>`
  }
  // Snow settling on the cap as the cache cools (more the colder it gets), frost all over its top once it is cold.
  if (mood?.chill && !scratching) {
    const tops: [number, number][] = []
    for (let col = 0; col < BIG_SIZE.cols; col++) {
      const row = solid.findIndex(line => 'cdw'.includes(line[col] ?? '.'))
      if (row >= 0) tops.push([col, row])
    }
    const bits: Bits = new Map()
    if (mood.chill === 'cold') {
      for (const [col, row] of tops) {
        set(bits, col + 1, row + 1, 0)
        if (noise(col * 2.3) < 0.35) set(bits, col + 1, row + 2, 1)
      }
    } else {
      const cold = 1 - Math.min(1, (mood.chillLeft ?? 0) / (15 * 60_000))
      for (const [col, row] of tops) if (noise(col * 4.1 + 2) < 0.15 + 0.6 * cold) set(bits, col + 1, row + 1, 0)
    }
    lid += paint(bits, mood.chill === 'cold' ? ['#e3f4ff', '#a9d6ee'] : ['#ffffff', '#ffffff'], x - u, y - u, u)
  }
  if (mood?.wilting) {
    // Spores clinging along the gills, ready to go: at rest and at work alike.
    const h = u / 2
    const gills = solid.findIndex(line => line.includes('g'))
    let clinging = ''
    if (gills >= 0)
      [...solid[gills]!].forEach((ch, col) => {
        if (ch === 'g' && noise(col * 1.9) < 0.4) clinging += `<rect x="${r1(x + col * u + h / 2)}" y="${r1(y + gills * u + h / 2)}" width="${r1(h)}" height="${r1(h)}" fill="#e6d3a8"/>`
      })
    lid += `<g shape-rendering="crispEdges">${clinging}</g>`
  }
  // The tentacles, each step of their sway a drawing of its own, shown in turn. A tip whose colour a note has just
  // changed fades to the new one.
  const isLimp = motion === 'wilting'
  const tones = (() => {
    const looks = glow && loop ? glow.history.map(one => colorsOf(soaked(one.landed))) : []
    return (ch: string): string => {
      const changes = looks.flatMap((look, k) => (k && look[ch] !== looks[k - 1]![ch] ? [{ old: looks[k - 1]![ch]!, to: look[ch]!, at: glow!.history[k]!.t }] : []))
      const last = changes[changes.length - 1]
      if (!last) return ''
      const total = glow!.total
      const at = (ms: number) => Math.min(1, Math.max(0, ms / total))
      const keys: [number, string][] = [[0, changes[0]!.old]]
      for (const one of changes) keys.push([at(one.at), one.old], [at(one.at + 2600), one.to])
      keys.push([1, last.to])
      const kept = keys.filter((one, k) => k === 0 || k === keys.length - 1 || (one[0] > keys[k - 1]![0] && one[0] < 1))
      return `<animate attributeName="stroke" values="${kept.map(one => one[1]).join(';')}" keyTimes="${kept.map(one => one[0].toFixed(4)).join(';')}" dur="${r1(total / 1000)}s" fill="freeze"/>`
    }
  })()
  const limbs = (list: { path: Pt[]; tip: string; from?: number; rub?: Pt; still?: number; only?: number }[], seed: number): { edge: string; art: string } => {
    const cellsAt = (step: number): Map<number, number>[] =>
      list.map((one, k) => {
        const a = (2 * Math.PI * step) / SWAY_N + (k + seed) * 1.3
        const far = one.path.length - 1
        const much = loop ? (one.still ?? 1) * (isLimp ? 0.4 : 1) : 0
        const path = one.path.map(([px0, py0], m): Pt => {
          const f = (m / far) * much
          const rub = one.rub && m === far && loop && step % 2 ? one.rub : [0, 0]
          return [px0 + 0.9 * f * Math.sin(a - m * 0.7) + rub[0]!, py0 + 0.6 * f * Math.cos(a - m * 0.7) + rub[1]!]
        })
        const cells = tentacle(path, isLimp ? 1.7 : 2.5, isLimp ? 1 : 1.3)
        return one.only ? new Map([...cells].filter(([, f]) => f > one.only!)) : cells
      })
    const rounds = Array.from({ length: loop ? SWAY_N : 1 }, (_, k) => cellsAt(k))
    // One dark edge for the whole round, under every step of it: an edge a step made the drawing too long for the app.
    const ground: Bits = new Map()
    // (None for a grip: it lies on the thing it holds.)
    for (const cells of list.some(one => one.only) ? [] : rounds.flat())
      for (const key of cells.keys())
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((key % WIDE) + dx >= 0 && key + dy * WIDE >= 0 && key + dy * WIDE < 24 * WIDE) ground.set(key + dy * WIDE + dx, 0)
    // What never moves once, and over it a path to a colour whose shape steps through the round: a drawing a step was twice as long.
    const steps = rounds.map(cells => {
      const bits: Bits = new Map()
      cells.forEach((one, k) => { for (const [key, f] of one) bits.set(key, code(f > (list[k]!.from ?? 0.55) ? list[k]!.tip : 'b')) })
      return bits
    })
    const always: Bits = new Map([...steps[0]!].filter(([key, c]) => steps.every(one => one.get(key) === c)))
    const base = strokes(always, palette.length)
    const shapes = steps.map(bits => strokes(new Map([...bits].filter(([key]) => !always.has(key))), palette.length))
    const arms = ['b', ...new Set(list.map(one => one.tip))].map(ch => {
      const ds = shapes.map(one => one[code(ch)] || 'M0 0')
      const isMoving = ds.some(one => one !== 'M0 0')
      const sway = isMoving ? `<path d="${ds[0]}"><animate attributeName="d" calcMode="discrete" values="${ds.join(';')}" ${loop!(SWAY_S)}/></path>` : ''
      const rest = base[code(ch)] ? `<path d="${base[code(ch)]}"/>` : ''
      return `<g stroke="${colors[ch]}">${tones(ch)}${rest}${sway}</g>`
    })
    return { edge: paint(ground, [GROUND], x - u, y - u, u), art: `<g transform="translate(${r1(x - u)} ${r1(y - u)}) scale(${u})" fill="none" stroke-width="1.08">${arms.join('')}</g>` }
  }
  const stand = (odd: number) => limbs(STAND.filter((_, k) => k % 2 === odd), odd + 1)
  const HOLDS: (ReachName | undefined)[] = ['book', 'lens', 'can', 'letter', 'keys']
  const free = (side: 'L' | 'R', only = 0): { edge: string; art: string } => {
    const name = reachOf(side)
    if (!name || (only && !HOLDS.includes(name))) return { edge: '', art: '' }
    const path: Pt[] = REACH[name] as Pt[]
    const still = name === 'curl' || name === 'wilt' ? 1 : name === 'cap' || name === 'up' ? 0.35 : 0
    return limbs([{ only,
      path: side === 'L' ? path : other(path), tip: side === 'L' ? 'a' : 'r', still,
      from: name === 'chin' ? 0.2 : name === 'cap' ? 0.5 : HOLDS.includes(name) ? 0.6 : 0.55,
      rub: name === 'cap' ? [1.4, -0.4] : name === 'chin' && motion !== 'thinking' ? [side === 'L' ? 1 : -1, 0] : undefined,
    }], side === 'L' ? 0 : 7)
  }
  // Every edge first, then every arm and the head over them: where two meet, the skin runs on with no dark specks.
  const [legA, legB, armL, armR] = [stand(0), stand(1), free('L'), free('R')]
  const edges =
    `<g>${yOnly(script.legsA)}${legA.edge}</g><g>${yOnly(script.legsB)}${legB.edge}</g>` +
    `<g>${xy(script.body)}${paint(parts.body.ground, [GROUND], x - u, y - u, u)}<g>${xy(script.armL)}${armL.edge}</g><g>${xy(script.armR)}${armR.edge}</g></g>`
  const legs = `${edges}<g>${yOnly(script.legsA)}${legA.art}</g><g>${yOnly(script.legsB)}${legB.art}</g>`
  const arms = `<g>${xy(script.armL)}${armL.art}</g><g>${xy(script.armR)}${armR.art}</g>${faces}`
  // The tips over what it holds: only once the thing is in place, and never moving with it (they flew about loose).
  const grips = `<g>${settled ? `<animate attributeName="opacity" calcMode="discrete" values="0;1" keyTimes="0;.52" ${settled}/>` : ''}<g>${xy(script.armL)}${free('L', 0.72).art}</g><g>${xy(script.armR)}${free('R', 0.72).art}</g></g>`
  // While a tool comes out: a still copy until it is in place, then the moving one.
  const swap = (from: string, to: string) => `<animate attributeName="opacity" calcMode="discrete" values="${from};${to}" keyTimes="0;.55" ${settled}/>`
  const still = (art: string) => (settled ? `<g>${swap('1', '0')}${art}</g>` : '')
  const moving = (art: string) => (settled ? `<g opacity="0">${swap('0', '1')}${art}</g>` : art)
  const held = parts.held.bits.size
    ? `<g>${fetch}${still(bare(parts.held) + tint)}${moving(`<g>${heldMove}${draw(parts.held)}${tint}${page}</g>`)}</g>`
    : ''
  const sideArt = `<g>${sideMove}${draw(parts.side)}${writing}</g>`
  // The scroll, when it is what comes out of the cap: still till it is in place, as a tool is.
  const sideHeld = !parts.side.bits.size
    ? ''
    : pose === 'changes' && settled
      ? `<g>${pull}<g>${fetch}${still(bare(parts.side))}${moving(sideArt)}</g></g>`
      : sideArt
  const reach = draw(parts.grip) + draw(parts.reach)
  if (motion === 'shell' && pose === 'links' && loop) {
    // Arm, claw and wrench crank as one, a pixel round a small square, the arm keeping its shape;
    // the wrench turns at the grip. The shoulder overlaps the body's plain edge, so no gap opens.
    const tuck = part()
    for (const row of [12, 13, 14]) put(tuck, 21, row, 'b')
    for (const key of parts.body.bits.keys()) tuck.ground.delete(key)
    // Fixing, not waving: the jaw holds on and stays put while the arm pumps the handle with each push of the body,
    // a ratchet turning a bolt.
    const jaw = part()
    const handle = part()
    for (const [key, c] of parts.held.bits) (Math.floor(key / 4096) <= 7 ? jaw : handle).bits.set(key, c)
    for (const [key, c] of parts.held.ground) (Math.floor(key / 4096) <= 7 ? jaw : handle).ground.set(key, c)
    // The body bobs down a pixel on the push; the handle goes up a pixel against it, so it only tilts and stays on the jaw.
    const crank = steps([[px(0, 0), 0.5], [px(1, -1), 0.5]])
    return `<g>${inPlace ? '' : xOnly(script.walk)}${legs}${moving(draw(jaw))}<g>${xy(script.body)}${skin}${gore}${arms}${lens}${sideHeld}<g>${pull}${still(reach + `<g>${fetch}${bare(parts.held)}</g>`)}${moving(`<g>${crank}${draw(tuck)}${reach}${draw(handle)}</g>`)}</g>${lid}</g>${around}</g>`
  }
  // The legs stay on the ground; the body, with its arms and what it holds, steps above them.
  const tool = `${reach}<g>${fetch}${lens}</g>${held}<g>${fetch}${screen}${cog}</g>`
  // Writing: the scroll comes out (above); the quill is in the claw already.
  const inHand = pose === 'changes' ? `${arms}${tool}${grips}` : `${arms}<g>${pull}${tool}</g>${grips}`
  // While the cache cools it shivers now and then: a one-pixel tremble, two quick ticks every nine seconds or so; the
  // snow falls on, apart. Once cold it is still: a cold session is a quiet one.
  const shiver = loop && mood?.chill === 'cooling' && motion !== 'searching'
    ? `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="0 0;${r1(u)} 0;0 0;${r1(u)} 0;0 0" keyTimes="0;.93;.945;.96;.975" ${loop(9.2)}/>`
    : ''
  // Snow lying on the floor, over the tips of its arms and still: a few flakes settle first, then it drifts up the colder it
  // gets, a full drift once the cache is cold.
  let floorSnow = ''
  if (mood?.chill) {
    const cold = mood.chill === 'cold' ? 1 : 1 - Math.min(1, (mood.chillLeft ?? 0) / (15 * 60_000))
    const h = u / 2
    const span = (BIG_SIZE.cols + 4) * 2
    const bits: Bits = new Map()
    for (let col = 0; col < span; col++) {
      const edge = Math.min(1, Math.min(col + 1, span - col) / 10)
      if (noise(col * 1.73 + 5) >= 0.12 + 0.88 * cold * (0.4 + 0.6 * edge)) continue
      const tall = Math.max(1, Math.round((0.5 + 2.6 * cold + noise(col * 2.9 + 1) * (0.4 + cold)) * edge))
      for (let r = 0; r < tall; r++) set(bits, col + 1, 8 - r, r === tall - 1 ? 0 : 1)
    }
    floorSnow = paint(bits, mood.chill === 'cold' ? ['#e3f4ff', '#b9dcf0'] : ['#ffffff', '#dfeaf6'], x - 2 * u - h, y + BIG_SIZE.rows * u - 9 * h, h)
  }
  return `${behindCrab}<g>${shiver}<g>${inPlace ? '' : xOnly(script.walk)}${legs}<g>${xy(script.body)}${skin}${gore}${inHand}${sideHeld}${scratchArm}${lid}</g>${around}</g></g>${sprouts}${floorSnow}${weather}`
}
let lensCount = 0
/** How long the overgrowth after a watering goes on spreading, in seconds; then it holds. */
export const GROW_S = 30

/**
 * What a watering wakes, in the pixel art of the rest but moving smoothly. Where the drops land (`seedX` on the
 * floor at `floorY`, on the crab's pixel grid) the little mushroom comes up and bobs softly; then the mycelium
 * spreads: fine hyphae in half-size pixels, forking as they go, brighter near where it started and faint at the
 * tips, uncovered by a soft front that creeps outward (and later from a couple of places it reached). It runs out
 * across `box` (the pocket's screen) and past it into `outer`, over the pocket's frame: it does not stay in its
 * box. Only two more little mushrooms come up (about 4.5 s and 8 s in: out of the demo a tool is out about 10 s). Told once over `GROW_S` seconds, `since` seconds in (a redraw
 * picks it up where it was); only the first one's bob repeats. Without a clock or a start time, or once over: drawn
 * as it stands. `density` thins it for a small canvas.
 */
export function overgrowth(box: { x: number; y: number; w: number; h: number }, seedX: number, floorY: number, u: number, since: number | undefined, animate: boolean, density = 1, outer = box): { back: string; front: string } {
  const T = GROW_S
  const now = since ?? 7
  const live = animate && since !== undefined && now < T - 0.05
  const rnd = (k: number) => noise(k * 3.71 + 11.3)
  const kt = (s: number) => String(Math.round(Math.min(1, Math.max(0, s / T)) * 1000) / 1000)
  const timing = `begin="${now >= 0 ? '-' : ''}${Math.abs(now).toFixed(2)}s" dur="${T}s" fill="freeze"`
  const smooth = (p: number) => p * p * (3 - 2 * p)
  const w0 = (v: number) => Math.round(v * 10) / 10
  const [ROOT, TIP, STEM, CAP, SPOT, GILL] = ['#f3e3d3', '#b9a597', '#f8dccb', '#e0503f', '#fff1e6', '#7a2e24']
  const prefix = `og${Math.round(box.x)}x${Math.round(box.y)}`
  // The hyphae: half the crab's pixels, on a grid lined up with it.
  const c = Math.max(1, Math.floor(u / 2))
  const gx = seedX - u / 2
  // Each hypha is its own path of cells, one step at a time across or up and down (so a stroke of the cell's width
  // with square ends draws exactly its pixels), and it grows from its tip: the stroke is drawn out along it. A side
  // branch starts when its parent's tip reaches the fork.
  // `d0`: how far along the network (from where the drops landed) the hypha starts, in pane pixels.
  type Hypha = { x: number; y: number; a: number; left: number; depth: number; d0: number; cells: [number, number][] }
  const reach = Math.max(outer.w, outer.h) / c
  const start = { x: seedX, y: floorY - c / 2 }
  const seen = new Set<string>()
  let k = 0
  const born = (from: Omit<Hypha, 'cells'>): Hypha => ({ ...from, cells: [] })
  const queue: Hypha[] = [
    born({ ...start, a: Math.PI, left: reach * 1.1, depth: 0, d0: 0 }),
    born({ ...start, a: 0, left: reach * 0.7, depth: 0, d0: c }),
    born({ ...start, a: -Math.PI * 0.8, left: reach * 0.8, depth: 0, d0: 2 * c }),
    born({ ...start, a: -Math.PI * 0.3, left: reach * 0.7, depth: 0, d0: 3 * c }),
    born({ ...start, a: -Math.PI * 0.55, left: reach * 0.6, depth: 1, d0: 5 * c }),
  ]
  const grown: Hypha[] = []
  const most = Math.round(900 * density)
  let count = 0
  const cellAt = (x: number, y: number): [number, number] => [Math.floor((x - gx) / c), Math.floor((y - floorY) / c)]
  while (queue.length && count < most) {
    const h = queue.shift()!
    h.cells.push(cellAt(h.x, h.y))
    for (let step = 0; step < h.left && count < most; step++) {
      // A gentle wander; along the floor it stays on the floor or lifts off it, never goes through it.
      h.a += (rnd(k++) - 0.5) * 0.55
      h.x += Math.cos(h.a) * c
      h.y += Math.sin(h.a) * c
      if (h.y > floorY - c / 2) {
        h.y = floorY - c / 2
        if (Math.sin(h.a) > 0) h.a = -h.a
      }
      if (h.x < outer.x || h.x > outer.x + outer.w || h.y < outer.y) break
      const next = cellAt(h.x, h.y)
      const last = h.cells[h.cells.length - 1]!
      if (next[0] === last[0] && next[1] === last[1]) continue
      // A diagonal step goes round a corner cell, so the hypha is one unbroken line of pixels.
      if (next[0] !== last[0] && next[1] !== last[1]) h.cells.push(rnd(k++) < 0.5 ? [next[0], last[1]] : [last[0], next[1]])
      h.cells.push(next)
      for (const one of h.cells.slice(-2)) if (!seen.has(`${one}`)) (seen.add(`${one}`), count++)
      // It forks now and then, the side branch shorter, turning off at an angle; it starts when this tip is here.
      if (h.depth < 6 && rnd(k++) < 0.07) {
        const side = rnd(k++) < 0.5 ? -1 : 1
        queue.push(born({ x: h.x, y: h.y, a: h.a + side * (0.45 + 0.6 * rnd(k++)), left: (h.left - step) * (0.35 + 0.35 * rnd(k++)), depth: h.depth + 1, d0: h.d0 + (h.cells.length - 1) * c }))
      }
    }
    if (h.cells.length > 1) grown.push(h)
  }
  const pathOf = (cells: [number, number][]) => {
    let d = `M${w0(gx + cells[0]![0] * c + c / 2)} ${w0(floorY + cells[0]![1] * c + c / 2)}`
    for (let i = 1; i < cells.length; ) {
      const [dx, dy] = [cells[i]![0] - cells[i - 1]![0], cells[i]![1] - cells[i - 1]![1]]
      let run = 1
      while (i + run < cells.length && cells[i + run]![0] - cells[i + run - 1]![0] === dx && cells[i + run]![1] - cells[i + run - 1]![1] === dy) run++
      d += dx ? `h${dx * run * c}` : `v${dy * run * c}`
      i += run
    }
    return d
  }
  const tones = [`stroke="${ROOT}"`, `stroke="${ROOT}" stroke-opacity=".7"`, `stroke="${TIP}" stroke-opacity=".75"`]
  const byTone: string[] = ['', '', '']
  // It speeds up as it goes, at a constant acceleration, over the whole network: a pixel `D` along it is reached at
  // GO + sqrt(2D / accel), and the farthest by DONE (a tool is out about 10 s outside the demo).
  const [GO, DONE] = [1.4, 9.5]
  const farthest = Math.max(c, ...grown.map(h => h.d0 + (h.cells.length - 1) * c))
  const accel = (2 * farthest) / (DONE - GO) ** 2
  const reached = (D: number) => GO + Math.sqrt((2 * D) / accel)
  for (const h of grown) {
    const len = (h.cells.length - 1) * c
    const [tA, tB] = [reached(h.d0), reached(h.d0 + len)]
    // Within one hypha the same parabola: a curve that starts at the speed it had reached and keeps quickening.
    const [vA, vB] = [accel * (tA - GO), accel * (tB - GO)]
    const lean = vA + vB > 0 ? (2 * vA) / (vA + vB) : 0
    const hidden = len + c
    const progress = now <= tA ? 0 : now >= tB ? 1 : (() => { const x = (now - tA) / (tB - tA); return lean * x + (1 - lean) * x * x })()
    const shown = live ? hidden : hidden * (1 - progress)
    const grow = live
      ? `<animate attributeName="stroke-dashoffset" calcMode="spline" keySplines="0 0 1 1;.333 ${(lean / 3).toFixed(3)} .667 ${((1 + lean) / 3).toFixed(3)};0 0 1 1" values="${hidden};${hidden};0;0" keyTimes="0;${kt(tA)};${kt(tB)};1" ${timing}/>`
      : ''
    byTone[h.depth === 0 ? 0 : h.depth <= 2 ? 1 : 2] += `<path d="${pathOf(h.cells)}" stroke-dasharray="${hidden} ${hidden + c}" stroke-dashoffset="${w0(shown)}">${grow}</path>`
  }
  let defs = ''
  const back = `<g fill="none" stroke-width="${c}" stroke-linecap="square" stroke-linejoin="miter" shape-rendering="crispEdges">${byTone.map((one, i) => (one ? `<g ${tones[i]}>${one}</g>` : '')).join('')}</g>`
  const all: [number, number, number][] = grown.flatMap(h => h.cells.map(([ci, cj]) => [ci, cj, h.depth] as [number, number, number]))
  // Mushrooms: the first where the drops landed, then just two more, late, on the floor where the mycelium has run.
  const snap = (v: number) => gx + Math.round((v - gx) / u) * u
  const shrooms: { x: number; start: number; grow: number }[] = [{ x: gx, start: 1.3, grow: 2.4 }]
  const floorCells = all.filter(([ci, cj]) => cj === -1 && Math.abs(gx + ci * c - seedX) > 6 * u && gx + ci * c > box.x + 2 * u && gx + ci * c < box.x + box.w - 3 * u)
  for (const [n, at] of [[1, 4.5], [2, 8]] as const) {
    if (floorCells.length && density >= 0.5) shrooms.push({ x: snap(gx + floorCells[Math.floor(rnd(600 + n) * floorCells.length)]![0] * c), start: at, grow: 2.2 })
  }
  const px2 = (list: [number, number][], color: string) => `<path d="${list.map(([cc, r]) => `M${cc * 10 - 5} ${r * 10}h10v10h-10z`).join('')}" fill="${color}"/>`
  const capArt = px2([[-1, -2], [1, -2]], GILL) + px2([[-2, -3], [-1, -3], [0, -3], [1, -3], [2, -3], [-1, -4], [0, -4], [1, -4], [-1, -5], [1, -5]], CAP) + px2([[-2, -4], [2, -4], [0, -5]], SPOT)
  defs += `<g id="${prefix}m" shape-rendering="crispEdges">${px2([[0, -1], [0, -2], [0, -3]], STEM)}${capArt}</g>`
  // The mushrooms come up in front of the pal, whose arms cover the floor; the threads stay behind it.
  let front = ''
  shrooms.forEach((m, i) => {
    if (m.start >= now && !live) return
    const sz = (v: number) => Math.round((v * u) / 10 * 1000) / 1000
    const end = Math.min(T, m.start + m.grow)
    const settle = Math.min(T, end + 0.6)
    // Up out of the ground: a soft rise past its size and back, eased; never in steps.
    const grow = live
      ? `<animateTransform attributeName="transform" type="scale" calcMode="spline" keyTimes="0;${kt(m.start)};${kt(end)};${kt(settle)};1" keySplines="0 0 1 1;.3 .6 .4 1;.4 0 .6 1;0 0 1 1" values="0;0;${sz(1.15)};${sz(1)};${sz(1)}" ${timing}/>`
      : ''
    const scaleNow = live ? 0 : now < end ? 1.15 * smooth(Math.min(1, (now - m.start) / m.grow)) : 1
    let art = `<use href="#${prefix}m"/>`
    if (i === 0) {
      // The first one bobs: its cap rises a pixel and settles, twice, softly, every few seconds; a stem pixel shows under it.
      const bob = live
        ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keyTimes="0;.08;.16;.24;.32;1" keySplines=".4 0 .6 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1;0 0 1 1" values="0 0;0 -10;0 0;0 -10;0 0;0 0" begin="${(m.start + m.grow + 0.6 - now).toFixed(2)}s" dur="3.2s" repeatCount="indefinite"/>`
        : ''
      art = `<g shape-rendering="crispEdges">${px2([[0, -1], [0, -2], [0, -3], [0, -4]], STEM)}<g>${bob}${capArt}</g></g>`
    }
    front += `<g transform="translate(${w0(m.x + u / 2)} ${w0(floorY)})"><g transform="scale(${sz(scaleNow)})">${grow}${art}</g></g>`
  })
  return { back, front: `<defs>${defs}</defs>` + front }
}

/** One round of watering, in seconds: the can tips, the drops fall, the little mushroom comes up. */
const WATER_S = 2.4
/** How long getting a tool out from under the cap takes, in seconds. */
export const TOOL_OUT_S = 0.9
/** How long a scratch under the cap takes, in seconds. */
export const SCRATCH_S = 2.6

/** Where the big crab's eyes look, by the direction of what it looks at: east first, then a step at a time clockwise. */
export const GAZES = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'] as const satisfies readonly FaceName[]

/** The middle between the big crab's eyes in `pose`, in its pixels from its top-left. */
export function eyesAt(pose: Pose): { col: number; row: number } {
  const face = POSES[pose].face
  return { col: (face.left + face.right + 2) / 2, row: face.row + 1.5 }
}

/**
 * The big crab's eyes looking each of `looks`' ways, one group each (classed `gz g<k>`), drawn over its
 * moving face: each covers the eyes' room with the body as painted there and the eyes looking that way,
 * and hops with the body on `loop`'s clock, as the crab at rest does. Hidden until a style shows one;
 * the pointer passes through them.
 */
export function bigCrabLooks(x: number, y: number, u: number, pose: Pose, landed: string[], looks: readonly FaceName[], loop?: Clock): string {
  const p = soaked(landed)
  const colors: Record<string, string> = { c: p.cap, d: shade(p.cap, -0.22), w: p.spot, g: p.gill, b: p.body, k: shade(p.body, 0.16), s: shade(p.body, -0.14), 1: p.speck, a: p.armL, r: p.armR, A: p.armL, R: p.armR }
  const keys = Object.keys(colors)
  const palette = [GROUND, ...keys.map(k => colors[k]!)]
  const { solid, face } = poseArt(pose)
  // Every face at rest moves the eyes a pixel at most, and the body hops a pixel: a column left, two right, a row up, three down.
  const room: Bits = new Map()
  for (const left of [face.left, face.right])
    for (let c = -1; c <= 2; c++)
      for (let r = -1; r <= 3; r++) {
        const ch = solid[face.row + r]?.[left + c] ?? '.'
        if (ch in colors) set(room, left + c + 1, face.row + r + 1, keys.indexOf(ch) + 1)
      }
  const under = paint(room, palette, x - u, y - u, u)
  // The body's hop at rest, frame for frame as bigCrab draws it.
  const hop = SCRIPTS.calm.body ?? []
  const total = hop.reduce((sum, f) => sum + f[2], 0)
  let at = 0
  const times = hop.map(f => ((at += f[2]) - f[2]) / total)
  const step =
    loop && hop.length > 1
      ? `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="${hop.map(f => `${r1(f[0] * u)} ${r1(f[1] * u)}`).join(';')}" keyTimes="${times.map(t => t.toFixed(4)).join(';')}" ${loop(Math.round(total * 100) / 100)}/>`
      : ''
  return looks
    .map((name, k) => {
      const bits: Bits = new Map()
      for (const [c, r] of FACES[name]!.l) set(bits, face.left + c + 1, face.row + r + 1, 0)
      for (const [c, r] of FACES[name]!.r) set(bits, face.right + c + 1, face.row + r + 1, 0)
      glint(bits, FACES[name]!.l, face.left, face.row)
      glint(bits, FACES[name]!.r, face.right, face.row)
      return `<g class="gz g${k}" pointer-events="none"><g>${step}${under}${paint(bits, [GROUND, '#ffffff'], x - u, y - u, u)}</g></g>`
    })
    .join('')
}

/**
 * The big crab through a walk still to come: a crab for each landing, shown from it on, so the
 * splotches come one by one with no new drawing. `timeline[0]` is now, at `t` 0 (milliseconds).
 */
/** The walk so far (each landing's time and colours), in a walk of `total` ms: for the colours still fading in. */
type Glow = { history: { t: number; landed: string[] }[]; total: number }
/** How long a colour takes to seep into your Myco-Brawn after a landing, in ms (the creep, the fade and the glow). */
export const SEEP_MS = 3800

export function bigCrabWalk(x: number, y: number, u: number, pose: Pose, timeline: { t: number; landed: string[] }[], loop?: Clock, motion: Motion = 'calm', gaze?: FaceName, toolOut?: number, scratch?: number, inPlace = false, mood?: Mood): string {
  // Landings before now (t below 0) are still seeping in: the drawing carries on with them, nothing snaps.
  const past = timeline.filter(one => one.t < 0)
  const ahead = timeline.filter(one => one.t >= 0)
  const steps = loop ? ahead : ahead.slice(0, 1)
  // In place (in its pocket) it walks on the spot while the map's crab walks, and stops when that one lands for good.
  const one = (landed: string[], isWalking = false, glow?: Glow) =>
    `<g>${bigCrab(x, y, u, pose, landed, loop, isWalking ? 'searching' : motion, gaze, toolOut, scratch, inPlace, glow, mood)}</g>`
  // In the pocket the last landing's colour still has to creep in after the walk ends.
  const total = steps[steps.length - 1]!.t + (inPlace ? SEEP_MS : 0)
  const glowAt = (k: number): Glow | undefined => (inPlace && (k > 0 || past.length) ? { history: [...past, ...steps.slice(0, k + 1)], total } : undefined)
  if (steps.length === 1) return one(steps[0]!.landed, false, glowAt(0))
  const at = (t: number) => (t / total).toFixed(4)
  // In the pocket: drawn once in its colours at the end, each landing's old colour over it, seeping away when it
  // lands (a crab for each landing made the drawing too long for the app). Walking on the spot till the last.
  if (inPlace) {
    const last = steps[steps.length - 1]!
    const glow = { history: [...past, ...steps], total }
    const end = at(last.t)
    return (
      `<g><animate attributeName="opacity" calcMode="discrete" values="1;0" keyTimes="0;${end}" dur="${r1(total / 1000)}s" fill="freeze"/>${one(last.landed, true, glow)}</g>` +
      `<g opacity="0"><animate attributeName="opacity" calcMode="discrete" values="0;1" keyTimes="0;${end}" dur="${r1(total / 1000)}s" fill="freeze"/>${one(last.landed, false, glow)}</g>`
    )
  }
  return steps
    .map((step, k) => {
      const next = steps[k + 1]
      const show =
        k === 0
          ? `values="1;0" keyTimes="0;${at(next!.t)}"`
          : next
            ? `values="0;1;0" keyTimes="0;${at(step.t)};${at(next.t)}"`
            : `values="0;1" keyTimes="0;${at(step.t)}"`
      return `<g opacity="${k === 0 ? 1 : 0}"><animate attributeName="opacity" calcMode="discrete" ${show} dur="${r1(total / 1000)}s" fill="freeze"/>${one(step.landed, inPlace && next !== undefined, glowAt(k))}</g>`
    })
    .join('')
}

/** The harvest's beats, in seconds of its loop: the button breaks in, is picked, eaten in bites; the stub sinks back. */
export const HARVEST = { loop: 6, grown: 0.8, picked: 1.9, toMouth: 2.3, bites: [2.5, 2.8, 3.1], sinks: 3.6, sunk: 4.4 } as const
/** A refused snack: pushed off from `pushed`, it withers from `withers` to `withered`, then sinks as an eaten one's stub does. */
export const REFUSED = { pushed: 1.3, withers: 2.2, withered: 3.2 } as const
/** How long cleaning up the rot takes, in seconds: it is gone by `gone`. */
export const CLEAN_S = 5
export const CLEAN = { from: 0.7, gone: 2.5 } as const

/** The sideways steps of a motion's walk, in crab pixels and seconds, if it has one. */
export const walkOf = (motion: Motion): [number, number][] | undefined => SCRIPTS[motion]?.walk

/** Rows of the pocket's shell above the screen (a mushroom sprouts from its top edge), and below it (the buttons). */
const POCKET_TOP = 9
const POCKET_BOTTOM = 11
const POCKET_SIDE = 5

/** How big the pocket is around a screen of `sw` by `sh` pocket pixels. */
export const pocketSize = (sw: number, sh: number): { cols: number; rows: number } => ({
  cols: sw + 2 * POCKET_SIDE,
  rows: POCKET_TOP + sh + POCKET_BOTTOM,
})

/**
 * Your Myco-Brawn's pocket home: a sponge shell in the map's colors with a mushroom sprouting from its top, a dark screen
 * with a mycelium mat for a floor, and three mushroom-cap buttons. `sw`, `sh` are the screen in pocket pixels of
 * `d` screen pixels; the screen's top left is at pocket pixel (POCKET_SIDE, POCKET_TOP).
 */
export function pocket(
  x: number,
  y: number,
  sw: number,
  sh: number,
  d: number,
  loose = false,
): {
  svg: string
  screen: { x: number; y: number }
  button: { x: number; y: number; w: number; h: number }
  /** The small buttons either side of the big one, their rims included. */
  left: { x: number; y: number; w: number; h: number }
  right: { x: number; y: number; w: number; h: number }
  side?: { svg: string; withered: string; pivot: { x: number; y: number }; top: { x: number; y: number }; cells: [number, number][]; d: number }
} {
  const { cols, rows } = pocketSize(sw, sh)
  const shellTop = 4
  // 0 edge, 1 sponge, 2 pore, 3 lit edge, 4 shade and bezel, 5 screen, 6 hyphae, 7 cap, 8 spot, 9 stem
  const colors = ['#2a130c', CORAL, PORE, LIP, DEEP, GROUND, '#3b4a3a', LIGHT, CREAM, '#e9d6bf']
  const bits: Bits = new Map()
  // Well rounded, like a pocket pet's shell.
  const cut = [7, 5, 3, 2, 1, 1]
  const isShell = (i: number, j: number): boolean => {
    if (i < 0 || i >= cols || j < shellTop || j >= rows) return false
    const top = j - shellTop
    const bottom = rows - 1 - j
    const edge = Math.min(top, bottom)
    const inset = edge < cut.length ? cut[edge]! : 0
    return i >= inset && i < cols - inset
  }
  for (let j = shellTop; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (!isShell(i, j)) continue
      const isEdge = !isShell(i - 1, j) || !isShell(i + 1, j) || !isShell(i, j - 1) || !isShell(i, j + 1)
      if (isEdge) set(bits, i, j, 0)
      else if (!isShell(i, j - 2) || !isShell(i - 2, j)) set(bits, i, j, 3)
      else if (!isShell(i, j + 2) || !isShell(i + 2, j)) set(bits, i, j, 4)
      else set(bits, i, j, noise(i * 31.7 + j * 7.3) < 0.13 ? 2 : 1)
    }
  // The screen, set into a bezel, its corners rounded; mycelium along its floor, a few threads reaching up.
  const [sx, sy] = [POCKET_SIDE, POCKET_TOP]
  for (let j = sy - 2; j <= sy + sh + 1; j++) for (let i = sx - 2; i <= sx + sw + 1; i++) set(bits, i, j, j === sy - 2 || i === sx - 2 ? 0 : 4)
  for (let j = sy; j < sy + sh; j++)
    for (let i = sx; i < sx + sw; i++) {
      const isCorner = (i === sx || i === sx + sw - 1) && (j === sy || j === sy + sh - 1)
      if (!isCorner) set(bits, i, j, 5)
    }
  for (let i = sx + 1; i < sx + sw - 1; i++) set(bits, i, sy + sh - 1, 6)
  // A mushroom cap of `half` either side of column `c`, its top at row `top`, with a stem below and a dark rim.
  const mushroom = (c: number, top: number, half: number, stem: number, bits_ = bits) => {
    const set_ = (i: number, j: number, code: number) => set(bits_, i, j, code)
    const cap: [number, number][] = []
    for (let i = c - half + 1; i <= c + half - 1; i++) cap.push([i, top])
    for (let i = c - half; i <= c + half; i++) cap.push([i, top + 1])
    const all: [number, number][] = [...cap]
    for (let k = 0; k < stem; k++) all.push([c, top + 2 + k])
    const inside = new Set(all.map(([i, j]) => j * WIDE + i))
    for (const [i, j] of all)
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        if (!inside.has((j + dj) * WIDE + i + di) && !(dj === 1 && j >= top + 1 + stem)) set_(i + di, j + dj, 0)
    for (const [i, j] of cap) set_(i, j, 7)
    set_(c - (half > 1 ? 1 : 0), top, 8)
    if (half > 2) set_(c + 1, top + 1, 8)
    for (let k = 0; k < stem; k++) set_(c, top + 2 + k, 9)
  }
  // The buttons: three caps under the screen, the middle one bigger.
  const mid = Math.floor(cols / 2)
  const by = sy + sh + 4
  mushroom(mid - 10, by + 1, 3, 2)
  mushroom(mid, by, 4, 3)
  // Loose (the funguy is fixing it): the right one apart, to wobble on its stem.
  const sideBits: Bits = new Map()
  mushroom(mid + 10, by + 1, 3, 2, loose ? sideBits : bits)
  // A little mushroom sprouting from the shell's top, toward the right, and a smaller one beside it.
  mushroom(cols - 10, shellTop - 4, 3, 2)
  mushroom(cols - 16, shellTop - 3, 2, 1)
  return {
    svg: paint(bits, colors, x, y, d),
    screen: { x: x + sx * d, y: y + sy * d },
    // The big middle button, its rim included.
    button: { x: x + (mid - 5) * d, y: y + (by - 1) * d, w: 11 * d, h: 7 * d },
    left: { x: x + (mid - 14) * d, y: y + by * d, w: 9 * d, h: 7 * d },
    right: { x: x + (mid + 6) * d, y: y + by * d, w: 9 * d, h: 7 * d },
    side: loose
      ? {
          svg: paint(sideBits, colors, x, y, d),
          // Refused, it withers: the same pixels, dull and brown.
          withered: paint(sideBits, ['#1c120b', CORAL, PORE, LIP, DEEP, GROUND, '#3b4a3a', '#6e5a40', '#8f7d5e', '#7d6c52'], x, y, d),
          pivot: { x: x + (mid + 10.5) * d, y: y + (by + 5) * d },
          top: { x: x + (mid + 10.5) * d, y: y + (by + 1) * d },
          // Its pixels' corners, for the bites taken out of it.
          cells: [...sideBits.keys()].map(key => [x + (key % WIDE) * d, y + Math.floor(key / WIDE) * d] as [number, number]),
          d,
        }
      : undefined,
  }
}
