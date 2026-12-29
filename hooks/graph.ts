// Pure: reads links and areas out of note texts, picks what to draw, draws the SVG.
import type { Graph, GraphNote, Used } from '../types'
import {
  BIG, GAZES, SEEP_MS, PLACES, bigCrabLooks, bigCrabWalk, eyesAt, CORAL, CREAM, LIGHT, PX, SETTLE_MS, canSpell, card, cluster, feeding, growing, halo, idle, crab, soaked, paint, type Palette, rooted, settling, shade, spell, type Mood,
  spellWidth, sponge, trace, type Bits, type Motion, pocket, pocketSize, walkOf, noise, HARVEST, REFUSED, CLEAN, CLEAN_S, overgrowth, TOOL_OUT_S, set,
} from './pixel'

export const PALETTE = ['#a6ec6c', '#3fd6b8', '#ff9a3c', '#c79bff', '#ff6f86', '#e8df7a', '#5ec8ff', '#f27fd0']
const OTHER = '#948a9a'
const SHOWN_NOTES = 15
const GLOW_MS = 10 * 60_000

const base = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** Notes and links from `{ path: text }`. A link is any mention of another note's name (FORMAT 5, simplified). */
export function buildGraph(texts: Record<string, string>): Graph {
  const paths = Object.keys(texts).sort()
  const byName: Record<string, string[]> = {}
  for (const path of paths) (byName[base(path).toLowerCase()] ??= []).push(path)

  const find = (target: string): number => {
    const wanted = target.replace(/^(\.\.?\/)+/, '').toLowerCase()
    const same = byName[base(wanted)] ?? []
    const hits = wanted.includes('/') ? same.filter(p => p.toLowerCase().endsWith(wanted)) : same
    return hits.length === 1 ? paths.indexOf(hits[0]!) : -1
  }

  const notes: GraphNote[] = paths.map(path => {
    const header = /^---\n([\s\S]*?)\n(---|\.\.\.)/.exec(texts[path]!)
    const area = header ? /^area:\s*(.+?)\s*$/im.exec(header[1]!)?.[1] : undefined
    // Without an area header, a note in a folder is grouped by that folder.
    const folder = path.split('/').slice(1, -1)[0]
    const summary = header ? /^summary:\s*(.+?)\s*$/im.exec(header[1]!)?.[1] : undefined
    return { path, area: area ?? folder ?? '', degree: 0, ...(summary ? { summary } : {}) }
  })

  const seen = new Set<string>()
  const links: [number, number][] = []
  paths.forEach((path, from) => {
    const words = texts[path]!.match(/\[\[[^\]|#\n]+|[A-Za-z0-9_./-]+\.md\b/g) ?? []
    for (const word of words) {
      const to = find(word.startsWith('[[') ? `${word.slice(2).replace(/\.md$/, '')}.md` : word)
      if (to < 0 || to === from) continue
      const key = from < to ? `${from}-${to}` : `${to}-${from}`
      if (seen.has(key)) continue
      seen.add(key)
      links.push([from, to])
      notes[from]!.degree++
      notes[to]!.degree++
    }
  })
  return { notes, links }
}

export type Area = { name: string; color: string; count: number }

/** The largest areas get a color of their own; the rest, and notes without one, are "other". */
export function areasOf(graph: Graph): Area[] {
  const counts = new Map<string, number>()
  for (const note of graph.notes) if (note.area) counts.set(note.area, (counts.get(note.area) ?? 0) + 1)
  const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, PALETTE.length)
  const areas = top.map(([name, count], i): Area => ({ name, count, color: PALETTE[i]! }))
  const rest = graph.notes.length - areas.reduce((sum, area) => sum + area.count, 0)
  if (rest > 0) areas.push({ name: 'other', count: rest, color: OTHER })
  return areas
}

/** Used notes first, then their best-linked neighbors, then the hubs. */
export function pick(graph: Graph, used: string[], limit = SHOWN_NOTES): number[] {
  const chosen = new Set<number>()
  const add = (i: number) => {
    if (i >= 0 && chosen.size < limit) chosen.add(i)
  }
  const mine = used.map(path => graph.notes.findIndex(note => note.path === path)).filter(i => i >= 0)
  mine.slice(0, limit / 2).forEach(add)
  const byDegree = (a: number, b: number) => graph.notes[b]!.degree - graph.notes[a]!.degree || a - b
  for (const i of mine.slice(0, 5)) {
    graph.links
      .flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : []))
      .sort(byDegree)
      .slice(0, 3)
      .forEach(add)
  }
  graph.notes
    .map((_, i) => i)
    .sort(byDegree)
    .forEach(add)
  return [...chosen]
}

export const esc = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const n = (value: number): string => (Math.round(value * 10) / 10).toString()

export type Dot = { x: number; y: number }

/** A fixed wobble per name, so a note sits in the same place on every drawing. */
function jitter(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return ((hash >>> 0) % 1000) / 1000
}

type Arc = { from: number; to: number; color: string; name: string }

export function arcsOf(graph: Graph): Map<string, Arc> {
  const areas = areasOf(graph)
  // By square root: a big folder of little-linked notes must not push every hub to one side.
  const total = areas.reduce((sum, area) => sum + Math.sqrt(area.count), 0) || 1
  const gap = areas.length > 1 ? 0.05 : 0
  const arcs = new Map<string, Arc>()
  let turn = 0
  for (const area of areas) {
    const span = (Math.sqrt(area.count) / total) * Math.PI * 2
    const from = turn + gap / 2
    arcs.set(area.name, { from, to: Math.max(turn + span - gap / 2, from + 0.02), color: area.color, name: area.name })
    turn += span
  }
  return arcs
}

const MIN = 0.26

/**
 * Where notes sit, in a circle of radius 1. The hubs are placed from the graph
 * alone, so using a note never moves another; a used note that is not a hub is
 * fitted in around them.
 */
export function layoutDots(graph: Graph, extra: string[]): Map<number, Dot> {
  const arcs = arcsOf(graph)
  const top = Math.max(1, ...graph.notes.map(note => note.degree))
  const home = (i: number): Dot => {
    const note = graph.notes[i]!
    const arc = arcs.get(note.area) ?? arcs.get('other')!
    const angle = arc.from + (arc.to - arc.from) * (0.08 + 0.84 * jitter(note.path))
    const r = 0.3 + 0.55 * (1 - Math.sqrt(note.degree / top)) + 0.12 * jitter(`${note.path}r`)
    return { x: r * Math.sin(angle), y: -r * Math.cos(angle) }
  }
  const keepIn = (dot: Dot) => {
    const d = Math.hypot(dot.x, dot.y)
    if (d > 0.86) {
      dot.x *= 0.86 / d
      dot.y *= 0.86 / d
    }
  }
  const apart = (a: Dot, b: Dot, shareA: number) => {
    const dx = b.x - a.x || 0.001
    const dy = b.y - a.y
    const d = Math.hypot(dx, dy)
    if (d >= MIN) return
    const push = (MIN - d) / d
    a.x -= dx * push * shareA
    a.y -= dy * push * shareA
    b.x += dx * push * (1 - shareA)
    b.y += dy * push * (1 - shareA)
  }

  const hubs = pick(graph, [], SHOWN_NOTES)
  const places = new Map(hubs.map(i => [i, home(i)]))
  const dots = [...places.values()]
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) apart(dots[i]!, dots[j]!, 0.5)
    dots.forEach(keepIn)
  }
  for (const path of [...extra].sort()) {
    const i = graph.notes.findIndex(note => note.path === path)
    if (i < 0 || places.has(i)) continue
    const dot = home(i)
    for (let round = 0; round < 30; round++) {
      for (const other of dots) apart(other, dot, 0)
      keepIn(dot)
    }
    places.set(i, dot)
  }
  return places
}

/** One reading under the map's title: the metric in pixel letters ("5H"), its value bold, a grey detail after it. */
export type UsagePart = { label: string; value: string; detail: string; isHigh: boolean }

export type Scene = {
  /** How long this session has run, as "2h 14m": shown under your Myco-Brawn's pocket as time together. */
  together?: string
  /** Your Myco-Brawn's name, tagged at the right of the title (in full where there is room, else the first name);
   * without one, the panel's own name. */
  pal?: string
  /** The plan's limits and the prompt cache, drawn under the title. */
  usage?: UsagePart[]
  used: Used[]
  /** What Claude is doing while it works, for the big crab's pose; at rest it idles. */
  activity?: Motion
  /** Seconds since the tool in hand was picked: the cap lifts and it comes out once. */
  toolOut?: number
  /** Seconds since a scratch under the cap began, at rest. */
  scratch?: number
  /** Notes touched in the current turn, in the order first touched. */
  trail: string[]
  isRunning: boolean
  isStill: boolean
  /** Height over width of the drawing. */
  /** The drawing's size in pane pixels: text keeps its size, the colony takes what is left. */
  width: number
  height: number
  now: number
  label: (path: string) => string
  title: string
  notes: number | undefined
  checkedAt: string
  toLookAt: number | undefined
  /** When the last turn ended, for what grew to draw back. */
  endedAt?: number
  /** What the person asked in this turn, "" when not known. */
  ask: string
  /** Where the crab has been sent, oldest first: kept by the caller, only ever added to. */
  steps?: Step[]
  fresh?: { text: string; isStale: boolean }
  /** The latest commits, newest first, with their age. */
  changes?: { subject: string; age: string }[]
  /** While the person types and Claude rests: how far along its line the caret is, 0 to 1, for the big crab to watch. */
  typing?: number
  /** A turn has ended and the person has done nothing since: the big crab shows it is ready for them. */
  isReady?: boolean
  /** How your Myco-Brawn feels at rest: tired, wilting, cold (from the plan's limits and the cache). */
  mood?: Mood
  /** A snack the person gave it by holding the right button: seconds since it began, and whether it is refused. */
  snack?: { since: number; isRefused: boolean; crumbs?: number }   // crumbs: the seed of the crumbs it will leave on the floor (they fall in the bites and stay); none: nothing falls
  /** Rot left in its pocket after work, for the left button: `seed` picks its shape; `cleaning` is seconds since
   * the button sent it to clean it up. */
  mess?: { kind?: MessKind; seed: number; cleaning?: number }
}

const VERB: Record<Used['use'], string> = { edited: 'Editing', read: 'Reading', searched: 'Searching', shell: 'Shell on' }
const DONE: Record<Used['use'], string> = { edited: 'Last edited', read: 'Last read', searched: 'Last searched', shell: 'Last in shell' }

export const INK = '#e6e9f2'
export const SOFT = '#8d94a8'
const THREAD = '#7fae8a'

export const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
/** A hover tooltip with the whole text, for a drawing shown with `isInteractive`. */
export const tip = (full: string | undefined, shown: string): string =>
  full !== undefined && full !== shown ? `<title>${esc(full)}</title>` : ''
/** A line of text; given the `full` text it was cut from, hovering it shows that. */
export const words = (x: number, y: number, text: string, size: number, fill: string, extra = '', full?: string): string =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}" ${extra}${tip(full, text) ? ' data-tip=""' : ''}>${tip(full, text)}${esc(text)}</text>`

/**
 * The tooltips of a map drawing alone, each over its text and invisible: drawn on top of the map in an
 * interactive frame. The map itself stays an image, since a frame flashes each time its drawing changes,
 * and this changes only when the text does.
 */
export function tipsOf(svg: string): string {
  const head = svg.slice(0, svg.indexOf('>') + 1)
  const hits = (svg.match(/<(text|rect)\b[^>]*data-tip=""[^>]*>[\s\S]*?<\/\1>/g) ?? []).map(one =>
    one.replace(/ fill="[^"]*"/, ' fill="#000"').replace(/ stroke="[^"]*"/, '').replace(/^<(text|rect)\b/, '<$1 fill-opacity="0"'),
  )
  const from = svg.indexOf(GAZE_FROM)
  const looks = from < 0 ? '' : svg.slice(from + GAZE_FROM.length, svg.indexOf(GAZE_TO))
  return `${head}${looks}${hits.join('')}</svg>`
}
type Box = { x: number; y: number; w: number; h: number }

export type Strand = { area: string; from: Dot; via: Dot; to: Dot; depth: number; isTip: boolean }

/** One strand per area from the center, forking toward the edge, in a circle of radius 1. Fixed by the graph. */
export function strandsOf(graph: Graph): Strand[] {
  const out: Strand[] = []
  const polar = (angle: number, r: number): Dot => ({ x: r * Math.sin(angle), y: -r * Math.cos(angle) })
  for (const arc of arcsOf(graph).values()) {
    const span = arc.to - arc.from
    const middle = (arc.from + arc.to) / 2
    const j = (key: string) => jitter(`${arc.name}:${key}`)
    const add = (from: Dot, to: Dot, bend: number, depth: number, isTip: boolean) => {
      const via = { x: (from.x + to.x) / 2 - (to.y - from.y) * bend, y: (from.y + to.y) / 2 + (to.x - from.x) * bend }
      out.push({ area: arc.name, from, via, to, depth, isTip })
    }
    const grow = (angle: number, r: number, spread: number, depth: number, key: string) => {
      for (const side of [-1, 1]) {
        const k = `${key}${side}`
        const next = angle + side * spread * (0.45 + 0.5 * j(k))
        const far = Math.min(1.08, r + (depth === 3 ? 0.3 : depth === 2 ? 0.22 : 0.14) * (0.7 + 0.6 * j(`${k}r`)))
        add(polar(angle, r), polar(next, far), (j(`${k}b`) - 0.5) * 0.45, depth, depth === 1)
        if (depth > 1) grow(next, far, spread * 0.62, depth - 1, k)
      }
    }
    const turn = middle + (j('f') - 0.5) * 0.2
    add({ x: 0, y: 0 }, polar(turn, 0.42), (j('s') - 0.5) * 0.4, 4, false)
    grow(turn, 0.42, Math.min(0.55, span * 0.42), span > 0.6 ? 3 : 2, 'v')
  }
  return out
}

