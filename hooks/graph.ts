// Pure: reads links and areas out of note texts, picks what to draw, draws the SVG.
import type { Graph, GraphNote, Used } from '../types'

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

type Dot = { x: number; y: number }

/** A fixed wobble per name, so a note sits in the same place on every drawing. */
function jitter(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return ((hash >>> 0) % 1000) / 1000
}

type Arc = { from: number; to: number; color: string; name: string }

function arcsOf(graph: Graph): Map<string, Arc> {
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

export type Scene = {
  used: Used[]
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
  /** What the person asked in this turn, "" when not known. */
  ask: string
  fresh?: { text: string; isStale: boolean }
  /** The latest commits, newest first, with their age. */
  changes?: { subject: string; age: string }[]
}

const VERB: Record<Used['use'], string> = { edited: 'Editing', read: 'Reading', searched: 'Searching', shell: 'Shell on' }
const DONE: Record<Used['use'], string> = { edited: 'Last edited', read: 'Last read', searched: 'Last searched', shell: 'Last in shell' }

export const INK = '#e6e9f2'
export const SOFT = '#8d94a8'
const PANEL = '#8d94a8'
const THREAD = '#7fae8a'

export const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
export const words = (x: number, y: number, text: string, size: number, fill: string, extra = ''): string =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}" ${extra}>${esc(text)}</text>`
const panel = (x: number, y: number, w: number, h: number): string =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="10" fill="${PANEL}" opacity="0.1"/>`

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

/** The colony of areas with the notes inside it, drawn into `box`. */
function colony(graph: Graph, scene: Scene, box: Box): string {
  const { used, trail, now, label, isStill } = scene
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  // Area names need room around the colony.
  const named = box.w >= 340 && box.h >= 230
  const maxX = (box.w / 2 - (named ? 86 : 8)) / 1.1
  const maxY = (box.h / 2 - (named ? 22 : 6)) / 1.1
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
      used.slice(0, 6).map(one => one.path),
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
  for (const strand of strands) {
    const arc = arcs.get(strand.area)!
    const bright = arc === lit
    // The trunk is thickest; each fork is finer.
    const width = (strand.depth === 4 ? (bright ? 3.6 : 2.2) : strand.depth * (bright ? 0.75 : 0.5)) * grain
    out += `<path d="M${xy(strand.from)}Q${xy(strand.via)} ${xy(strand.to)}" fill="none" stroke="${arc.color}" stroke-width="${n(width)}" stroke-linecap="round" opacity="${bright ? 0.9 : 0.48}"/>`
    if (!strand.isTip) continue
    const end = scaled(strand.to)
    out += `<circle cx="${n(end.x)}" cy="${n(end.y)}" r="${bright ? 1.5 : 1}" fill="${arc.color}" opacity="${bright ? 1 : 0.6}"/>`
    const seed = jitter(`${strand.area}${xy(strand.to)}`)
    if (!isStill && tips < 9 && seed > 0.7) {
      tips++
      out += `<circle cx="${n(end.x)}" cy="${n(end.y)}" r="1.7" fill="${arc.color}" opacity="0.2"><animate attributeName="opacity" values=".15;1;.15" ${loop(3.5 + 2 * seed, 4 * seed)}/></circle>`
    }
  }
  out += `<circle cx="${n(cx)}" cy="${n(cy)}" r="3" fill="${THREAD}"/>`

  if (named) {
    for (const arc of arcs.values()) {
      const bright = arc === lit
      if (!bright && arc.to - arc.from <= 0.45) continue
      const middle = (arc.from + arc.to) / 2
      const side = Math.sin(middle)
      const p = { x: cx + (rx * 1.08 + 10) * side, y: cy - (ry * 1.08 + 10) * Math.cos(middle) }
      const anchor = side > 0.35 ? 'start' : side < -0.35 ? 'end' : 'middle'
      const room = anchor === 'start' ? box.x + box.w - p.x : anchor === 'end' ? p.x - box.x : 120
      out += words(p.x, p.y + 3, cut(arc.name, Math.max(6, Math.floor(room / 6.4))), 11, bright ? arc.color : SOFT, `text-anchor="${anchor}"${bright ? ' font-weight="600"' : ''}`)
    }
  }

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
    out += `<path d="${path}" fill="none" stroke="${THREAD}" stroke-width="${near ? 1.1 : 0.6}" opacity="${near ? 0.6 : 0.16}"/>`
  }
  if (!isStill) {
    const step = Math.max(1, Math.floor(threads.length / 4))
    for (let k = 0; k < 4 && k * step < threads.length; k++) {
      const timing = loop(7 + k, k * 2.3)
      out += `<circle r="1.8" fill="#b6f09a" opacity="0"><animateMotion path="${threads[k * step]}" ${timing}/><animate attributeName="opacity" values="0;.9;.9;0" ${timing}/></circle>`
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
    if (warmth > 0) out += `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(r + 5)}" fill="${color}" opacity="${n(0.1 + 0.22 * warmth)}"/>`
    out += `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(r)}" fill="${color}" opacity="${one ? 1 : 0.55}"/>`
    if (one?.use === 'edited') out += `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(r + 3)}" fill="none" stroke="${color}" stroke-width="1.2"/>`
  }

  if (active >= 0 && places.has(active)) {
    const p = at(active)
    const color = arcOf(graph.notes[active]!).color
    const r = sizeOf(active) + 5
    out += `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(r)}" fill="none" stroke="${color}" stroke-width="1.6"/>`
    if (scene.isRunning && !isStill) {
      const timing = loop(1.6)
      out += `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(r)}" fill="none" stroke="${color}" stroke-width="2"><animate attributeName="r" values="${n(r)};${n(r + 18)}" ${timing}/><animate attributeName="opacity" values=".9;0" ${timing}/></circle>`
      out += `<circle r="3" fill="#e8df7a"><animateMotion path="M${n(cx)} ${n(cy)}L${n(p.x)} ${n(p.y)}" ${timing}/></circle>`
    }
  }

  // Names for the latest used notes, where they do not run into each other. There is no hover.
  if (named) {
    const taken: (Dot & { half: number })[] = []
    for (const one of used.slice(0, 5)) {
      const i = indexOf(one.path)
      if (!places.has(i)) continue
      const p = at(i)
      const y = p.y - sizeOf(i) - 7
      const name = cut((label(one.path).split('/').pop() ?? '').replace(/\.md$/, ''), 24)
      const half = name.length * 3.2
      if (taken.some(t => Math.abs(t.x - p.x) < t.half + half + 4 && Math.abs(t.y - y) < 12)) continue
      taken.push({ x: p.x, y, half })
      out += words(p.x, y, name, 11, i === active ? INK : '#c3c9da', 'text-anchor="middle" stroke="#111420" stroke-width="3" stroke-linejoin="round" paint-order="stroke"')
    }
  }
  return out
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
  let out =
    panel(box.x, box.y, box.w, box.h) +
    `<rect x="${box.x + 8}" y="${box.y + 10}" width="3.5" height="${box.h - 20}" rx="1.75" fill="${color}"/>` +
    words(box.x + 20, box.y + 17, cut([kicker, meta].filter(Boolean).join(' · '), most), 11, SOFT) +
    words(box.x + 20, box.y + 36, cut(name, Math.floor((box.w - 28) / 9)), 15.5, INK, 'font-weight="700"')
  lines.forEach((line, k) => {
    const y = box.y + 53 + k * 15
    if (y <= box.y + box.h - 7) out += words(box.x + 20, y, cut(line, most), 11, k === 0 && asked ? '#b9c0d4' : SOFT)
  })
  return out
}