const along = ({ from, via, to }: Strand, t: number): Dot => ({
  x: (1 - t) * (1 - t) * from.x + 2 * (1 - t) * t * via.x + t * t * to.x,
  y: (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * via.y + t * t * to.y,
})

/**
 * Moves each note onto a strand of its area: the free spot nearest to where it
 * would sit. Notes are seated in the order given, so a later one moves no earlier one.
 */
export function seat(graph: Graph, places: Map<number, Dot>): Map<number, Dot> {
  const arcs = arcsOf(graph)
  const strands = strandsOf(graph)
  const taken: Dot[] = []
  const out = new Map<number, Dot>()
  for (const [i, wanted] of places) {
    const area = arcs.has(graph.notes[i]!.area) ? graph.notes[i]!.area : 'other'
    const spots = strands
      .filter(strand => strand.area === area)
      .flatMap(strand => [0.25, 0.5, 0.75, 1].map(t => along(strand, t)))
      .filter(spot => Math.hypot(spot.x, spot.y) >= 0.3)
    const gap = (spot: Dot) => Math.min(9, ...taken.map(other => Math.hypot(spot.x - other.x, spot.y - other.y)))
    const off = (spot: Dot) => Math.hypot(spot.x - wanted.x, spot.y - wanted.y)
    const free = spots.filter(spot => gap(spot) >= 0.17)
    const best = free.length > 0 ? free.sort((a, b) => off(a) - off(b))[0] : spots.sort((a, b) => gap(b) - gap(a))[0]
    const dot = best ?? wanted
    taken.push(dot)
    out.set(i, dot)
  }
  return out
}

/** The words before your Myco-Brawn's name at the right of the title: one a day (MST), so it does not change between redraws. */
const PAL_TAGS = ['with', 'ft.', 'w/', 'tended by', 'starring']

/** "ft. MOSSY CRUMB" (or "via MYCO-PANEL" without a name) at the right of the title, where the whole title leaves room. */
function palTag(scene: Scene, w: number, titleW: number): string {
  const day = Math.floor((scene.now - 7 * 3_600_000) / 86_400_000)
  const word = scene.pal ? PAL_TAGS[((day % PAL_TAGS.length) + PAL_TAGS.length) % PAL_TAGS.length]! : 'via'
  const full = scene.pal?.trim().replace(/\s+/g, ' ').toUpperCase()
  const names = full ? [full, full.split(' ')[0]!] : ['MYCO-PANEL']
  for (const name of names) {
    const nameW = canSpell(name) ? spellWidth(name, SECTION) : name.length * 8
    if (2 + titleW + 16 + word.length * 7.4 + 6 + nameW > w - 2) continue
    const x = w - 2 - nameW
    return `<text x="${n(x - 6)}" y="16" font-size="13" fill="${SOFT}" text-anchor="end">${esc(word)}</text>` + heading(x, 16, name, SECTION, LIGHT)
  }
  return ''
}

/** A heading in pixel letters; a name they cannot spell keeps the ordinary font. */
export const heading = (x: number, y: number, text: string, u: number, fill: string): string =>
  canSpell(text) ? spell(x, y, text, u, fill) : words(x, y, text, u * 8, fill, 'font-weight="800"')

/** How much of each side the sponge takes. */
const RIM = 18
/** Below this height the sponge would crush the map, so it is left out. */
const LOWEST = 120

/** The sponge around the map, its mushrooms, and what moves on it. */
function framed(scene: Scene, area: Box, active: Dot | undefined, loop: (seconds: number, offset?: number) => string, coarse: number): { back: string; front: string } {
  const { w, h } = area
  const frame = sponge(w, h, false, coarse)
  const small = Math.min(1, Math.max(0.55, Math.min(w, h) / 380))
  const u = (size: number) => size * small
  const foot = h - frame.line - 8
  const mushrooms =
    rooted(30 * small + 8, foot, u(3.9), 'big') +
    rooted(72 * small + 8, foot + 1, u(3.1), 'small', LIGHT) +
    rooted(w - 22 * small - 10, foot, u(3.8), 'small') +
    rooted(w - frame.line - 8, 40 * small + 12, u(3.1), 'small', LIGHT, -90)
  const caps = [
    { x: 30 * small + 8, y: foot - u(36) },
    { x: w - 22 * small - 10, y: foot - u(24) },
    { x: 72 * small + 8, y: foot - u(20) },
  ]
  let moving = ''
  if (!scene.isStill) {
    const since = scene.endedAt === undefined ? SETTLE_MS : scene.now - scene.endedAt
    if (scene.isRunning) {
      const to = active && { x: active.x - area.x, y: active.y - area.y }
      moving = growing(frame, w, h, loop) + (to ? feeding(frame, w, h, to, loop) : '')
    } else if (since >= 0 && since < SETTLE_MS) moving = settling(frame, w, h, since)
    moving += idle(frame, caps, loop)
  }
  const place = (body: string) => `<g transform="translate(${n(area.x)} ${n(area.y)})">${body}</g>`
  return { back: place(frame.body), front: place(mushrooms + moving) }
}

/**
 * The colony in `area`, kept square when the area is much wider or taller than it is, with the big
 * crab at rest in the room left beside or below it.
 */
/** The big crab's pose for what Claude is doing. */
export const WORKING = { thinking: 'think', reading: 'used', searching: 'look', editing: 'changes', shell: 'links', water: 'water', typing: 'laptop', gear: 'gear' } as const

/** Where the big crab was last drawn on the map, in pane pixels: the panel lays a click area over it. */
/** What the pocket adds around the crab, in crab pixels: its canvas margin, the screen's, and the shell (half-size pixels). */
/** The line under the pocket, in map units. */
const TOGETHER_H = 18
const POCKET_U = { cols: 2 + 1 + 5, rows: 2 + 1 + 10 }

/** The colony in the latest map drawing, in map units, for the blurred view behind your Myco-Brawn in its pocket. */
let backdrop:
  | { threads: { color: string; bits: Bits }[]; dots: { x: number; y: number; r: number; color: string }[]; at: Dot; route?: { t: number; p: Dot }[]; landings?: Landing[] }
  | undefined

/** How much the view in the pocket magnifies the map. */
const BEHIND_ZOOM = 2.2

/**
 * The map around where the crab stands, magnified and out of focus, in big soft pixels: what would be behind your
 * Myco-Brawn. `screen` is the pocket's screen in screen pixels, `k` screen pixels to a map unit, `b` the pixel size.
 */
function behind(screen: Box, k: number, b: number, pad = { l: 0, r: 0, t: 0, b: 0 }, zoom = BEHIND_ZOOM): string {
  if (!backdrop) return ''
  const shown = { cols: Math.floor(screen.w / b), rows: Math.floor(screen.h / b) }
  if (shown.cols < 2 || shown.rows < 2) return ''
  // Wider than the screen by `pad` blocks each side, for the view to slide in; the screen clips it.
  const cols = shown.cols + pad.l + pad.r
  const rows = shown.rows + pad.t + pad.b
  const ox = screen.x + (screen.w - shown.cols * b) / 2 - pad.l * b
  const oy = screen.y + (screen.h - shown.rows * b) / 2 - pad.t * b
  // Map units to a block: the crab's spot sits a little below the middle, where it stands.
  const per = b / k / zoom
  const [mx, my] = [backdrop.at.x - (shown.cols / 2 + pad.l) * per, backdrop.at.y - (shown.rows * 0.62 + pad.t) * per]
  const weight = new Map<number, Map<string, number>>()
  const add = (i: number, j: number, color: string, w: number) => {
    if (i < 0 || j < 0 || i >= cols || j >= rows) return
    const key = j * cols + i
    let one = weight.get(key)
    if (!one) weight.set(key, (one = new Map()))
    one.set(color, (one.get(color) ?? 0) + w)
  }
  // Each pixel spreads over its block and, fainter, the blocks around: out of focus.
  const spread = (x: number, y: number, color: string, w: number) => {
    const [i, j] = [Math.floor((x - mx) / per), Math.floor((y - my) / per)]
    add(i, j, color, w)
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) add(i + di, j + dj, color, w * 0.35)
  }
  for (const { color, bits } of backdrop.threads)
    for (const key of bits.keys()) {
      const i = key % 4096
      spread((i + 0.5) * PX, ((key - i) / 4096 + 0.5) * PX, color, 1)
    }
  for (const dot of backdrop.dots)
    for (let dy = -dot.r; dy <= dot.r; dy += per / 2)
      for (let dx = -dot.r; dx <= dot.r; dx += per / 2) if (dx * dx + dy * dy <= dot.r * dot.r) spread(dot.x + dx, dot.y + dy, dot.color, 3)
  // The strongest color in each block, in three dim levels: seen through the glass, never as bright as the map.
  const levels = [0.16, 0.28, 0.42]
  const buckets = new Map<string, Bits>()
  for (const [key, one] of weight) {
    const [color, w] = [...one].sort((a, b) => b[1] - a[1])[0]!
    const level = w >= 6 ? 2 : w >= 2.5 ? 1 : w >= 0.7 ? 0 : -1
    if (level < 0) continue
    const look = `${color} ${level}`
    let bits = buckets.get(look)
    if (!bits) buckets.set(look, (bits = new Map()))
    bits.set(Math.floor(key / cols) * 4096 + (key % cols), 0)
  }
  let out = ''
  for (const [look, bits] of buckets) {
    const [color, level] = look.split(' ')
    out += paint(bits, [color!], ox, oy, b, [levels[Number(level)]!])
  }
  return out
}

/** What the big crab is doing in a scene, as its motion: what Claude does while it works, else at rest. */
const doingMotion = (scene: Scene): Motion => (scene.isRunning && scene.activity && scene.activity in WORKING ? scene.activity : 'calm')

/** The pocket's big button in the latest map drawing, in pane pixels: a click there makes your Myco-Brawn wave. */
export let mapButton: { left: number; top: number; width: number; height: number } | undefined
/** The pocket's small buttons in the latest map drawing, in pane pixels: hold the right one for a snack; the left one
 * cleans up. */
export let mapLeft: { left: number; top: number; width: number; height: number } | undefined
export let mapRight: { left: number; top: number; width: number; height: number } | undefined

/** The pocket's outline in the latest drawing of it, in screen pixels. */
let lastPocket: Box | undefined

export let mapCrab: { left: number; top: number; width: number; height: number } | undefined

/** The big crab at rest, in idle, standing on the floor of `area`: at its right, or in the middle. */
function idleCrab(graph: Graph, scene: Scene, area: Box, align: 'right' | 'middle' = 'right', most = 10, spill = 0): string {
  // Sent to clean up while Claude works: it puts its work down, cleans as at rest, and is back at work once it is over.
  if (scene.isRunning && scene.mess?.cleaning !== undefined && scene.mess.cleaning < CLEAN_S)
    scene = { ...scene, isRunning: false, activity: undefined, toolOut: undefined, snack: undefined, scratch: undefined, isReady: false }
  // The map is drawn zoomed; the crab is drawn in screen pixels, so each of its pixels covers whole ones and no seam
  // shows between its parts.
  const k = scene.width / Math.round(scene.width / ZOOM)
  const box = { x: area.x * k, y: area.y * k, w: area.w * k, h: area.h * k }
  // As big as the box takes with every pose's canvas whole (what it holds reaches a pixel past each side), sized once in
  // screen pixels: sized in the map's units first and again here, it came out a size or two smaller.
  // It lives in its pocket: the pocket's pixels are half the crab's, its screen the crab's canvas and a pixel round.
  // Room under the pocket for the time together; at the smallest size it is left out.
  const sized = (under: number) =>
    Math.min(most, Math.floor(Math.min((box.w - 4) / (BIG.cols + POCKET_U.cols), (box.h - 8 - under) / (BIG.rows + POCKET_U.rows))))
  const roomy = scene.together !== undefined && sized(TOGETHER_H * k) >= 4
  const under = roomy ? TOGETHER_H * k : 0
  const u = sized(under)
  if (u < 3) return ''
  const [cw, ch] = [(BIG.cols + 2) * u, (BIG.rows + 2) * u]
  const d = Math.max(1, Math.floor(u / 2))
  const [sw, sh] = [Math.ceil(cw / d) + 2, Math.ceil(ch / d) + 2]
  const size = pocketSize(sw, sh)
  const px = align === 'middle' ? Math.round(box.x + (box.w - size.cols * d) / 2) : Math.round(box.x + box.w - size.cols * d)
  const py = Math.round(box.y + box.h - size.rows * d - 4 - under)
  // At work on the shell, in its pocket it harvests: the right button is drawn apart, to grow up into the screen.
  // At rest the person can give it the same snack (holding the right button), once; overfed, it refuses it.
  const snack = !scene.isStill && !scene.isRunning && scene.snack && scene.snack.since >= 0 && scene.snack.since < HARVEST.loop ? scene.snack : undefined
  const fixing = (!scene.isStill && scene.isRunning && scene.activity === 'shell') || snack !== undefined
  // Cleaning up the mess (the left button), at rest or in the middle of work (above).
  const cleaning = !scene.isStill && !scene.isRunning && !snack && scene.mess?.cleaning !== undefined && scene.mess.cleaning < CLEAN_S ? scene.mess.cleaning : undefined
  // A one-off (the snack, the cleaning) starts the crab's loops from its own beginning.
  const oneOff = snack?.since ?? cleaning
  const oneOffLength = snack ? HARVEST.loop : CLEAN_S
  const home = pocket(px, py, sw, sh, d, fixing)
  const glass = { x: home.screen.x + d, y: home.screen.y + d, w: (sw - 2) * d, h: (sh - 2) * d }
  const b = 2 * d
  // Parallax: when it walks it stays in the middle and the view slides the other way, in whole blocks. Its own
  // side-steps (searching) move it a block a step; the map crab's walk after a turn pans along that crab's route.
  const loopIn = scene.isStill ? undefined : (seconds: number) => `begin="-${n((scene.now / 1000) % seconds)}s" dur="${seconds}s" repeatCount="indefinite"`
  const route = canPan && !scene.isStill && backdrop?.route ? backdrop.route : undefined
  const pxPer = k * BEHIND_ZOOM
  // The view in two layers that slide at different rates: the floor under its feet is near and keeps pace with its
  // steps; the map behind is far, so it slides only part as far (parallax). `pan(f)` is the slide at rate `f`.
  const FAR = 0.4
  let pan = (_f: number) => ''
  let pad = { l: 3, r: 3, t: 1, b: 1 }
  // At rest with nothing to walk and nobody typing to it, now and then it strolls a few steps in its pocket.
  // Tired or wilting, it stays put.
  const drowsy = scene.mood?.wilting ? 'fading' : scene.mood?.tired ? 'drunk' : undefined
  const strolls = !scene.isRunning && scene.isReady !== true && scene.typing === undefined && !route && !drowsy && oneOff === undefined
  const motionHere: Motion = strolls ? 'strolling' : doingMotion(scene)
  if (route && backdrop) {
    const total = route[route.length - 1]!.t
    const pointAt = (t: number): Dot => {
      const k2 = route.findIndex(one => one.t >= t)
      if (k2 <= 0) return route[Math.max(0, k2)]!.p
      const [a, c] = [route[k2 - 1]!, route[k2]!]
      const f = c.t === a.t ? 1 : (t - a.t) / (c.t - a.t)
      return { x: a.p.x + (c.p.x - a.p.x) * f, y: a.p.y + (c.p.y - a.p.y) * f }
    }
    const frames: { t: number; dx: number; dy: number }[] = []
    for (let t = 0; t <= total; t += 120) {
      const p = pointAt(t)
      frames.push({ t, dx: Math.round((backdrop.at.x - p.x) * pxPer * 10) / 10, dy: Math.round((backdrop.at.y - p.y) * pxPer * 10) / 10 })
    }
    frames.push({ t: total, dx: 0, dy: 0 })
    // A frame like the one before adds nothing to a discrete step.
    for (let f = frames.length - 2; f > 0; f--) if (frames[f]!.dx === frames[f - 1]!.dx && frames[f]!.dy === frames[f - 1]!.dy) frames.splice(f, 1)
    const most = (f: (one: (typeof frames)[number]) => number) => Math.ceil(Math.max(0, ...frames.map(f)) / b) + 2
    pad = { l: Math.min(80, most(one => one.dx)), r: Math.min(80, most(one => -one.dx)), t: Math.min(40, most(one => one.dy)), b: Math.min(40, most(one => -one.dy)) }
    // Smooth, not in steps: only the crab moves in whole pixels, so everything round it glides.
    if (frames[frames.length - 1]!.t < total) frames.push({ t: total, dx: 0, dy: 0 })
    pan = f => `<animateTransform attributeName="transform" type="translate" values="${frames.map(one => `${n(one.dx * f)} ${n(one.dy * f)}`).join(';')}" keyTimes="${frames.map(one => (total ? Math.min(1, one.t / total) : 0).toFixed(4)).join(';')}" dur="${n(total / 1000)}s" fill="freeze"/>`
  } else if (loopIn) {
    const steps = walkOf(motionHere)
    if (steps && steps.length > 1) {
      const total = steps.reduce((sum, one) => sum + one[1], 0)
      // Each step the crab takes, the view glides the other way in a fifth of a second, eased, then holds.
      const gain = -u * (motionHere === 'strolling' ? 2 : 1)
      const keys: [number, number][] = [[0, steps[steps.length - 1]![0] * gain]]
      let at = 0
      steps.forEach((one, k2) => {
        const before = (k2 ? steps[k2 - 1]! : steps[steps.length - 1]!)[0] * gain
        if (k2) keys.push([at, before])
        keys.push([at + Math.min(0.22, one[1] * 0.8), one[0] * gain])
        at += one[1]
      })
      keys.push([total, steps[steps.length - 1]![0] * gain])
      // Wide enough that the view's edge never slides into sight.
      const far = Math.ceil(Math.max(...keys.map(one => Math.abs(one[1]))) / b) + 2
      pad = { ...pad, l: Math.max(pad.l, far), r: Math.max(pad.r, far) }
      const ease = keys.slice(1).map(() => '.4 0 .6 1').join(';')
      pan = f => `<animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines="${ease}" values="${keys.map(one => `${n(one[1] * f)} 0`).join(';')}" keyTimes="${keys.map(one => (one[0] / total).toFixed(4)).join(';')}" ${loopIn(Math.round(total * 100) / 100)}/>`
    }
  }
  // Drunk, the view sways and tilts round it; a little more of the map is drawn, so its edges stay out of sight.
  if (drowsy === 'drunk') pad = { l: pad.l + 2, r: pad.r + 2, t: pad.t + 2, b: pad.b + 2 }
  // The mat it walks on slides with the view: a speckle every few pixels.
  const floorBits: Bits = new Map()
  const floorFrom = -pad.l * 2 - 2
  const floorTo = Math.ceil(glass.w / d) + pad.r * 2 + 2
  for (let i = floorFrom; i < floorTo; i++) if (noise(i * 7.1) < 0.35) floorBits.set(i - floorFrom, 0)
  const floor = paint(floorBits, ['#55684f'], glass.x + floorFrom * d, home.screen.y + (sh - 1) * d, d)
  const clip = `pocket-glass-${Math.round(glass.x)}-${Math.round(glass.y)}`
  // At the laptop the view stays as it is: no zoom (the owner's choice, 2026-12-11).
  const scene_ = behind(glass, k, b, pad)
  // How the view looks when it is drowsy, smooth as everything but the pal. Tired: drunk, the view sways, tilts and
  // drifts, never quite still. Wilting: fading in and out, the view dims away under a pale haze and slowly comes back.
  const [gx, gy] = [n(glass.x + glass.w / 2), n(glass.y + glass.h / 2)]
  const eased = (k2: number) => `calcMode="spline" keySplines="${Array(k2).fill('.45 0 .55 1').join(';')}"`
  let daze = ''
  let haze = ''
  if (loopIn && drowsy === 'drunk')
    daze =
      `<animateTransform attributeName="transform" type="rotate" values="-1.4 ${gx} ${gy};1.6 ${gx} ${gy};-0.6 ${gx} ${gy};1 ${gx} ${gy};-1.4 ${gx} ${gy}" keyTimes="0;.27;.5;.76;1" ${eased(4)} ${loopIn(9.4)}/>` +
      `<animateTransform attributeName="transform" type="translate" additive="sum" values="0 0;${n(d * 0.9)} ${n(d * 0.4)};${n(-d * 0.6)} ${n(-d * 0.3)};${n(d * 0.3)} ${n(d * 0.5)};0 0" keyTimes="0;.3;.55;.8;1" ${eased(4)} ${loopIn(6.7)}/>`
  if (loopIn && drowsy === 'fading') {
    const fog = `${clip}-fog`
    const pulse = (values: string) => `<animate attributeName="opacity" values="${values}" keyTimes="0;.35;.55;.8;1" ${eased(4)} ${loopIn(8.6)}/>`
    daze = pulse('1;.3;.22;.85;1')
    haze =
      `<radialGradient id="${fog}" cx="50%" cy="55%" r="70%"><stop offset="0" stop-color="#e9e0f2" stop-opacity=".05"/><stop offset=".6" stop-color="#d9cde8" stop-opacity=".18"/><stop offset="1" stop-color="#0c0a12" stop-opacity=".75"/></radialGradient>` +
      `<rect x="${n(home.screen.x)}" y="${n(home.screen.y)}" width="${n(sw * d)}" height="${n(sh * d)}" fill="url(#${fog})" opacity="0">${pulse('0;.9;1;.2;0')}</rect>`
  }
  const view =
    `<clipPath id="${clip}"><rect x="${n(home.screen.x)}" y="${n(home.screen.y)}" width="${n(sw * d)}" height="${n(sh * d)}"/></clipPath>` +
    `<g clip-path="url(#${clip})"><g>${daze}<g>${pan(FAR)}${scene_}</g><g>${pan(1)}${floor}</g></g>${haze}</g>`
  // Its feet on the mycelium floor, in the middle of the screen.
  const x = Math.round(home.screen.x + (sw * d - BIG.cols * u) / 2)
  const y = home.screen.y + (sh - 1) * d - BIG.rows * u
  mapCrab = { left: x - u, top: y - u, width: cw, height: ch }
  lastPocket = { x: px, y: py, w: size.cols * d, h: size.rows * d }
  mapButton = { left: home.button.x, top: home.button.y, width: home.button.w, height: home.button.h }
  mapLeft = { left: home.left.x, top: home.left.y, width: home.left.w, height: home.left.h }
  mapRight = { left: home.right.x, top: home.right.y, width: home.right.w, height: home.right.h }
  const together = roomy
    ? `<text x="${n((px + (size.cols * d) / 2) / k)}" y="${n((py + size.rows * d) / k + 13)}" font-size="11" fill="${SOFT}" text-anchor="middle">together <tspan font-weight="700" fill="${INK}">${esc(scene.together!)}</tspan></text>`
    : ''
  const now = scene.now
  const loop = scene.isStill
    ? undefined
    : (seconds: number, offset = 0) =>
        // A one-off (a snack, a clean-up) plays its own length once and holds its last frame, so it never starts
        // over in the moment before the pocket is drawn back at rest.
        oneOff !== undefined && seconds === oneOffLength && offset === 0
          ? `begin="-${n(oneOff)}s" dur="${seconds}s" fill="freeze"`
          : `begin="-${n(((oneOff ?? now / 1000) + offset) % seconds)}s" dur="${seconds}s" repeatCount="indefinite"`
  // The landings the map's crab makes (the same moments and colours), else worked out without the map.
  const timeline = timelineOf(backdrop?.landings ?? crabLandings(graph, scene.steps ?? []), now, SEEP_MS)
  // The walk still to come (from now on); `timeline` also holds the landings still seeping in.
  const ahead = timeline.filter(one => one.t >= 0)
  const doing = scene.isRunning && scene.activity ? scene.activity : undefined
  const pose = fixing ? 'idle' : doing && doing in WORKING ? WORKING[doing as keyof typeof WORKING] : 'idle'
  // At rest with no walk to come, the crab watches: the caret while the person types, the pointer over the pane.
  // Done with nothing to walk, and the person not back yet: it waves, ready for them; it watches again once they are.
  const isReady = pose === 'idle' && !scene.isRunning && scene.isReady === true && ahead.length === 1
  // Not while it harvests: at rest the crab (and the cap in its claw) is drawn in the tooltips' frame, whose clock
  // started when that frame loaded, while the stem stays in the image on the map's clock; the two drifted apart, so
  // the stem and the cap grew and sank out of step, more or less depending on when the frame last loaded.
  // (Not while a colour is still seeping in: the watching crab in the frame would show it done at once.)
  // In a mood it shows it, and does not watch the pointer (the watching crab in the frame has no mood).
  // At work it keeps small signs of it (heavy lids, a spore, the dull cap); at rest it shows it in full.
  const mood = scene.mood
  const moody = !fixing && mood !== undefined && (mood.tired || mood.wilting || mood.chill !== undefined)
  const atRest = !fixing && cleaning === undefined && pose === 'idle' && loop !== undefined && timeline.length === 1 && !isReady && !moody
  const eyes = eyesAt('idle')
  const [ex, ey] = [x + eyes.col * u, y + eyes.row * u]
  // The prompt box is left of the pane and about level with its foot: the caret's start far left, its end near.
  const typed = atRest && scene.typing !== undefined ? toward(-40 - (1 - scene.typing) * 520 - ex, scene.height - 24 - ey) : undefined
  const resting = isReady ? 'ready' : mood?.wilting ? 'wilting' : mood?.tired ? 'tired' : strolls && !typed ? 'strolling' : 'calm'
  const crab = bigCrabWalk(x, y, u, pose, timeline, loop, snack?.isRefused ? 'refusing' : fixing ? 'harvesting' : cleaning !== undefined ? CLEANS[scene.mess?.kind ?? 'rot'] : doing ?? resting, typed, scene.toolOut, oneOff === undefined ? scene.scratch : undefined, true, mood)
  const scale = `scale(${(1 / k).toFixed(6)})`
  // At rest and not watching the caret, it watches the pointer: the whole crab is drawn in the tooltips' frame then,
  // its looks over it, so its eyes and body keep one clock. Drawn in the image under the frame and looks in the
  // frame, the two clocks started apart and the eyes lagged the body's hop.
  // Its own class, so the shell stays in the image when the crab moves into the tooltips frame.
  // The harvest, smooth round the crab's pixel steps: the button breaks in through the screen's floor beside the
  // crab, a little bigger, crumbs flying; it is picked into the claw, carried to the face and eaten in three bites;
  // the stub sinks back, and the button fades in again in its place. One loop with the crab's own, so the claw and the cap keep together.
  let cap = ''
  if (home.side && loop) {
    const H = HARVEST
    const P = H.loop
    const at = (col: number, row: number) => ({ x: x + col * u, y: y + row * u })
    const base = home.side.pivot
    const lift = base.y - home.side.top.y
    // Its foot just above the floor, a little right of the crab.
    const tip = at(25.5, 22.4)
    const bend = { x: (base.x + tip.x) / 2 + u, y: base.y - u }
    const curve = `M${n(base.x)} ${n(base.y)}Q${n(bend.x)} ${n(bend.y)} ${n(tip.x)} ${n(tip.y)}`
    // The stem in pixels: the curve stepped onto the button's pixel grid, one pixel at a time, never diagonally.
    const g = home.side.d
    const cellsOnCurve: [number, number][] = []
    for (let k = 0; k <= 96; k++) {
      const f = k / 96
      const at2: [number, number] = [
        Math.floor(((1 - f) ** 2 * base.x + 2 * (1 - f) * f * bend.x + f * f * tip.x - base.x) / g),
        Math.floor(((1 - f) ** 2 * base.y + 2 * (1 - f) * f * bend.y + f * f * tip.y - base.y) / g),
      ]
      const last = cellsOnCurve[cellsOnCurve.length - 1]
      if (last && last[0] === at2[0] && last[1] === at2[1]) continue
      if (last && last[0] !== at2[0] && last[1] !== at2[1]) cellsOnCurve.push([at2[0], last[1]])
      cellsOnCurve.push(at2)
    }
    const cx = (i: number) => n(base.x + (i + 0.5) * g)
    const cy = (j: number) => n(base.y + (j + 0.5) * g)
    const stairs = `M${cellsOnCurve.map(([i, j]) => `${cx(i)} ${cy(j)}`).join('L')}`
    const length = (cellsOnCurve.length - 1) * g
    const t = (s2: number) => (s2 / P).toFixed(4)
    const EASE = '.4 0 .6 1'
    const timing = loop(P)
    const spline = (keys: [number, string][], ease = EASE) =>
      `calcMode="spline" keySplines="${keys.slice(1).map(() => ease).join(';')}" values="${keys.map(one => one[1]).join(';')}" keyTimes="${keys.map(one => t(one[0])).join(';')}" ${timing}`
    // Out (a push, then a pop through the floor) and back down after it is eaten.
    const growth: [number, string][] = [[0, '0'], [0.35, '.25'], [H.grown, '1'], [H.sinks, '1'], [H.sunk, '0'], [P, '0']]
    const motion = `<animateMotion path="${curve}" keyPoints="${growth.map(one => one[1]).join(';')}" ${spline(growth)}/>`
    const R = REFUSED
    const refused = snack?.isRefused === true
    const stemDash = (width: number, color: string, dull = '') =>
      `<path d="${stairs}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="square" stroke-linejoin="miter" shape-rendering="crispEdges" stroke-dasharray="${n(length)} ${n(length + 4 * g)}"><animate attributeName="stroke-dashoffset" ${spline(growth.map(([s2, v]) => [s2, n(length * (1 - Number(v)))] as [number, string]))}/>` +
      (refused && dull ? `<animate attributeName="stroke" ${spline([[0, color], [R.withers, color], [R.withered, dull], [H.sunk, dull], [P, color]])}/>` : '') +
      '</path>'
    // Refused, the stem withers with the cap, then draws back under the floor.
    const stem = stemDash(g * 3, '#2a130c') + stemDash(g, '#e9d6bf', '#7d6c52')
    // Crumbs of the floor where it breaks through: they fly up and out and fade.
    const crumbs = [[-1.6, -2.4], [1.4, -2.8], [0.4, -3.4], [-0.6, -1.8]]
      .map(([dx, dy], k) => {
        const fly: [number, string][] = [[0, '0 0'], [0.55, '0 0'], [1.25, `${n(dx! * u)} ${n(dy! * u)}`], [P, `${n(dx! * u)} ${n(dy! * u)}`]]
        const fade: [number, string][] = [[0, '0'], [0.55, '0'], [0.6, '1'], [1.25, '0'], [P, '0']]
        return `<rect x="${n(tip.x - d / 2)}" y="${n(tip.y - d)}" width="${n(d)}" height="${n(d)}" fill="${k % 2 ? '#55684f' : CORAL}" opacity="0"><animateTransform attributeName="transform" type="translate" ${spline(fly, '.1 .7 .3 1')}/><animate attributeName="opacity" ${spline(fade)}/></rect>`
      })
      .join('')
    // Picked down by the claw, up to the face, eaten; back on the stub, unseen, to come back as the button.
    const claw = at(24.5, 18.6)
    const mouth = at(15.5, 18.6)
    const off = (p2: { x: number; y: number }) => `${n(p2.x - tip.x)} ${n(p2.y - tip.y)}`
    // Refused: pushed off a little by the claw, it droops as it withers, then sinks back.
    const carry = refused
      ? `<animateTransform attributeName="transform" type="translate" ${spline([
          [0, '0 0'], [R.pushed, '0 0'], [R.pushed + 0.3, `${n(u * 1.2)} 0`], [R.withered, `${n(u * 1.2)} ${n(u)}`], [H.sinks, `${n(u * 1.2)} ${n(u)}`], [H.sunk, '0 0'], [P, '0 0'],
        ])}/>`
      : `<animateTransform attributeName="transform" type="translate" ${spline([
          [0, '0 0'], [H.picked, '0 0'], [H.picked + 0.15, off(claw)], [H.toMouth, off(claw)], [H.toMouth + 0.2, off(mouth)], [H.bites[2] + 0.1, off(mouth)], [H.bites[2] + 0.15, '0 0'], [P, '0 0'],
        ])}/>`
    // Eaten in pixel bites, from the side at its mouth: each bite takes a third of its columns, all at once.
    const gone = H.bites[2] + 0.12
    const size = refused
      ? `<animateTransform attributeName="transform" type="scale" ${spline([
          [0, '1'], [H.grown, '1.5'], [R.withers, '1.5'], [R.withered, '1.15'], [H.sinks, '1.15'], [H.sunk, '1'], [P, '1'],
        ])}/>`
      : `<animateTransform attributeName="transform" type="scale" ${spline([
          [0, '1'], [H.grown, '1.5'], [gone - 0.01, '1.5'], [gone, '0'], [H.sunk, '0'], [H.sunk + 0.01, '1'], [P, '1'],
        ])}/>`
    // Withering: the dull brown cap over the fresh one, fading in; gone again once it is the button.
    const wilt = refused
      ? `<g opacity="0"><animate attributeName="opacity" ${spline([[0, '0'], [R.withers, '0'], [R.withered, '1'], [H.sunk - 0.2, '1'], [H.sunk, '0'], [P, '0']])}/>${home.side.withered}</g>`
      : ''
    const cols = [...new Set(home.side.cells.map(([cx2]) => cx2))].sort((a, b) => a - b)
    const third = (k: number) => new Set(cols.slice(Math.round((k * cols.length) / 3), Math.round(((k + 1) * cols.length) / 3)))
    const bitten = H.bites.map((at3, k) => {
      const these = third(k)
      // A bite's edge is ragged: the next column loses its top and bottom pixel too.
      const next = cols[Math.round(((k + 1) * cols.length) / 3)]
      const rows = home.side!.cells.filter(([cx2]) => cx2 === next).map(([, cy2]) => cy2)
      const ragged = k < 2 && rows.length > 2 ? [Math.min(...rows), Math.max(...rows)].map(cy2 => [next!, cy2] as [number, number]) : []
      const rects = [...home.side!.cells.filter(([cx2]) => these.has(cx2)), ...ragged].map(([cx2, cy2]) => `<rect x="${n(cx2 - 0.2)}" y="${n(cy2 - 0.2)}" width="${n(g + 0.4)}" height="${n(g + 0.4)}"/>`).join('')
      return `<g fill="#000" shape-rendering="crispEdges" visibility="hidden"><animate attributeName="visibility" calcMode="discrete" values="hidden;visible;hidden" keyTimes="0;${t(at3)};${t(gone)}" ${timing}/>${rects}</g>`
    })
    const xs = home.side.cells.map(([cx2]) => cx2)
    const ys = home.side.cells.map(([, cy2]) => cy2)
    const biteId = `bite${Math.round(base.x)}x${Math.round(base.y)}`
    const area = `x="${n(Math.min(...xs) - g)}" y="${n(Math.min(...ys) - g)}" width="${n(Math.max(...xs) - Math.min(...xs) + 3 * g)}" height="${n(Math.max(...ys) - Math.min(...ys) + 3 * g)}"`
    const biteMask = `<mask id="${biteId}" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="#fff"/>${bitten.join('')}</mask>`
    const mid = lift * 0.7
    // Eaten, nothing is left of the cap while the stub sinks; the button fades back in once it is down.
    const back = `<animate attributeName="opacity" ${spline([[0, '1'], [H.sunk, '1'], [H.sunk + 0.01, '0'], [H.sunk + 0.6, '1'], [P, '1']])}/>`
    // All of it in front of the crab, whose arms cover the floor: so it is held in the claw and eaten before the face.
    // Crumbs fall from its mouth in the bites. They land where the mess draws them and stay; a snack that leaves none drops none (ones that fell and faded looked like a flash).
    const seed = snack?.crumbs
    const floorY = y + BIG.rows * u
    const falling = refused || seed === undefined ? '' : floorCrumbs(seed, x, u, d, floorY)
      .map((one, k) => {
        const b3 = k % 3
        const start = H.bites[b3]! + 0.03 + Math.floor(k / 3) * 0.05
        const land = start + 0.55 + (one.top - mouth.y) / (8 * u) * 0.1
        const dx = mouth.x + (b3 - 1) * u - one.cx
        const dy = mouth.y - one.top
        const sideways = `<animateTransform attributeName="transform" type="translate" ${spline([[0, `${n(dx)} 0`], [start, `${n(dx)} 0`], [land, '0 0'], [P, '0 0']], '.2 .5 .6 1')}/>`
        const down = `<animateTransform attributeName="transform" type="translate" ${spline([[0, `0 ${n(dy)}`], [start, `0 ${n(dy)}`], [land, '0 0'], [P, '0 0']], '.5 0 1 .6')}/>`
        const shown: [number, string][] = [[0, '0'], [start, '0'], [start + 0.01, '1'], [P, '1']]
        return `<g opacity="0"><animate attributeName="opacity" calcMode="linear" values="${shown.map(v => v[1]).join(';')}" keyTimes="${shown.map(v => t(v[0])).join(';')}" ${timing}/><g>${sideways}<g>${down}${one.art}</g></g></g>`
      })
      .join('')
    cap = `${stem}${crumbs}<g>${motion}<g>${carry}<g transform="translate(0 ${n(-mid)})"><g>${size}<g transform="translate(${n(-base.x)} ${n(-base.y + mid)})">${refused ? home.side.svg + wilt : `${biteMask}<g mask="url(#${biteId})"><g>${back}${home.side.svg}</g></g>`}</g></g></g></g></g>${falling}`
  }
  // Watering: the overgrowth, across the whole screen, its threads behind the crab, its mushrooms in front.
  let grown = { back: '', front: '' }
  if (pose === 'water') {
    const since = scene.toolOut !== undefined ? scene.toolOut - 0.55 * TOOL_OUT_S : undefined
    // It breaks out: past the screen and over the pocket's frame, into the room round the pocket (and `spill` more).
    const outer = { x: box.x - spill, y: box.y - spill, w: box.w + 2 * spill, h: box.h + spill }
    grown = overgrowth(glass, x + 30.5 * u, y + BIG.rows * u, u, since, loop !== undefined, 1, outer)
  }
  const mess = scene.mess ? messy(scene.mess.kind ?? 'rot', x, y, u, d, glass, scene.mess.seed, cleaning, !scene.isStill) : { back: '', front: '' }
  const shell = `<g class="pocket" transform="${scale}">${home.svg}${view}${grown.back}${mess.back}</g>${together}`
  if (atRest && typed === undefined)
    return shell + GAZE_FROM + `<g transform="${scale}">${crab}${cap}${mess.front}${looking(ex, ey, u, x, y, ahead[0]!.landed, loop)}</g>` + GAZE_TO
  return shell + `<g transform="${scale}">${crab}${cap}${grown.front}${mess.front}</g>`
}