/** The notes before the current one, small, each fainter than the one above. */
function recent(graph: Graph, scene: Scene, box: Box, count: number): string {
  const fade = [0.95, 0.68, 0.46, 0.32]
  return scene.used
    .slice(1, 1 + count)
    .map((one, k) => {
      const y = box.y + 13 + k * 19
      const room = Math.floor((box.w - 68) / 6)
      return (
        `<g opacity="${fade[k] ?? 0.3}"><circle cx="${box.x + 10}" cy="${y - 3.5}" r="3.2" fill="${colorIn(graph, one.path)}"/>` +
        words(box.x + 20, y, cut(stem(scene, one.path), room), 12, INK) +
        words(box.x + box.w - 4, y, one.use === 'shell' ? 'shell' : one.use, 10.5, one.use === 'edited' ? '#ffb454' : SOFT, 'text-anchor="end"') +
        '</g>'
      )
    })
    .join('')
}

type Count = [value: string, name: string, color: string]

function countsOf(scene: Scene): Count[] {
  const edited = scene.used.filter(one => one.use === 'edited').length
  return [
    [String(scene.used.length), 'used', INK],
    [String(edited), 'edited', edited ? '#ffb454' : INK],
    [scene.toLookAt === undefined ? '…' : String(scene.toLookAt), 'to look at', scene.toLookAt ? '#ffb454' : '#a6ec6c'],
  ]
}

/** The three counts on one line. */
function totals(scene: Scene, x: number, y: number): string {
  const spans = countsOf(scene)
    .map(
      ([value, name, color], k) =>
        `<tspan${k ? ' dx="12"' : ''} font-size="13.5" font-weight="700" fill="${color}">${esc(value)}</tspan><tspan dx="3" font-size="11" fill="${SOFT}">${name}</tspan>`,
    )
    .join('')
  return `<text x="${n(x)}" y="${n(y)}">${spans}</text>`
}

/** The three counts one under another, as tall as the card beside them. */
function stack(scene: Scene, box: Box): string {
  const step = (box.h - 12) / 3
  return (
    panel(box.x, box.y, box.w, box.h) +
    countsOf(scene)
      .map(([value, name, color], k) => {
        const y = box.y + 6 + step * k + step / 2 + 4.5
        return (
          words(box.x + 28, y, value, 13.5, color, 'text-anchor="end" font-weight="700"') + words(box.x + 33, y, name, 11, SOFT)
        )
      })
      .join('')
  )
}