/** What can be left in the pocket for the left button to clean up, and what leaves it. */
export type MessKind = 'rot' | 'bug' | 'crumbs' | 'cobweb' | 'knot' | 'puddle'

/** What your Myco-Brawn does to clean each mess up. */
export const CLEANS: Record<MessKind, Motion> = { rot: 'cleaning', cobweb: 'brushing', bug: 'flicking', crumbs: 'blowing', knot: 'tugging', puddle: 'stomping' }

const CRUMB_COLORS = ['#e0b877', '#b5874a', '#f3dcae']
/** The crumbs a snack leaves on the floor (13 of them, a seed's layout): the mess draws them and the bites let them fall to the same places. */
function floorCrumbs(seed: number, x: number, u: number, d: number, floor: number, count = 13) {
  const rnd = (salt: number) => noise(seed * 13.7 + salt)
  const from = x - u
  const span = (BIG.cols + 2) * u
  return Array.from({ length: 13 }, (_, k) => {
    const cx = from + ((k + 0.5) / 13) * span + (rnd(k * 2.3) - 0.5) * 2 * d
    const big = rnd(k * 5.1) < 0.4
    const bits: Bits = new Map()
    set(bits, 0, 0, k % 3)
    if (big) [[1, 0], [0, -1], [1, -1]].forEach(([c, r], m) => set(bits, c!, r! + 1, (k + m + 1) % 3))
    const top = floor - (big ? 2 : 1) * d - (rnd(k * 8.7) < 0.3 ? d : 0)
    return { cx, top, art: paint(bits, CRUMB_COLORS, cx, top, d), left: cx < x + (BIG.cols / 2) * u }
  }).slice(0, count)
}

/**
 * A mess in the pocket, drawn in the pocket's pixels, each in its own place, and how it goes when your Myco-Brawn
 * cleans it up (`cleaning` seconds in, timed to its `CLEANS` script):
 * - rot: a mound of dead mycelium by its left foot, still; swept off to the left in clumps.
 * - bug: a beetle crawling to and fro before its feet; bonked, it flips on its back and wiggles, then is flicked off
 *   and falls, spinning, out of the bottom of the pocket.
 * - crumbs: scattered over the whole floor; blown off both ways in gusts, tumbling.
 * - cobweb: in the screen's top-left corner, a spider bobbing on a thread; the spider runs off, the web is brushed.
 * - knot: a tangle on a thread dangling from the ceiling at the right, swaying; tugged taut till it snaps, one end
 *   flying up, the other dropping away.
 * - puddle: on the floor at the right, a ripple now and then; stomped three times, it splashes and shrinks away.
 * Back (behind the pal) and front (before its feet). The clean spot glints after.
 */
function messy(kind: MessKind, x: number, y: number, u: number, d: number, glass: Box, seed: number, cleaning?: number, alive = true): { back: string; front: string } {
  const rnd = (salt: number) => noise(seed * 13.7 + salt)
  const floor = y + BIG.rows * u
  const once = cleaning === undefined ? '' : `begin="-${n(cleaning)}s" dur="${CLEAN_S}s" fill="freeze"`
  const t = (s2: number) => (s2 / CLEAN_S).toFixed(4)
  // A smooth track of [time, value] keys over the clean-up.
  const track = (attr: string, keys: [number, string][], extra = '') => {
    const all: [number, string][] = [[0, keys[0]![1]], ...keys, [CLEAN_S, keys[keys.length - 1]![1]]]
    return `<animate${attr === 'opacity' ? '' : 'Transform'} attributeName="${attr === 'opacity' ? 'opacity' : 'transform'}"${attr === 'opacity' ? '' : ` type="${attr}"`} calcMode="spline" keySplines="${all.slice(1).map(() => '.4 0 .6 1').join(';')}" values="${all.map(k => k[1]).join(';')}" keyTimes="${all.map(k => t(k[0])).join(';')}" ${once}${extra}/>`
  }
  const loopFor = (sec: number) => `dur="${sec}s" repeatCount="indefinite"`
  const glints = (gx: number, gy: number, at: number) =>
    [0, 1, 2]
      .map(k => {
        const [cx, cy] = [gx + (k - 1) * 4 * d, gy - (k % 2) * 3 * d]
        const a = at + k * 0.25
        return `<g opacity="0">${track('opacity', [[a, '0'], [a + 0.25, '1'], [a + 0.7, '0']])}` +
          `<rect x="${n(cx - d / 2)}" y="${n(cy - 1.5 * d)}" width="${n(d)}" height="${n(3 * d)}" fill="${CREAM}"/><rect x="${n(cx - 1.5 * d)}" y="${n(cy - d / 2)}" width="${n(3 * d)}" height="${n(d)}" fill="${CREAM}"/></g>`
      })
      .join('')
  const fromArt = (rows: string[], colors: string[], left: number, top: number, cell = d) => {
    const bits: Bits = new Map()
    rows.forEach((row, r) => [...row].forEach((ch, c) => ch !== '.' && set(bits, c, r, Number(ch))))
    return paint(bits, colors, left, top, cell)
  }

  if (kind === 'rot') {
    const colors = ['#1d1a0e', '#4a481c', '#6d6a26', '#99953c', '#cfcb92', '#6b4f6e']
    const bits: Bits = new Map()
    const wide = 14 + Math.floor(rnd(1) * 4)
    const tops: number[] = []
    for (let c = 0; c < wide; c++) {
      const f = (c + 0.5) / wide - 0.5
      const tall = Math.max(1, Math.round((1 - 4 * f * f) * (5.5 + rnd(c * 3.1) * 2.5)))
      tops.push(tall)
      for (let r = 0; r < tall; r++) {
        const v = rnd(c * 5.3 + r * 2.9)
        set(bits, c, 9 - r, r === tall - 1 ? (v < 0.5 ? 2 : 3) : v < 0.25 ? 0 : v < 0.75 ? 1 : v < 0.9 ? 5 : 2)
      }
      if (rnd(c * 7.7) < 0.3) set(bits, c, 9 - tall + 1, 4)
    }
    for (const c of [2, Math.floor(wide / 2) + 1, wide - 3]) {
      if (rnd(c * 4.4) < 0.25) continue
      const stalk = 1 + Math.floor(rnd(c * 6.1) * 2)
      for (let r = 0; r < stalk; r++) set(bits, c, 9 - tops[c]! - r, 3)
      set(bits, c, 9 - tops[c]! - stalk, 0)
      set(bits, c + 1, 9 - tops[c]! - stalk, 5)
    }
    const [left, top] = [x + 9 * u - wide * d, floor - 10 * d]
    if (cleaning === undefined) return { back: '', front: paint(bits, colors, left, top, d) }
    // Swept off to the left in clumps of three columns, the nearest first.
    const groups = Math.ceil(wide / 3)
    let back = ''
    for (let k = 0; k < groups; k++) {
      const part: Bits = new Map()
      for (const [key, code] of bits) if (Math.floor((key % 4096) / 3) === groups - 1 - k) part.set(key, code)
      const at = CLEAN.from + ((CLEAN.gone - CLEAN.from - 0.5) * k) / Math.max(1, groups - 1)
      back += `<g>${track('translate', [[at, '0 0'], [at + 0.5, `${n(-3 * d)} ${n(d)}`]])}${track('opacity', [[at, '1'], [at + 0.5, '0']])}${paint(part, colors, left, top, d)}</g>`
    }
    return { back: '', front: back + glints(left + (wide * d) / 2, floor - 3 * d, CLEAN.gone) }
  }

  if (kind === 'bug') {
    // A beetle facing right: dark shell with a split and a sheen, a yellow head, feelers; two sets of legs that take
    // turns as it crawls.
    const colors = ['#0d0f0b', '#2f5428', '#5c9a45', '#b6ec8a', '#e3c95a']
    const shell = ['.........0.0', '...11111..0.', '..1223221.4.', '.122232214..', '.122232214..', '..1111111...']
    const legsA = ['............', '............', '............', '............', '............', '............', '..0..0..0...']
    const legsB = ['............', '............', '............', '............', '............', '............', '.0..0..0....']
    const [left, top] = [x + 17 * u, floor - 7 * d]
    const [cx, cy] = [left + 6 * d, top + 3.5 * d]
    const body = fromArt(shell, colors, left, top)
    const stepping = (a: string, b: string, sec: number) =>
      `<g>${alive ? `<animate attributeName="opacity" values="1;1;0;0;1" keyTimes="0;.45;.5;.95;1" ${loopFor(sec)}/>` : ''}${a}</g>` +
      (alive ? `<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;.45;.5;.95;1" ${loopFor(sec)}/>${b}</g>` : '')
    const legs = stepping(fromArt(legsA, colors, left, top), fromArt(legsB, colors, left, top), 0.4)
    if (cleaning === undefined) {
      // Crawling to and fro before its feet, now and then stopping to look about.
      const crawl = alive
        ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines=".4 0 .6 1;0 0 1 1;.4 0 .6 1;0 0 1 1" values="0 0;${n(-6 * d)} 0;${n(-6 * d)} 0;0 0;0 0" keyTimes="0;.35;.5;.85;1" ${loopFor(6)}/>`
        : ''
      const turn = alive
        ? `<animateTransform attributeName="transform" type="scale" calcMode="discrete" values="-1 1;1 1" keyTimes="0;.5" ${loopFor(6)}/>`
        : ''
      return { back: '', front: `<g>${crawl}<g transform="translate(${n(cx)} 0)"><g>${turn}<g transform="translate(${n(-cx)} 0)">${legs}${body}</g></g></g></g>` }
    }
    // Bonked at 1.3: it flips on its back, legs wiggling; flicked at 2.2, a little hop up, then it falls spinning
    // down past the floor and off the bottom of the screen.
    const flip = `<animateTransform attributeName="transform" type="rotate" calcMode="spline" keySplines="0 0 1 1;.3 0 .5 1;0 0 1 1;.2 .6 .4 1;0 0 1 1" values="0 ${n(cx)} ${n(cy)};0 ${n(cx)} ${n(cy)};180 ${n(cx)} ${n(cy)};180 ${n(cx)} ${n(cy)};720 ${n(cx)} ${n(cy)};720 ${n(cx)} ${n(cy)}" keyTimes="0;${t(1.3)};${t(1.5)};${t(2.2)};${t(3.2)};1" ${once}/>`
    const wiggle = `<animateTransform attributeName="transform" type="translate" values="0 0;0 ${n(-d / 2)};0 0" dur=".18s" begin="${n(1.5 - cleaning)}s" repeatCount="4"/>`
    const fly = track('translate', [[2.2, '0 0'], [2.45, `${n(3 * u)} ${n(-4 * u)}`], [2.75, `${n(5 * u)} ${n(2 * u)}`], [3.2, `${n(8 * u)} ${n(16 * u)}`]])
    const squash = `<rect x="${n(cx - 2 * d)}" y="${n(top - 3 * d)}" width="${n(4 * d)}" height="${n(d)}" fill="${CREAM}" opacity="0">${track('opacity', [[1.3, '0'], [1.35, '1'], [1.6, '0']])}</rect>`
    return {
      back: '',
      front: `<g>${fly}${track('opacity', [[3.0, '1'], [3.2, '0']])}<g>${flip}<g>${cleaning < 1.5 ? '' : wiggle}${legs}${body}</g></g></g>${squash}${glints(cx, floor - 2 * d, 3.1)}`,
    }
  }

  if (kind === 'crumbs') {
    // Crumbs over the whole floor, some big; in front of its feet.
    const crumbs = floorCrumbs(seed, x, u, d, floor)
    if (cleaning === undefined) return { back: '', front: crumbs.map(one => one.art).join('') }
    // Blown off both ways from 1.2, the nearest first, each in its own arc, tumbling, gone past the screen's edge.
    const mouth = x + 15.5 * u
    const front = crumbs
      .map((one, k) => {
        const room = one.left ? one.cx - glass.x - 2 * d : glass.x + glass.w - one.cx - 3 * d
        const away = (one.left ? -1 : 1) * Math.max(2 * d, Math.min(room, (6 + rnd(k * 3.3) * 6) * u))
        const lift = -(2 + rnd(k * 4.7) * 5) * u
        const at = 1.25 + Math.abs(one.cx - mouth) / (18 * u) * 0.6 + rnd(k) * 0.15
        const spin = (one.left ? -1 : 1) * 360
        return `<g>${track('translate', [[at, '0 0'], [at + 0.35, `${n(away * 0.5)} ${n(lift)}`], [at + 0.9, `${n(away)} ${n(lift * 0.4)}`]])}${track('opacity', [[at + 0.5, '1'], [at + 0.9, '0']])}` +
          `<g>${track('rotate', [[at, `0 ${n(one.cx)} ${n(one.top)}`], [at + 0.9, `${spin} ${n(one.cx)} ${n(one.top)}`]])}${one.art}</g></g>`
      })
      .join('')
    // Gusts: short pale streaks streaming out from its mouth both ways.
    const gusts = [-1, 1]
      .flatMap(side => [0, 1, 2].map(k => {
        const gy = y + (17 + k * 1.5) * u
        const at = 1.2 + k * 0.15
        return `<rect x="${n(mouth + side * 2 * u - (side < 0 ? 3 * u : 0))}" y="${n(gy)}" width="${n(3 * u)}" height="${n(d / 2)}" fill="#e6eef7" opacity="0">${track('opacity', [[at, '0'], [at + 0.15, '.8'], [at + 0.7, '0']])}${track('translate', [[at, '0 0'], [at + 0.7, `${n(side * 9 * u)} 0`]])}</rect>`
      }))
      .join('')
    return { back: '', front: front + gusts + glints(x + 15 * u, floor - 2 * d, 3.0) }
  }

  if (kind === 'cobweb') {
    const colors = ['#d9dde6', '#9aa0ae']
    const bits: Bits = new Map()
    for (let k = 0; k < 12; k++) {
      set(bits, k, 0, 1)
      set(bits, 0, k, 1)
      if (k < 11) set(bits, k, k, 0)
      if (k < 11) set(bits, k, Math.floor(k / 2), 0)
      if (k < 6) set(bits, Math.floor(k / 2), k, 0)
    }
    for (const ring of [4, 8]) for (let k = 0; k <= ring; k++) set(bits, k, ring - k + (k > 0 && k < ring ? 1 : 0), 0)
    const [left, top] = [glass.x, glass.y]
    const web = paint(bits, colors, left, top, d)
    // A little spider on a thread from the web, bobbing.
    const [sx, sy] = [left + 6 * d, top + 6 * d]
    const spider =
      `<rect x="${n(sx + d)}" y="${n(sy)}" width="${n(d / 2)}" height="${n(5 * d)}" fill="#9aa0ae"/>` +
      fromArt(['0.0.0', '.111.', '01210', '.111.', '0.0.0'], ['#16121b', '#3a2f45', '#e2546b'], sx - d, sy + 5 * d)
    if (cleaning === undefined) {
      const bob = alive ? `<animateTransform attributeName="transform" type="translate" calcMode="spline" keySplines=".4 0 .6 1;.4 0 .6 1" values="0 0;0 ${n(2 * d)};0 0" keyTimes="0;.5;1" ${loopFor(2.6)}/>` : ''
      return { back: `<g opacity=".85">${web}</g><g>${bob}${spider}</g>`, front: '' }
    }
    // The spider runs off up the thread and out at the left as the claw comes; then the web is brushed into its corner.
    const run = `<g>${track('translate', [[0.5, '0 0'], [0.9, `0 ${n(-6 * d)}`], [1.3, `${n(-10 * d)} ${n(-6 * d)}`]])}${track('opacity', [[1.1, '1'], [1.3, '0']])}${spider}</g>`
    const brushed = `<g transform="translate(${n(left)} ${n(top)})"><g opacity=".85">${track('scale', [[CLEAN.from + 0.6, '1'], [CLEAN.gone, '.2']])}${track('opacity', [[CLEAN.from + 1.2, '1'], [CLEAN.gone, '0']])}<g transform="translate(${n(-left)} ${n(-top)})">${web}</g></g></g>`
    return { back: brushed + run, front: glints(left + 6 * d, top + 6 * d, CLEAN.gone) }
  }

  if (kind === 'knot') {
    // A tangle on a thread from the ceiling, at the right; it sways.
    const colors = ['#efe6d4', '#bfb193', '#857659']
    const ax = x + 27.5 * u
    const bits: Bits = new Map()
    let [c, r] = [4, 2]
    for (let k = 0; k < 70; k++) {
      set(bits, c, r, k % 7 === 0 ? 2 : k % 3 === 0 ? 1 : 0)
      const a = rnd(k * 1.9)
      if (a < 0.27) c = Math.min(8, c + 1)
      else if (a < 0.54) c = Math.max(0, c - 1)
      else if (a < 0.77) r = Math.max(0, r - 1)
      else r = Math.min(7, r + 1)
    }
    set(bits, 4, 8, 1)
    set(bits, 5, 9, 1)
    const threadLen = Math.max(9 * d, y + 9 * u - glass.y)
    const ballTop = glass.y + threadLen
    const ball = paint(bits, colors, ax - 6.75 * d, ballTop, 1.5 * d)
    const thread = (from: number, to: number) => `<rect x="${n(ax - d / 4)}" y="${n(from)}" width="${n(d / 2)}" height="${n(to - from)}" fill="${colors[0]}"/>`
    if (cleaning === undefined) {
      const sway = alive ? `<animateTransform attributeName="transform" type="rotate" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1" values="-5 ${n(ax)} ${n(glass.y)};5 ${n(ax)} ${n(glass.y)};-5 ${n(ax)} ${n(glass.y)}" keyTimes="0;.5;1" ${loopFor(3.4)}/>` : ''
      return { back: '', front: `<g>${sway}${thread(glass.y, ballTop + d)}${ball}</g>` }
    }
    // Grabbed at 1.1 and pulled down: it stretches taut and the tangle pulls out straight; at 2.1 it snaps, the top
    // flying up into the ceiling, the rest dropping away.
    const pull = `${n(ax)} ${n(glass.y)}`
    const stretch = track('scale', [[1.1, '1 1'], [2.05, '1 1.7']])
    const top = `<g>${track('translate', [[2.1, '0 0'], [2.5, `0 ${n(-threadLen)}`]])}${track('opacity', [[2.3, '1'], [2.5, '0']])}${thread(glass.y, glass.y + threadLen * 0.85)}</g>`
    const rest = `<g>${track('translate', [[2.1, '0 0'], [2.7, `${n(u)} ${n(3 * u)}`]])}${track('opacity', [[2.2, '1'], [2.6, '0']])}` +
      `<g transform="translate(${pull})"><g>${stretch}<g transform="translate(${n(-ax)} ${n(-glass.y)})">` +
      `<g>${track('opacity', [[1.3, '1'], [2.0, '0']])}${ball}</g>` +
      `<g opacity="0">${track('opacity', [[1.3, '0'], [2.0, '1']])}${thread(ballTop - d, ballTop + 10 * d)}</g>${thread(glass.y + threadLen * 0.85, ballTop)}</g></g></g></g>`
    const snap = `<g opacity="0">${track('opacity', [[2.08, '0'], [2.12, '1'], [2.4, '0']])}${fromArt(['1.1.1', '.....', '1...1', '.....', '1.1.1'], ['#000', CREAM], ax - 2.5 * d, glass.y + threadLen * 0.85 - 2.5 * d)}</g>`
    return { back: '', front: top + rest + snap + glints(ax, ballTop + 6 * d, 3.0) }
  }

  // The puddle: on the floor at the right, a ripple spreading now and then.
  const colors = ['#2c5f94', '#4f8fcb', '#a8d4f5']
  const wide = 22
  const bits: Bits = new Map()
  for (let c = 0; c < wide; c++) {
    const f = (c + 0.5) / wide - 0.5
    const deep = 1 - 4 * f * f > 0.55 ? 3 : 1 - 4 * f * f > 0.2 ? 2 : 1
    for (let r = 0; r < deep; r++) set(bits, c, 2 - r, r === deep - 1 ? (c % 6 === 2 ? 2 : 1) : 0)
  }
  const [left, top] = [x + 30 * u - wide * d, floor - 3 * d]
  const [cx, cy] = [left + (wide * d) / 2, floor - 1.5 * d]
  const pool = paint(bits, colors, left, top, d)
  const ripple = (begin: string, dur: string) =>
    `<ellipse cx="${n(cx + 2 * d)}" cy="${n(cy - d / 2)}" rx="${n(d)}" ry="${n(d / 3)}" fill="none" stroke="#cfe8fb" stroke-width="${n(d / 3)}" opacity="0">` +
    `<animate attributeName="rx" values="${n(d)};${n(8 * d)}" ${begin} ${dur}/><animate attributeName="ry" values="${n(d / 3)};${n(1.3 * d)}" ${begin} ${dur}/><animate attributeName="opacity" values="0;.8;0" keyTimes="0;.2;1" ${begin} ${dur}/></ellipse>`
  if (cleaning === undefined) return { back: '', front: pool + (alive ? ripple('begin="0s"', 'dur="3.2s" repeatCount="indefinite"') : '') }
  // Stomped at 0.9, 1.7 and 2.5: each splashes drops up and out, and it shrinks; the wet spot fades.
  const shrink = track('scale', [[0.9, '1 1'], [1.0, '.7 .8'], [1.7, '.7 .8'], [1.8, '.4 .6'], [2.5, '.4 .6'], [2.7, '0 0']])
  const back = `<g transform="translate(${n(cx)} ${n(cy)})"><g>${shrink}<g transform="translate(${n(-cx)} ${n(-cy)})">${pool}</g></g></g>`
  const drops = [0.9, 1.7, 2.5]
    .flatMap((at, m) =>
      [-2, -1, 1, 2].map(k => {
        const [dx, dy] = [k * (2 + m) * u * 0.8, -(3 + Math.abs(k) + rnd(k + m * 5) * 2) * u]
        return `<rect x="${n(cx - d / 2)}" y="${n(cy - d)}" width="${n(d)}" height="${n(d)}" fill="${colors[2]}" opacity="0">${track('opacity', [[at, '0'], [at + 0.02, '1'], [at + 0.55, '0']])}${track('translate', [[at, '0 0'], [at + 0.25, `${n(dx * 0.6)} ${n(dy)}`], [at + 0.55, `${n(dx)} ${n(dy * 0.2)}`]])}</rect>`
      }),
    )
    .join('')
  return { back: '', front: back + drops + glints(cx, floor - 2 * d, 2.9) }
}

/** The way from the eyes to a point `dx, dy` away, as GAZES counts it. */
const toward = (dx: number, dy: number) => GAZES[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8]

/** Where the crab watching the pointer starts and ends in a map drawing (the crab and its looks): only the tooltips' frame shows it. */
const GAZE_FROM = '<!--gaze-->'
const GAZE_TO = '<!--/gaze-->'

/**
 * The crab's eyes following the pointer, for the interactive frame alone: a wedge for each way it can look, out from
 * between its eyes, and over the crab itself a happy face. Hovering one shows that face; no redraw, nothing moves
 * when the pointer is off the pane.
 */
function looking(ex: number, ey: number, u: number, x: number, y: number, landed: string[], loop?: Parameters<typeof bigCrabLooks>[6]): string {
  const far = 5000
  const at = (angle: number) => `${n(ex + far * Math.cos(angle))} ${n(ey + far * Math.sin(angle))}`
  const wedges = GAZES.map((_, k) => {
    const a = (k * Math.PI) / 4
    return `<path class="z${k}" d="M${n(ex)} ${n(ey)}L${at(a - Math.PI / 8)}L${at(a + Math.PI / 8)}Z" fill="#000" fill-opacity="0"/>`
  }).join('')
  const self = `<circle class="z${GAZES.length}" cx="${n(ex)}" cy="${n(ey + 2 * u)}" r="${n(9 * u)}" fill="#000" fill-opacity="0"/>`
  const looks = [...GAZES, 'happy' as const]
  const style = `<style>.gz{display:none}${looks.map((_, k) => `.z${k}:hover~.g${k}`).join(',')}{display:inline}</style>`
  return style + wedges + self + bigCrabLooks(x, y, u, 'idle', landed, looks, loop)
}

/**
 * Whether two tooltip layers draw the same, apart from when their animations start. The frame reloads (and
 * flashes) when its markup changes; one that keeps its markup keeps its own clock, set when it loaded, which
 * runs on in step with the map's. So a layer that differs only in that keeps the one already shown.
 */
export const sameLayer = (a: string, b: string): boolean => a.replace(/ begin="[^"]*"/g, '') === b.replace(/ begin="[^"]*"/g, '')

/** A map drawing without the crab's looks, for the image under the tooltips' frame. */
export const mapOf = (svg: string): string => {
  const from = svg.indexOf(GAZE_FROM)
  return from < 0 ? svg : svg.slice(0, from) + svg.slice(svg.indexOf(GAZE_TO) + GAZE_TO.length)
}