/** Pane pixels per drawing unit: the same at every pane size, so text and cards never grow with it. */
export const ZOOM = 1.1

/** What the notes learned lately: the last commits. */
function changed(scene: Scene, box: Box): string {
  const room = Math.floor((box.w - 44) / 5.9)
  return (
    words(box.x + 8, box.y + 12, 'LATEST CHANGES', 9, SOFT, 'font-weight="800" letter-spacing="1"') +
    (scene.changes ?? [])
      .slice(0, 3)
      .map(
        (one, k) =>
          words(box.x + 8, box.y + 29 + k * 17, cut(one.subject, room), 11, '#c3c9da') +
          words(box.x + box.w - 4, box.y + 29 + k * 17, one.age, 10.5, SOFT, 'text-anchor="end"'),
      )
      .join('')
  )
}

export function draw(graph: Graph, scene: Scene): string {
  const W = Math.round(scene.width / ZOOM)
  const H = Math.round(scene.height / ZOOM)
  // Wider markup than the pane, so the surface scales it down to the pane's width.
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width * 3}" height="${scene.height * 3}" viewBox="0 0 ${W} ${H}" font-family="ui-sans-serif, system-ui, sans-serif">`
  const count = scene.notes === undefined ? 'checking…' : `${scene.notes} notes`
  out += words(2, 16, scene.title, 15, INK, 'font-weight="700"')
  // Beside the count: whether the notes are saved. A narrow pane keeps that alone.
  const saved = scene.fresh
    ? `<tspan fill="${scene.fresh.isStale ? '#ffb454' : '#a6ec6c'}"${scene.fresh.isStale ? ' font-weight="700"' : ''}>${esc(scene.fresh.text)}</tspan>`
    : ''
  const counted = saved && W < 340 ? '' : `${esc(count)}${saved ? ' · ' : ''}`
  out += `<text x="${W - 2}" y="16" font-size="11" fill="${SOFT}" text-anchor="end">${counted}${saved}</text>`
  const lines = Math.min(3, scene.changes?.length ?? 0)
  const block = lines ? 20 + lines * 17 : 0
  // Only as many lines as there are earlier notes: an empty line is wasted room.
  const fits = (room: number, most: number) => Math.max(0, Math.min(most, scene.used.length - 1, Math.floor(room / 19)))
  if (W >= 440 && (H < 430 || W > H * 1.45)) {
    // Side by side: the colony left; the story, the notes before it and the counts right.
    const side = Math.round(Math.max(210, Math.min(330, W * 0.4)))
    const x = W - side
    const card = H >= 200 ? 84 : 70
    const shown = fits(H - 28 - card - 6 - 24, 4)
    out += colony(graph, scene, { x: 0, y: 24, w: x - 12, h: H - 24 })
    out += story(graph, scene, { x, y: 28, w: side, h: card })
    out += recent(graph, scene, { x, y: 28 + card + 4, w: side, h: shown * 19 }, shown)
    const below = 28 + card + 8 + shown * 19
    if (block && H - below - 24 >= block) out += changed(scene, { x, y: below, w: side, h: block })
    out += totals(scene, x + 6, H - 7)
  } else if (W >= 300 && H < 440) {
    // Narrow and short: the counts stand beside the card, and the line they had goes to the colony.
    const card = H >= 360 ? 84 : 70
    const shown = fits(H >= 360 ? 19 : 0, 1)
    const side = 90
    const top = H - card - 2 - (shown ? shown * 19 + 4 : 0)
    out += colony(graph, scene, { x: 0, y: 24, w: W, h: top - 26 })
    out += story(graph, scene, { x: 0, y: top, w: W - side - 6, h: card })
    out += stack(scene, { x: W - side, y: top, w: side, h: card })
    out += recent(graph, scene, { x: 4, y: top + card + 4, w: W - 4, h: shown * 19 }, shown)
  } else {
    const card = H >= 360 ? 84 : 70
    const shown = fits(H >= 500 ? 76 : H >= 400 ? 38 : H >= 340 ? 19 : 0, 4)
    const wide = Math.min(W, 640)
    const left = Math.round((W - wide) / 2)
    const extra = H >= 600 ? block : 0
    const room = Math.max(60, H - 26 - card - 6 - shown * 19 - 28 - extra)
    out += colony(graph, scene, { x: 0, y: 24, w: W, h: room })
    out += story(graph, scene, { x: left, y: 26 + room, w: wide, h: card })
    out += recent(graph, scene, { x: left + 4, y: 26 + room + card + 4, w: wide - 4, h: shown * 19 }, shown)
    if (extra) out += changed(scene, { x: left, y: 26 + room + card + 6 + shown * 19, w: wide, h: extra })
    out += totals(scene, left + 8, H - 8)
  }
  return `${out}</svg>`
}