/** The colony of areas with the notes inside it, drawn into `box`. */
function colony(graph: Graph, scene: Scene, area: Box, coarse: number): string {
  const { used, trail, now, label, isStill } = scene
  const rim = area.h < LOWEST ? 0 : RIM
  const box = { x: area.x + rim, y: area.y + rim, w: area.w - 2 * rim, h: area.h - 2 * rim }
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  // A small pane leaves out the note names. Areas are never named: their colors tell them apart.
  const named = box.w >= 320 && box.h >= 210
  const maxX = (box.w / 2 - 8) / 1.1
  const maxY = (box.h / 2 - 8) / 1.1
  // Neither way much longer than the other, however the pane is shaped.
  const rx = Math.max(30, Math.min(maxX, maxY * 1.35))
  const ry = Math.max(30, Math.min(maxY, maxX * 1.3))
  const grain = Math.min(1.35, Math.max(0.6, Math.min(rx, ry) / 140))
  const arcs = arcsOf(graph)
  const arcOf = (note: GraphNote) => arcs.get(note.area) ?? arcs.get('other')!
  const places = seat(
    graph,
    layoutDots(
      graph,
      // The notes in use, and every note the crab walks to: it lands only on notes on the map, and a note
      // coming onto the map later (when it is read again) would add a landing and change its colours at once.
      [...new Set([...used.slice(0, 6).map(one => one.path), ...(scene.steps ?? []).map(one => one.to)])],
    ),
  )
  const scaled = (p: Dot): Dot => ({ x: cx + p.x * rx, y: cy + p.y * ry })
  const at = (i: number): Dot => scaled(places.get(i)!)
  const top = Math.max(1, ...graph.notes.map(note => note.degree))
  const indexOf = (path: string) => graph.notes.findIndex(note => note.path === path)
  const active = used[0] ? indexOf(used[0].path) : -1
  const usedBy = new Map(used.map(one => [one.path, one]))
  const loop = (seconds: number, offset = 0) =>
    `begin="-${n((now / 1000 + offset) % seconds)}s" dur="${seconds}s" repeatCount="indefinite"`
  const lit = active >= 0 ? arcOf(graph.notes[active]!) : undefined

  let out = ''
  let tips = 0
  const strands = strandsOf(graph)
  const xy = (p: Dot) => `${n(scaled(p).x)} ${n(scaled(p).y)}`
  // Strands as stepped pixel threads, one set of pixels for each color and brightness.
  const threadsOf = new Map<string, Bits>()
  for (const strand of strands) {
    const arc = arcs.get(strand.area)!
    const bright = arc === lit
    // The trunk is thickest; each fork is finer.
    const wide = strand.depth === 4 ? (bright ? 3 : 2) : strand.depth >= 2 && bright ? 2 : 1
    const look = `${arc.color} ${bright ? 0.9 : 0.5}`
    let bits = threadsOf.get(look)
    if (!bits) threadsOf.set(look, (bits = new Map()))
    const [from, via, to] = [scaled(strand.from), scaled(strand.via), scaled(strand.to)]
    const curve = (t: number) => ({
      x: (1 - t) * (1 - t) * from.x + 2 * (1 - t) * t * via.x + t * t * to.x,
      y: (1 - t) * (1 - t) * from.y + 2 * (1 - t) * t * via.y + t * t * to.y,
    })
    trace(bits, curve, Math.hypot(via.x - from.x, via.y - from.y) + Math.hypot(to.x - via.x, to.y - via.y), wide, 0)
    if (!strand.isTip) continue
    const end = scaled(strand.to)
    out += `<rect x="${n(end.x - PX)}" y="${n(end.y - PX)}" width="${n(PX * 2)}" height="${n(PX * 2)}" fill="${arc.color}" opacity="${bright ? 1 : 0.65}"/>`
    const seed = jitter(`${strand.area}${xy(strand.to)}`)
    if (!isStill && tips < 9 && seed > 0.7) {
      tips++
      out += `<rect x="${n(end.x - PX)}" y="${n(end.y - PX)}" width="${n(PX * 2)}" height="${n(PX * 2)}" fill="${shade(arc.color, 0.5)}" opacity="0"><animate attributeName="opacity" values="0;1;0" ${loop(3.5 + 2 * seed, 4 * seed)}/></rect>`
    }
  }
  for (const [look, bits] of threadsOf) {
    const [color, opacity] = look.split(' ')
    out += paint(bits, [color!], 0, 0, PX, [Number(opacity)])
  }
  backdrop = { threads: [...threadsOf].map(([look, bits]) => ({ color: look.split(' ')[0]!, bits })), dots: [], at: { x: cx, y: cy } }
  out += cluster(cx, cy, 4, THREAD)

  const drawn = graph.links.filter(([a, b]) => places.has(a) && places.has(b))
  const weight = (i: number) => graph.notes[i]!.degree
  const keep = new Set<[number, number]>()
  for (const i of places.keys()) {
    drawn
      .filter(([a, b]) => a === i || b === i)
      .sort((x, y) => weight(y[0] + y[1] - i) - weight(x[0] + x[1] - i))
      .slice(0, i === active ? 6 : 2)
      .forEach(link => keep.add(link))
  }
  const threads: string[] = []
  const faint: Bits = new Map()
  const close: Bits = new Map()
  for (const [a, b] of keep) {
    const p = at(a)
    const q = at(b)
    const near = a === active || b === active
    // Two bends of different strength make a thread wander like a root.
    const bend = (jitter(`${a}-${b}`) - 0.5) * 0.55
    const turn = (jitter(`${b}-${a}`) - 0.5) * 0.55
    const dx = q.x - p.x
    const dy = q.y - p.y
    const path = `M${n(p.x)} ${n(p.y)}C${n(p.x + dx / 3 - dy * bend)} ${n(p.y + dy / 3 + dx * bend)} ${n(p.x + (2 * dx) / 3 - dy * turn)} ${n(p.y + (2 * dy) / 3 + dx * turn)} ${n(q.x)} ${n(q.y)}`
    threads.push(path)
    const c1 = { x: p.x + dx / 3 - dy * bend, y: p.y + dy / 3 + dx * bend }
    const c2 = { x: p.x + (2 * dx) / 3 - dy * turn, y: p.y + (2 * dy) / 3 + dx * turn }
    const curve = (t: number) => {
      const s = 1 - t
      return {
        x: s * s * s * p.x + 3 * s * s * t * c1.x + 3 * s * t * t * c2.x + t * t * t * q.x,
        y: s * s * s * p.y + 3 * s * s * t * c1.y + 3 * s * t * t * c2.y + t * t * t * q.y,
      }
    }
    // Links are dotted, so they read apart from the strands.
    trace(near ? close : faint, curve, Math.hypot(dx, dy) * 1.15, 1, 0, PX, near ? 2 : 3)
  }
  out += paint(faint, [THREAD], 0, 0, PX, [0.3]) + paint(close, [THREAD], 0, 0, PX, [0.8])
  if (!isStill) {
    const step = Math.max(1, Math.floor(threads.length / 4))
    for (let k = 0; k < 4 && k * step < threads.length; k++) {
      const timing = loop(7 + k, k * 2.3)
      out += `<rect x="-1.8" y="-1.8" width="3.6" height="3.6" fill="#b6f09a" opacity="0"><animateMotion path="${threads[k * step]}" ${timing}/><animate attributeName="opacity" values="0;.9;.9;0" ${timing}/></rect>`
    }
  }

  const steps = trail.map(indexOf).filter(i => places.has(i))
  if (steps.length > 1) {
    const way = steps.map((i, k) => `${k ? 'L' : 'M'}${n(at(i).x)} ${n(at(i).y)}`).join('')
    out += `<path d="${way}" fill="none" stroke="#e8df7a" stroke-width="1.2" stroke-dasharray="3 4" opacity=".7"/>`
  }

  const sizeOf = (i: number) =>
    (3 + 4 * Math.sqrt(graph.notes[i]!.degree / top) + (usedBy.has(graph.notes[i]!.path) ? 1.5 : 0)) * grain
  for (const i of places.keys()) {
    const note = graph.notes[i]!
    const p = at(i)
    const one = usedBy.get(note.path)
    const color = arcOf(note).color
    const r = sizeOf(i)
    const warmth = one?.at === undefined ? 0 : Math.max(0, 1 - (now - one.at) / GLOW_MS)
    if (warmth > 0) out += cluster(p.x, p.y, r + 5, color, 0.1 + 0.22 * warmth)
    // The fungi crab stands on the note in use.
    out += cluster(p.x, p.y, r, color, one ? 1 : 0.65, i)
    backdrop?.dots.push({ x: p.x, y: p.y, r, color })
    if (one?.use === 'edited') out += halo(p.x, p.y, r + 4, color)
  }

  // The crab waits in the middle, in its own colours, until a turn has used notes; when the turn ends it walks
  // to them in order, taking on a little of each note's color as it lands. While Claude works it stays put and bobs: a loop looks the same however often the
  // app shows a drawing again, where a walk would restart.
  {
    const foot = (i: number): Dot => ({ x: at(i).x, y: at(i).y + 10 * grain })
    const middle = { x: cx, y: cy + 10 * grain }
    const spot = (path: string): Dot | undefined => {
      if (path === '') return middle
      const k = indexOf(path)
      return places.has(k) ? foot(k) : undefined
    }
    const blink = isStill ? undefined : loop(4.5, 1.3)
    const legs = legsOf([{ to: '', at: -Infinity, n: -1 }, ...(scene.steps ?? []).map((one, k) => ({ ...one, n: one.n ?? k }))], spot)
    // Each note it lands on paints one part of it in that note's area color: it soaks up what it read.
    const colorOf = (path: string) => arcOf(graph.notes[indexOf(path)]!).color
    const lookAt = (t: number) => soaked(placed(legs.filter(leg => leg.end <= t).map(leg => ({ at: leg.end, color: colorOf(leg.path), n: leg.n }))))
    const look = lookAt(now)
    const still = isStill ? (active >= 0 && places.has(active) ? foot(active) : middle) : undefined
    const way = still ? [{ t: 0, p: still }] : legs.length ? route(legs, now) : [{ t: 0, p: middle }]
    // Behind your Myco-Brawn in its pocket: where the map's crab ends up.
    if (backdrop) {
      backdrop.at = way[way.length - 1]!.p
      // Its walk still to come, for the view in the pocket to pan along.
      backdrop.route = way.length > 1 ? way : undefined
      // When the map's crab lands on each note, for your Myco-Brawn to soak up the same colours at the same moments.
      backdrop.landings = legs.map(leg => ({ at: leg.end, color: colorOf(leg.path), n: leg.n }))
    }
    if (way.length === 1) {
      const p = way[0]!.p
      const bob =
        scene.isRunning && !isStill
          ? `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="0 0;0 ${n(-1.2 * grain)}" ${loop(1.2)}/>`
          : ''
      out += `<g transform="translate(${n(p.x)} ${n(p.y)})"><g>${bob}${crab(0, 0, 2.1 * grain, look, blink)}</g></g>`
    } else {
      // One path from where the crab is now through the steps still to come, so nothing jumps.
      const total = way[way.length - 1]!.t
      const values = way.map(one => `${n(one.p.x)},${n(one.p.y)}`).join(';')
      const times = way.map(one => (one.t / total).toFixed(4)).join(';')
      const bobs = legs
        .filter(leg => leg.end > now)
        .map(leg => {
          const from = Math.max(leg.start, now)
          return `<animateTransform attributeName="transform" type="translate" values="0 0;0 ${n(-1.6 * grain)};0 0" begin="${n((from - now) / 1000)}s" dur=".28s" repeatDur="${n((leg.end - from) / 1000)}s"/>`
        })
        .join('')
      // A crab for each landing still to come, each shown from when it lands, in the colors it has soaked up by then.
      const turns = [{ t: 0, look }, ...legs.filter(leg => leg.end > now).map(leg => ({ t: leg.end - now, look: lookAt(leg.end) }))]
      const crabs = turns
        .map((one, k) => {
          const next = turns[k + 1]
          if (turns.length === 1) return crab(0, 0, 2.1 * grain, one.look, blink)
          const show = k === 0 ? `values="1;0" keyTimes="0;${(next!.t / total).toFixed(4)}"` : next
            ? `values="0;1;0" keyTimes="0;${(one.t / total).toFixed(4)};${(next.t / total).toFixed(4)}"`
            : `values="0;1" keyTimes="0;${(one.t / total).toFixed(4)}"`
          return `<g opacity="${k === 0 ? 1 : 0}"><animate attributeName="opacity" calcMode="discrete" ${show} dur="${n(total / 1000)}s" fill="freeze"/>${crab(0, 0, 2.1 * grain, one.look, blink)}</g>`
        })
        .join('')
      out += `<g><animateMotion values="${values}" keyTimes="${times}" dur="${n(total / 1000)}s" fill="freeze"/><g>${bobs}${crabs}</g></g>`
    }
  }

  // Names for the latest used notes, where they do not run into each other; hovering one shows it whole.
  if (named) {
    const taken: (Dot & { half: number })[] = []
    for (const one of used.slice(0, 5)) {
      const i = indexOf(one.path)
      if (!places.has(i)) continue
      const p = at(i)
      // The crab stands above the note in use, so its name goes below.
      const y = i === active ? p.y + sizeOf(i) + 15 : p.y - sizeOf(i) - 7
      const whole = (label(one.path).split('/').pop() ?? '').replace(/\.md$/, '')
      const name = cut(whole, 24)
      const half = name.length * 3.2
      if (taken.some(t => Math.abs(t.x - p.x) < t.half + half + 4 && Math.abs(t.y - y) < 12)) continue
      taken.push({ x: p.x, y, half })
      out += words(p.x, y, name, 11, i === active ? INK : '#c3c9da', 'text-anchor="middle" stroke="#111420" stroke-width="3" stroke-linejoin="round" paint-order="stroke"', whole)
    }
  }
  if (!rim) return out
  const frame = framed(scene, area, active >= 0 && places.has(active) ? at(active) : undefined, loop, coarse)
  return frame.back + out + frame.front
}

/** How fast the crab walks, in drawing units a second, and the shortest and longest a step takes. */
const PACE = 70
const STEP = [0.8, 1.6] as const

/** A note the crab was sent to, and when that note was used. */
// `n`: its number in the whole session, kept when older steps are dropped, so each landing paints the same place of
// the crab however many came before (else trimming the log moved every colour to another place at once).
export type Step = { to: string; at: number; n?: number }
/** One walk between two notes, in clock milliseconds. */
export type Leg = { from: Dot; to: Dot; start: number; end: number; path: string; n: number }

/**
 * The crab's walks: each starts when its note was used, or when the walk before ends if that is later,
 * so fast reads queue up. Built from a log that only grows, so a walk once planned never changes.
 */
export function legsOf(steps: Step[], spot: (path: string) => Dot | undefined): Leg[] {
  const legs: Leg[] = []
  let here: Dot | undefined
  let free = -Infinity
  steps.forEach((step, k) => {
    const to = spot(step.to)
    if (!to) return
    if (here && (here.x !== to.x || here.y !== to.y)) {
      const dur = Math.min(STEP[1], Math.max(STEP[0], Math.hypot(to.x - here.x, to.y - here.y) / PACE)) * 1000
      const start = Math.max(step.at, free)
      legs.push({ from: here, to, start, end: start + dur, path: step.to, n: step.n ?? k })
      free = start + dur
    }
    here = to
  })
  return legs
}

/**
 * When the crab surely lands on each note it was sent to, and that note's color, oldest first, as the map
 * walks them (a note again straight after itself is no new landing). Used where the map is not drawn.
 */
export function crabLandings(graph: Graph, steps: Step[]): Landing[] {
  const areas = areasOf(graph)
  const colorOf = (area: string) => (areas.find(one => one.name === area) ?? areas.find(one => one.name === 'other'))?.color ?? PALETTE[0]!
  const out: Landing[] = []
  let here = ''
  let free = -Infinity
  steps.forEach((step, k) => {
    const note = graph.notes.find(one => one.path === step.to)
    if (!note || step.to === here) return
    free = Math.max(step.at, free) + STEP[1] * 1000
    out.push({ at: free, color: colorOf(note.area), n: step.n ?? k })
    here = step.to
  })
  return out
}

/** The colors of the notes the crab has landed on by `now`, oldest first. */
export const crabColors = (graph: Graph, steps: Step[], now: number): string[] => placed(crabLandings(graph, steps).filter(one => one.at <= now))

/** A landing: when, the note's colour, and its number in the session (which place of the crab it paints). */
export type Landing = { at: number; color: string; n: number }
/**
 * The colours in the places they paint: each at its number, the gaps empty, from a whole round of places, so
 * `soaked` paints each landing on the same place whichever older ones have been dropped.
 */
export function placed(landings: Landing[]): string[] {
  if (!landings.length) return []
  const base = Math.floor(landings[0]!.n / PLACES) * PLACES
  const out: string[] = []
  for (const one of landings) {
    while (out.length < one.n - base) out.push('')
    out.push(one.color)
  }
  return out
}

/**
 * The crab's colors now and at each landing still to come: `t` in milliseconds from now, the first at 0.
 * A drawing made from it paints the splotches one by one without being drawn again.
 */
export function crabTimeline(graph: Graph, steps: Step[], now: number): { t: number; landed: string[] }[] {
  return timelineOf(crabLandings(graph, steps), now)
}

/** The same from given landings; with `pastMs`, the landings that recent before it too, at times below 0. */
export function timelineOf(all: Landing[], now: number, pastMs = 0): { t: number; landed: string[] }[] {
  const landed = placed(all.filter(one => one.at <= now))
  const out = [{ t: 0, landed }]
  all.forEach((one, k) => one.at > now && out.push({ t: one.at - now, landed: placed(all.slice(0, k + 1)) }))
  if (!pastMs) return out
  // Landed a moment ago, still seeping in: each with what it had before, so a drawing made again goes on with it.
  const past: { t: number; landed: string[] }[] = []
  all.forEach((one, k) => {
    if (one.at > now || one.at <= now - pastMs) return
    if (!past.length) past.push({ t: one.at - now - 1, landed: placed(all.slice(0, k)) })
    past.push({ t: one.at - now, landed: placed(all.slice(0, k + 1)) })
  })
  return [...past, ...out]
}

/** The small crab's colors after those landings. */
export const crabLook = (graph: Graph, steps: Step[], now: number): Palette => soaked(crabColors(graph, steps, now))

/** A time by which every walk in `steps` has surely ended, whatever the distances: when to draw the crab at rest. */
export function settleAt(steps: Step[]): number {
  let free = -Infinity
  for (const step of steps) free = Math.max(step.at, free) + STEP[1] * 1000
  return free
}

/** Where the crab is at `now`, then each corner of its walks still to come, `t` in milliseconds from now. */
export function route(legs: Leg[], now: number): { t: number; p: Dot }[] {
  const begun = legs.filter(leg => leg.start <= now).pop()
  let p: Dot
  if (!begun) p = legs[0]!.from
  else if (now >= begun.end) p = begun.to
  else {
    const f = (now - begun.start) / (begun.end - begun.start)
    p = { x: begun.from.x + (begun.to.x - begun.from.x) * f, y: begun.from.y + (begun.to.y - begun.from.y) * f }
  }
  const way = [{ t: 0, p }]
  for (const leg of legs) {
    if (leg.end <= now) continue
    const last = way[way.length - 1]!
    // A walk that starts where and when the last one ended adds no corner.
    if (leg.start > now && leg.start - now > last.t) way.push({ t: leg.start - now, p: leg.from })
    way.push({ t: leg.end - now, p: leg.to })
  }
  return way
}

const colorIn = (graph: Graph, path: string | undefined): string => {
  const note = graph.notes.find(one => one.path === path)
  if (!note) return SOFT
  const arcs = arcsOf(graph)
  return (arcs.get(note.area) ?? arcs.get('other')!).color
}

const stem = (scene: Scene, path: string): string => (scene.label(path).split('/').pop() ?? '').replace(/\.md$/, '')

/** What is being read now, or was read last, and what it was for. */
function story(graph: Graph, scene: Scene, box: Box): string {
  const latest = scene.used[0]
  const note = latest ? graph.notes.find(one => one.path === latest.path) : undefined
  const color = colorIn(graph, latest?.path)
  const most = Math.floor((box.w - 28) / 5.9)
  const kicker = !latest ? 'Waiting' : scene.isRunning ? VERB[latest.use] : DONE[latest.use]
  const name = latest ? stem(scene, latest.path) : 'No note used yet'
  const place = latest ? scene.trail.indexOf(latest.path) + 1 : 0
  const meta = [box.w >= 230 ? note?.area : '', scene.isRunning && place > 0 ? `note ${place} of this turn` : ''].filter(Boolean).join(' · ')
  const why = latest?.why?.doing || note?.summary || ''
  const asked = latest?.why?.ask || scene.ask
  const lines = [asked ? `“${asked}”` : '', why].filter(Boolean)
  const top = [kicker, meta].filter(Boolean).join(' · ')
  let out =
    card(box.x, box.y, box.w, box.h) +
    `<path d="M${box.x + 8} ${box.y + 12}h4v${box.h - 24}h-4z" fill="${color}"/>` +
    words(box.x + 20, box.y + 17, cut(top, most), 11, SOFT, '', top) +
    words(box.x + 20, box.y + 36, cut(name, Math.floor((box.w - 28) / 9)), 15.5, INK, 'font-weight="700"', name)
  lines.forEach((line, k) => {
    const y = box.y + 53 + k * 15
    if (y <= box.y + box.h - 7) out += words(box.x + 20, y, cut(line, most), 11, k === 0 && asked ? '#b9c0d4' : SOFT, '', line)
  })
  return out
}

/** The notes before the current one, small, each fainter than the one above. */
function recent(graph: Graph, scene: Scene, box: Box, count: number): string {
  // Four or fewer fade as they always have; a longer list fades evenly to the same faint end.
  const fade = (k: number) => (count <= 4 ? [0.95, 0.68, 0.46, 0.32][k]! : 0.95 - (0.63 * k) / (count - 1))
  return scene.used
    .slice(1, 1 + count)
    .map((one, k) => {
      const y = box.y + 13 + k * NOTE_LINE
      const room = Math.floor((box.w - 68) / 6)
      return (
        `<g opacity="${n(fade(k))}">` +
        cluster(box.x + 10, y - 3.5, 4.2, colorIn(graph, one.path)) +
        words(box.x + 20, y, cut(stem(scene, one.path), room), 12, INK, '', stem(scene, one.path)) +
        words(box.x + box.w - 4, y, one.use === 'shell' ? 'shell' : one.use, 10.5, one.use === 'edited' ? '#ffb454' : SOFT, 'text-anchor="end"') +
        '</g>'
      )
    })
    .join('')
}

type Count = [value: string, name: string, color: string]

/** How the counts sit by the NOTES heading: on its line at the right ('row'), on two lines beside it ('beside'), the
 * used count beside it and the rest on the next line from the left ('wrap'), or on two lines under it ('under'); and whether "to look at" is shortened to "to look". */
type CountsForm = { place: 'row' | 'beside' | 'wrap' | 'under'; isShort: boolean }

/** How many lines the counts add below the heading's own. */
const countsExtra = (form: CountsForm): number => ({ row: 0, beside: 1, wrap: 1, under: 2 })[form.place]

function countsOf(scene: Scene, form: CountsForm): Count[] {
  const edited = scene.used.filter(one => one.use === 'edited').length
  const notes = scene.notes === undefined ? '…' : String(scene.notes)
  return [
    [String(scene.used.length), `of ${notes} used`, INK],
    [String(edited), 'edited', edited ? '#ffb454' : INK],
    [scene.toLookAt === undefined ? '…' : String(scene.toLookAt), form.isShort ? 'to look' : 'to look at', scene.toLookAt ? '#ffb454' : '#a6ec6c'],
  ]
}

/** The counts as lines: one, or the used count on the first and edited and to look at on the second. */
function countLines(scene: Scene, form: CountsForm): Count[][] {
  const all = countsOf(scene, form)
  if (form.place === 'row') return [all]
  return [all.slice(0, -2), all.slice(-2)]
}

/** About how wide a line of counts is: digits at 13.5, names at 11. */
const lineWidth = (line: Count[], gap: number): number =>
  line.reduce((sum, [value, name], k) => sum + value.length * 9 + 3 + name.length * 6.7 + (k ? gap : 0), 0)

/** The widest line of the counts. */
const totalsWidth = (scene: Scene, form: CountsForm): number =>
  Math.max(...countLines(scene, form).map(line => lineWidth(line, form.isShort ? 7 : 12)))

/** One line of counts ending at `x`. */
function totals(line: Count[], x: number, y: number, gap: number): string {
  const spans = line
    .map(
      ([value, name, color], k) =>
        `<tspan${k ? ` dx="${gap}"` : ''} font-size="13.5" font-weight="700" fill="${color}">${esc(value)}</tspan><tspan dx="3" font-size="11" fill="${SOFT}">${name}</tspan>`,
    )
    .join('')
  return `<text x="${n(x)}" y="${n(y)}" text-anchor="end">${spans}</text>`
}

/** The second line of counts, below the first. */
const COUNTS_LINE = 17

/** Pane pixels per drawing unit: the same at every pane size, so text and cards never grow with it. */
export const ZOOM = 1.1

/** The most characters the app takes in one drawing. */
export const LIMIT = 131072

// The map's four cells. The colony is always the first, at the top left; the big crab always the last, at the bottom
// right; the notes come before the changes. The colony wants a square, the crab about one; the two text cells take any
// shape, and grow by lines.

export type Cell = 'graph' | 'notes' | 'changes' | 'crab'
type Tree = Cell | { dir: 'row' | 'col'; kids: Tree[] }
type Dims = { w: number; h: number }
const across = (...kids: Tree[]): Tree => ({ dir: 'row', kids })
const down = (...kids: Tree[]): Tree => ({ dir: 'col', kids })

/** Every way the cells are tried, each read left to right, then top to bottom. */
const ARRANGEMENTS: Record<string, Tree> = {
  row: across('graph', 'notes', 'changes', 'crab'),
  grid: down(across('graph', 'notes'), across('changes', 'crab')),
  left: across('graph', down('notes', 'changes', 'crab')),
  leftPair: across('graph', down('notes', across('changes', 'crab'))),
  three: across('graph', down('notes', 'changes'), 'crab'),
  top: down('graph', across('notes', 'changes', 'crab')),
  topPair: down('graph', 'notes', across('changes', 'crab')),
  topWide: down('graph', across('notes', 'changes'), 'crab'),
  column: down('graph', 'notes', 'changes', 'crab'),
}

const GAP = 8
/** A text cell's heading line. */
const HEAD = 18
/** The size of a section's heading: between the counts' labels (1.2) and the title (1.8), so it divides the sections. */
const SECTION = 1.5
const NOTE_LINE = 19
const CHANGE_LINE = 17
/** The least each cell takes: the colony with room for its sponge, the notes their card, the changes two commits. */
const LEAST = { graph: { w: 120, h: 120 }, notes: { w: 230, h: HEAD + 74 }, changes: { w: 200, h: 29 + CHANGE_LINE + 4 } }
/** When even that does not fit: a smaller colony, and the notes cell down to its line of counts. */
const SQUEEZED = { ...LEAST, graph: { w: 60, h: 60 }, notes: { w: 180, h: 20 } }
type Least = typeof LEAST
/** Room for about three lines: the card and three earlier notes, or three commits. Room left over fills these first. */
const COMFORT: Least = { ...LEAST, notes: { w: 230, h: HEAD + 84 + 4 + 3 * 19 }, changes: { w: 200, h: 33 + 2 * 17 } }
/** The comfortable sizes for the arrangement being made: the notes taller when their counts take two lines. */
let comfort: Least = COMFORT

const cardOf = (box: Dims): number => (box.h - HEAD >= 84 + NOTE_LINE ? 84 : 70)
/** A wide notes cell has the earlier notes beside the card instead of under it. */
const isBeside = (box: Dims): boolean => box.w >= 560
/** How many earlier notes the notes cell has room for. */
function noteLines(box: Dims): number {
  if (box.h < HEAD + 70) return 0
  return Math.max(0, Math.floor((isBeside(box) ? box.h - HEAD : box.h - HEAD - cardOf(box) - 4) / NOTE_LINE))
}
/** How many commits the changes cell has room for, in one column. */
const changeLines = (box: Dims): number => (box.h < 33 ? 0 : Math.floor((box.h - 33) / CHANGE_LINE) + 1)
/** The size the big crab is drawn at in a cell, in screen pixels to its pixel (as `idleCrab` sizes it). */
const crabSize = (box: Dims): number => {
  const sized = (under: number) =>
    Math.min(10, Math.floor(Math.min((box.w * ZOOM - 4) / (BIG.cols + POCKET_U.cols), (box.h * ZOOM - 8 - under) / (BIG.rows + POCKET_U.rows))))
  // With the time together under the pocket, or at the smallest size without it.
  const u = sized(TOGETHER_H * ZOOM)
  return u >= 4 ? u : Math.min(3, sized(0))
}
/** The cell the big crab takes at size `u`. */
const crabCell = (u: number): Dims => ({
  w: Math.ceil(((BIG.cols + POCKET_U.cols) * u + 4) / ZOOM) + 1,
  h: Math.ceil(((BIG.rows + POCKET_U.rows) * u + 8) / ZOOM) + 1 + (u > 3 ? TOGETHER_H : 0),
})

const has = (t: Tree, cell: Cell): boolean => (typeof t === 'string' ? t === cell : t.kids.some(kid => has(kid, cell)))
function without(t: Tree, cell: Cell): Tree | undefined {
  if (typeof t === 'string') return t === cell ? undefined : t
  const kids = t.kids.map(kid => without(kid, cell)).filter((kid): kid is Tree => kid !== undefined)
  return kids.length === 0 ? undefined : kids.length === 1 ? kids[0] : { dir: t.dir, kids }
}
/** How the room left over is shared out: the notes a little more than the changes. */
const WEIGHT: Record<Cell, number> = { graph: 0, notes: 3, changes: 2, crab: 0 }
const weightOf = (t: Tree): number => (typeof t === 'string' ? WEIGHT[t] : t.kids.reduce((sum, kid) => sum + weightOf(kid), 0))

/** The least room a branch without the colony takes along `axis`. */
function need(t: Tree, axis: keyof Dims, crab: Dims, least: Least): number {
  if (typeof t === 'string') return t === 'crab' ? crab[axis] : least[t as Exclude<Cell, 'crab'>][axis]
  const each = t.kids.map(kid => need(kid, axis, crab, least))
  return (t.dir === 'row') === (axis === 'w') ? each.reduce((a, b) => a + b, 0) + GAP * (each.length - 1) : Math.max(...each)
}

/**
 * Lays `t` out in `box`: along each split, the branch with the colony takes `side`, the crab its own size, and the
 * text cells share the rest. False when a cell gets less than it needs.
 */
function split(t: Tree, box: Box, side: number, crab: Dims, least: Least, out: Partial<Record<Cell, Box>>): boolean {
  if (typeof t === 'string') {
    out[t] = box
    const want = t === 'crab' ? crab : least[t]
    return box.w >= want.w && box.h >= want.h
  }
  const axis = t.dir === 'row' ? 'w' : 'h'
  const fixed = t.kids.map(kid => has(kid, 'graph') || kid === 'crab')
  const sizes = t.kids.map((kid, i) => (has(kid, 'graph') ? side : kid === 'crab' ? crab[axis] : need(kid, axis, crab, least)))
  let extra = box[axis] - GAP * (t.kids.length - 1) - sizes.reduce((a, b) => a + b, 0)
  if (extra < 0) return false
  // First each text branch up to about three lines, in turn, then the rest shared by weight.
  t.kids.forEach((kid, i) => {
    if (fixed[i] || least === SQUEEZED) return
    const more = Math.min(extra, Math.max(0, need(kid, axis, crab, comfort) - sizes[i]!))
    sizes[i]! += more
    extra -= more
  })
  const weights = t.kids.map((kid, i) => (fixed[i] ? 0 : weightOf(kid)))
  const total = weights.reduce((a, b) => a + b, 0)
  // Room no text cell grows into goes to the last cell, the crab's corner.
  if (total > 0) weights.forEach((weight, i) => (sizes[i]! += Math.floor((extra * weight) / total)))
  // What rounding left, so the cells end at the room's edge.
  sizes[sizes.length - 1]! += box[axis] - GAP * (t.kids.length - 1) - sizes.reduce((a, b) => a + b, 0)
  let at = axis === 'w' ? box.x : box.y
  return t.kids.every((kid, i) => {
    const part = axis === 'w' ? { x: at, y: box.y, w: sizes[i]!, h: box.h } : { x: box.x, y: at, w: box.w, h: sizes[i]! }
    at += sizes[i]! + GAP
    return split(kid, part, side, crab, least, out)
  })
}

/**
 * How good a layout is. The colony's square side counts most; but the first three lines of each text cell and a crab
 * up to a middling size are each worth more than the colony room they take, so those come first. Later lines and a
 * bigger crab only take room nothing else wants.
 */
function worth(cells: Partial<Record<Cell, Box>>): number {
  const g = cells.graph!
  const short = Math.min(g.w, g.h)
  const long = Math.max(g.w, g.h)
  // The colony's oval uses a little more than a square; past that the room is lost to it.
  let v = 1.5 * short + 0.15 * (Math.min(long, short * 1.2) - short) - 0.8 * Math.max(0, long - short * 1.2)
  const lines = (count: number, first: number, most: number) => first * Math.min(3, count) + 4 * Math.max(0, Math.min(most, count) - 3)
  const { notes, changes, crab } = cells
  if (notes) v += (notes.h >= LEAST.notes.h ? 0 : -80) + lines(noteLines(notes), 32, 8) + 0.05 * Math.min(notes.w, 420)
  if (changes) v += lines(changeLines(changes), 30, 10) + 0.05 * Math.min(changes.w, 420)
  if (crab) {
    const u = crabSize(crab)
    // Your Myco-Brawn's pocket is worth a size or two over a little more map (the owner's choice, 2026-12-11).
    // ...but never by bending the colony out of its square.
    const bonus = long <= short * 1.2 ? 60 : 0
    v += 40 * Math.min(5, u) + bonus * Math.max(0, Math.min(7, u) - 4) + 12 * Math.max(0, Math.min(8, u) - 7) - (Math.max(crab.w, crab.h) > 2.2 * Math.min(crab.w, crab.h) ? 10 : 0)
  }
  return v
}

export type Arrangement = { name: string; cells: Partial<Record<Cell, Box>> }
const arranged = new Map<string, Arrangement>()
/** The last pick: kept unless another is clearly better, so dragging the pane's edge does not flip it back and forth. */
let lastPick = ''
const STAY = 12

/**
 * The best of the arrangements for a `width` by `height` room, cells placed from 0, 0. The four cells if they fit;
 * then without the crab; then without the changes; then the colony and a line of counts.
 */
export function arrange(width: number, height: number, countsTaller = 0): Arrangement {
  const key = `${width}x${height}+${countsTaller} ${lastPick}`
  const known = arranged.get(key)
  if (known) {
    lastPick = known.name
    return known
  }
  const room = { x: 0, y: 0, w: width, h: height }
  // A pane narrower than the notes' least takes them narrower, down to the squeezed width, and the changes with
  // them, so the cells still drop one at a time: the crab first, then the changes.
  const narrow = (most: number, least: number) => Math.max(least, Math.min(most, width))
  const fit: Least = {
    ...LEAST,
    notes: { h: LEAST.notes.h + countsTaller, w: narrow(LEAST.notes.w, SQUEEZED.notes.w) },
    changes: { ...LEAST.changes, w: narrow(LEAST.changes.w, SQUEEZED.notes.w) },
  }
  const tries: [drop: Cell[], least: Least][] = [
    [[], fit],
    [['crab'], fit],
    [['crab', 'changes'], fit],
    [['crab', 'changes'], SQUEEZED],
  ]
  comfort = { ...COMFORT, notes: { ...COMFORT.notes, h: COMFORT.notes.h + countsTaller } }
  let best: (Arrangement & { score: number }) | undefined
  for (const [drop, least] of tries) {
    for (const [name, full] of Object.entries(ARRANGEMENTS)) {
      const tree = drop.reduce<Tree | undefined>((t, cell) => t && without(t, cell), full)!
      const sizes = drop.includes('crab') ? [0] : [3, 4, 5, 6, 7, 8, 9, 10]
      for (const u of sizes) {
        const crab = u ? crabCell(u) : { w: 0, h: 0 }
        const most = Math.max(width, height)
        const step = Math.max(2, Math.ceil((most - least.graph.w) / 100))
        for (let side = least.graph.w; side <= most; side += step) {
          const cells: Partial<Record<Cell, Box>> = {}
          if (!split(tree, room, side, crab, least, cells)) continue
          const score = worth(cells) + (name === lastPick ? STAY : 0)
          if (!best || score > best.score) best = { name, cells, score }
        }
      }
    }
    if (best) break
  }
  // Nothing fits at all: the colony alone.
  const pick = best ? { name: best.name, cells: best.cells } : { name: 'alone', cells: { graph: room } }
  if (arranged.size > 64) arranged.clear()
  arranged.set(key, pick)
  lastPick = pick.name
  return pick
}

/** How the notes section's top line fits in `w` units: which form of the counts, and whether the NOTES heading leads. */
function notesFit(scene: Scene, w: number): CountsForm {
  // The NOTES heading always leads. The first that fits: the counts on its line; the same shortened; on two lines
  // beside it; the used count beside it and the rest below from the left; on two lines under it.
  const lead = spellWidth('NOTES', SECTION) + 14
  const fits = (form: CountsForm): boolean => {
    const [first, second] = countLines(scene, form).map(line => lineWidth(line, form.isShort ? 7 : 12))
    if (form.place === 'row' || form.place === 'beside') return lead + Math.max(first!, second ?? 0) <= w - 4
    if (form.place === 'wrap') return lead + first! <= w - 4 && second! <= w - 4
    return Math.max(first!, second!) <= w - 4
  }
  const tries: CountsForm[] = [
    { place: 'row', isShort: false },
    { place: 'row', isShort: true },
    { place: 'beside', isShort: false },
    { place: 'beside', isShort: true },
    { place: 'wrap', isShort: false },
    { place: 'wrap', isShort: true },
    { place: 'under', isShort: false },
  ]
  return tries.find(fits) ?? { place: 'under', isShort: true }
}

/** The notes cell: its heading and the counts, what is used now and why, and the notes used before it. */
function notesCell(graph: Graph, scene: Scene, box: Box): string {
  // The counts, the repository's note count first; then the NOTES heading where there is room left for it.
  const form = notesFit(scene, box.w)
  const gap = form.isShort ? 7 : 12
  let out = heading(box.x + 2, box.y + 12, 'NOTES', SECTION, LIGHT)
  countLines(scene, form).forEach((line, k) => {
    // The counts lean right, every line ending at the right edge, while the heading keeps the left.
    const end = box.x + box.w - 2
    out += totals(line, end, box.y + 12 + (k + (form.place === 'under' ? 1 : 0)) * COUNTS_LINE, gap)
  })
  // Counts on more lines push the rest down.
  const extra = countsExtra(form) * COUNTS_LINE
  box = { ...box, y: box.y + extra, h: box.h - extra }
  const top = box.y + HEAD
  if (box.h < HEAD + 70) {
    // Room for one line only: what is used now.
    const latest = scene.used[0]
    if (latest && box.h >= HEAD + 16) {
      const line = `${scene.isRunning ? VERB[latest.use] : DONE[latest.use]} ${stem(scene, latest.path)}`
      out += words(box.x + 2, top + 13, cut(line, Math.floor(box.w / 6.5)), 12, INK, '', line)
    }
    return out
  }
  const card = cardOf(box)
  const count = Math.min(8, Math.max(0, scene.used.length - 1), noteLines(box))
  if (isBeside(box)) {
    const wide = Math.min(380, Math.round(box.w * 0.55))
    const list = Math.min(380, box.w - wide - 12)
    out += story(graph, scene, { x: box.x, y: top, w: wide, h: card })
    out += recent(graph, scene, { x: box.x + wide + 12, y: top, w: list, h: count * NOTE_LINE }, count)
  } else {
    const wide = Math.min(box.w, 640)
    out += story(graph, scene, { x: box.x, y: top, w: wide, h: card })
    out += recent(graph, scene, { x: box.x + 4, y: top + card + 4, w: wide - 4, h: count * NOTE_LINE }, count)
  }
  return out
}

/** The changes cell: its heading and whether the notes are saved, then the last commits, in two columns when wide. */
function changesCell(scene: Scene, box: Box): string {
  let out = heading(box.x + 2, box.y + 12, 'CHANGES', SECTION, LIGHT)
  if (scene.fresh) {
    const { text, isStale } = scene.fresh
    const shown = cut(text, Math.floor((box.w - spellWidth('CHANGES', SECTION) - 14) / 5.9))
    out += words(box.x + box.w - 2, box.y + 12, shown, 11, isStale ? '#ffb454' : '#a6ec6c', `text-anchor="end"${isStale ? ' font-weight="700"' : ''}`, text)
  }
  const list = scene.changes ?? []
  if (list.length === 0) return out + words(box.x + 2, box.y + 29, 'No commits yet', 11, SOFT)
  const rows = changeLines(box)
  const columns = box.w >= 760 && list.length > rows ? 2 : 1
  // A column much wider than this puts the age too far from its subject.
  const wide = Math.min(520, (box.w - (columns - 1) * 16) / columns)
  const room = Math.floor((wide - 44) / 5.9)
  list.slice(0, rows * columns).forEach((one, k) => {
    const x = box.x + Math.floor(k / rows) * (wide + 16)
    const y = box.y + 29 + (k % rows) * CHANGE_LINE
    out += words(x + 2, y, cut(one.subject, room), 11, '#c3c9da', '', one.subject) + words(x + wide - 2, y, one.age, 10.5, SOFT, 'text-anchor="end"')
  })
  return out
}

/**
 * Your Myco-Brawn in its pocket alone, as big as `scene.width` by `scene.height` takes (the Tools tab's room left over),
 * the map's view behind it as the latest map drawing left it. Also where the crab and the pocket's button are, in
 * pane pixels, for the click spots; the map's own spots are left as they were.
 */
export function drawPocket(graph: Graph, scene: Scene): { source: string; height: number; crab?: Box; button?: Box; left?: Box; right?: Box } {
  const keep = [mapCrab, mapButton, mapLeft, mapRight] as const
  const W = Math.round(scene.width / ZOOM)
  const H = Math.round(scene.height / ZOOM)
  // Its looks are drawn in place: a still image here, nothing hovers it.
  // A margin round the pocket: room for what grows out of it to break out into.
  const M = 22
  const body = idleCrab(graph, { ...scene, together: undefined }, { x: M, y: M / 2, w: W - 2 * M, h: H - M / 2 }, 'middle', 24, M * (scene.width / W)).replace(GAZE_FROM, '').replace(GAZE_TO, '')
  const crabAt = mapCrab ? { x: mapCrab.left, y: mapCrab.top, w: mapCrab.width, h: mapCrab.height } : undefined
  const boxOf = (b?: typeof mapButton) => (b ? { x: b.left, y: b.top, w: b.width, h: b.height } : undefined)
  const [buttonAt, leftAt, rightAt] = [boxOf(mapButton), boxOf(mapLeft), boxOf(mapRight)]
  ;[mapCrab, mapButton, mapLeft, mapRight] = keep
  // Cut to the pocket itself (a little round it for the shell's mushrooms), so no empty room is left above or under.
  const k = scene.width / W
  const top = Math.max(0, (lastPocket?.y ?? 0) - M * k)
  const tall = Math.min(scene.height - top, (lastPocket?.h ?? scene.height) + M * k + 6)
  const up = (b?: Box) => (b ? { ...b, y: b.y - top } : undefined)
  return {
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width * 3}" height="${Math.round(tall * 3)}" viewBox="0 ${n(top / k)} ${W} ${n(tall / k)}">${body}</svg>`,
    height: Math.round(tall),
    crab: up(crabAt),
    button: up(buttonAt),
    left: up(leftAt),
    right: up(rightAt),
  }
}

/** A very large pane gets bigger pixels in its sponge, so the drawing, the crab's looks included, still fits. */
export function draw(graph: Graph, scene: Scene): string {
  let out = ''
  for (const isPanned of [true, false]) {
    canPan = isPanned
    for (const coarse of [1, 1.5, 2.2, 3.2, 4.4]) {
      out = drawAt(graph, scene, coarse)
      if (out.length <= LIMIT) break
    }
    if (out.length <= LIMIT) break
  }
  canPan = true
  return out
}
/** Off for a drawing that is too long with the pocket's view panning: the view then stays put. */
let canPan = true

function drawAt(graph: Graph, scene: Scene, coarse: number): string {
  const W = Math.round(scene.width / ZOOM)
  const H = Math.round(scene.height / ZOOM)
  // Wider markup than the pane, so the surface scales it down to the pane's width.
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width * 3}" height="${scene.height * 3}" viewBox="0 0 ${W} ${H}" font-family="ui-sans-serif, system-ui, sans-serif">`
  // Under the title: each reading as its metric in the headings' pixel letters, the value bold, the detail grey;
  // amber where near full. A second line where one is too narrow.
  const parts = scene.usage ?? []
  const partWidth = (part: UsagePart): number =>
    spellWidth(part.label.toUpperCase(), 1.2) + 5 + part.value.length * 8.5 + (part.detail ? 4 + part.detail.length * 6.6 : 0)
  // All on one line; else the first two on the first line and the rest on the second; else one a line.
  const lineW = (line: UsagePart[]): number => line.reduce((sum, part, i) => sum + partWidth(part) + (i ? 14 : 0), 0)
  const lines: UsagePart[][] =
    lineW(parts) <= W - 4
      ? [parts]
      : lineW(parts.slice(0, 2)) <= W - 4 && lineW(parts.slice(2)) <= W - 4
        ? [parts.slice(0, 2), parts.slice(2)].filter(line => line.length)
        : parts.map(part => [part])
  // A reading set from its left at `x`, or ending at the right edge: there the value is anchored at its end, so the
  // edge is exact whatever the font, and the label goes before it by the value's reckoned width.
  const reading = (part: UsagePart, y: number, x: number | 'right'): string => {
    const label = part.label.toUpperCase()
    const labelW = spellWidth(label, 1.2) + 5
    const detail = part.detail ? `<tspan dx="4" font-weight="400" font-size="11" fill="${SOFT}">${esc(part.detail)}</tspan>` : ''
    const left = x === 'right' ? W - 2 - partWidth(part) : x
    const value = x === 'right' ? `x="${n(W - 2)}" text-anchor="end"` : `x="${n(left + labelW)}"`
    return (
      heading(left, y, label, 1.2, part.isHigh ? '#ffb454' : LIGHT) +
      `<text ${value} y="${y}" font-size="11.5" font-weight="700" fill="${part.isHigh ? '#ffb454' : INK}">${esc(part.value)}${detail}</text>`
    )
  }
  // One line: the first at the left, the last at the right, one between in the middle of the pane (kept clear of
  // both). Two lines: the first line spread the same way, the second at the right. More: every line at the right.
  lines.forEach((line, k) => {
    const y = 34 + k * 15
    const spread = (lines.length === 1 || (lines.length === 2 && k === 0)) && line.length > 1
    if (!spread) {
      let x = W - 2 - lineW(line)
      line.forEach((part, i) => {
        out += reading(part, y, i === line.length - 1 ? 'right' : x)
        x += partWidth(part) + 14
      })
      return
    }
    const first = line[0]!
    const last = line[line.length - 1]!
    out += reading(first, y, 2) + reading(last, y, 'right')
    const from = 2 + partWidth(first) + 14
    const until = W - 2 - partWidth(last) - 14
    const middle = line.slice(1, -1)
    const middleW = middle.reduce((sum, part, i) => sum + partWidth(part) + (i ? 14 : 0), 0)
    let x = Math.min(Math.max(from, (W - middleW) / 2), Math.max(from, until - middleW))
    for (const part of middle) {
      out += reading(part, y, x)
      x += partWidth(part) + 14
    }
  })
  const top = 24 + lines.length * 15
  // Counts on more lines need the notes section taller (reckoned at the full width, which is what narrow panes give it).
  const { cells } = arrange(W, H - top, countsExtra(notesFit(scene, W)) * COUNTS_LINE)
  const at = (box: Box): Box => ({ ...box, y: box.y + top })
  const count = scene.notes === undefined ? 'checking…' : `${scene.notes} notes`
  // The note count goes with the other counts in the notes section where it fits there; else it stays up here.
  const countsBelow = cells.notes !== undefined
  const saved = scene.fresh && !cells.changes && W >= 340
    ? ` · <tspan fill="${scene.fresh.isStale ? '#ffb454' : '#a6ec6c'}"${scene.fresh.isStale ? ' font-weight="700"' : ''}>${esc(scene.fresh.text)}</tspan>`
    : ''
  // The name in pixel letters, cut only where it would run into what is at the right.
  const countPx = ((countsBelow ? 0 : count.length) + (saved ? scene.fresh!.text.length + 3 : 0)) * 6.2
  const room = W - 4 - countPx - 10
  const name = cut(scene.title, Math.max(6, canSpell(scene.title) ? Math.floor((room + 1.8) / (6 * 1.8)) : Math.floor(room / 9)))
  out += canSpell(name)
    ? spell(2, 17, name, 1.8, CREAM) +
      (tip(scene.title, name) ? `<rect x="2" y="4" width="${n(spellWidth(name, 1.8))}" height="14" fill="none" data-tip="">${tip(scene.title, name)}</rect>` : '')
    : words(2, 16, name, 15, INK, 'font-weight="700"', scene.title)
  // Whether the notes are saved stands in the changes cell; without one, beside the count when there is room.
  const counted = countsBelow ? saved.replace(/^ · /, '') : `${esc(count)}${saved}`
  if (counted) out += `<text x="${W - 2}" y="16" font-size="11" fill="${SOFT}" text-anchor="end">${counted}</text>`
  else out += palTag(scene, W, canSpell(scene.title) ? spellWidth(scene.title, 1.8) : scene.title.length * 9)
  out += colony(graph, scene, at(cells.graph!), coarse)
  if (cells.crab) out += idleCrab(graph, scene, at(cells.crab), 'middle')
  if (cells.notes) out += notesCell(graph, scene, at(cells.notes))
  if (cells.changes) out += changesCell(scene, at(cells.changes))
  return `${out}</svg>`
}
