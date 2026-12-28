// Pure: the map for a terminal, in half-block characters: each cell is two pixels, one over the other.
import type { Graph, Used } from '../types'
import { arcsOf, layoutDots, legsOf, route, seat, strandsOf, type Dot, type Step } from './graph'
import { CORAL, DEEP, LIGHT, noise, shade, soaked, type Palette } from './pixel'

/** A run of characters drawn alike. */
export type Run = { text: string; color?: string; backgroundColor?: string }

// The mini octopus, 7 by 6 pixels: c cap, w spot, g gills, b body, x speckle, e eye, a, 6, 7 and r the tips of its arms.
const MINI = ['..ccc..', '.cwccw.', '.ggggg.', '.ebxbe.', 'abbbbbr', '.6.b.7.']
const EYE = '#141722'

export type CellScene = {
  used: Used[]
  steps: Step[]
  now: number
  isStill: boolean
  /** Character cells across and down. */
  cols: number
  rows: number
}

/**
 * A line of touching pixels with its corners cut: a pixel between two that already touch corner to corner
 * only thickens a staircase.
 */
export function thin(line: Dot[]): Dot[] {
  const out: Dot[] = []
  for (let k = 0; k < line.length; k++) {
    const before = out[out.length - 1]
    const after = line[k + 1]
    if (before && after && Math.abs(before.x - after.x) === 1 && Math.abs(before.y - after.y) === 1) continue
    out.push(line[k]!)
  }
  return out
}

/** Where the crab stands on the map, and its colors, at `now`. */
export function crabAt(graph: Graph, scene: CellScene, spot: (path: string) => Dot | undefined, middle: Dot): { at: Dot; look: Palette } {
  const arcs = arcsOf(graph)
  const colorOf = (path: string) => {
    const note = graph.notes.find(one => one.path === path)
    return (arcs.get(note?.area ?? '') ?? arcs.get('other'))?.color ?? CORAL
  }
  const legs = legsOf([{ to: '', at: -Infinity }, ...scene.steps], spot)
  const look = soaked(legs.filter(leg => leg.end <= scene.now).map(leg => colorOf(leg.path)))
  if (scene.isStill) return { at: (scene.used[0] && spot(scene.used[0].path)) || middle, look }
  return { at: legs.length ? route(legs, scene.now)[0]!.p : middle, look }
}

/** The map as rows of runs, `cols` wide and `rows` tall. */
export function cells(graph: Graph, scene: CellScene): Run[][] {
  const W = Math.max(12, scene.cols)
  const H = Math.max(8, scene.rows * 2)
  const px: (string | undefined)[] = new Array(W * H)
  const set = (x: number, y: number, color: string) => {
    const i = Math.round(x)
    const j = Math.round(y)
    if (i >= 0 && i < W && j >= 0 && j < H) px[j * W + i] = color
  }

  // The sponge: a ring two pixels deep, with pores and lighter flecks; the corners cut.
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const edge = Math.min(i, j, W - 1 - i, H - 1 - j)
      if (edge > 1) continue
      const corner = Math.min(i, W - 1 - i) + Math.min(j, H - 1 - j)
      if (corner < 1) continue
      const r = noise(i * 31 + j * 17)
      set(i, j, r > 0.88 ? DEEP : r > 0.75 ? LIGHT : edge === 1 && r < 0.12 ? DEEP : CORAL)
    }
  }

  const cx = (W - 1) / 2
  const cy = (H - 1) / 2
  const rx = (W - 8) / 2 / 1.1
  const ry = (H - 8) / 2 / 1.1
  const scaled = (p: Dot): Dot => ({ x: cx + p.x * rx, y: cy + p.y * ry })
  const arcs = arcsOf(graph)
  const indexOf = (path: string) => graph.notes.findIndex(note => note.path === path)
  const places = seat(graph, layoutDots(graph, scene.used.slice(0, 6).map(one => one.path)))
  const active = scene.used[0] ? indexOf(scene.used[0].path) : -1
  const arcOf = (i: number) => arcs.get(graph.notes[i]!.area) ?? arcs.get('other')!
  const lit = active >= 0 ? arcOf(active) : undefined

  // Strands one pixel wide, much fainter outside the area in use.
  for (const strand of strandsOf(graph)) {
    const arc = arcs.get(strand.area)!
    const color = arc === lit ? arc.color : shade(arc.color, -0.62)
    const [a, b, c] = [scaled(strand.from), scaled(strand.via), scaled(strand.to)]
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y)) * 3
    const line: Dot[] = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const p = {
        x: Math.round((1 - t) ** 2 * a.x + 2 * (1 - t) * t * b.x + t * t * c.x),
        y: Math.round((1 - t) ** 2 * a.y + 2 * (1 - t) * t * b.y + t * t * c.y),
      }
      const last = line[line.length - 1]
      if (!last || last.x !== p.x || last.y !== p.y) line.push(p)
    }
    for (const p of thin(line)) set(p.x, p.y, color)
  }
  set(cx, cy, '#7fae8a')

  // Notes: a pixel each, a cross for the ones used, brighter for the one in use.
  const used = new Set(scene.used.map(one => one.path))
  for (const [i, dot] of places) {
    const p = scaled(dot)
    const color = arcOf(i).color
    if (used.has(graph.notes[i]!.path)) {
      const bright = i === active ? shade(color, 0.35) : color
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) set(p.x + dx, p.y + dy, bright)
    } else set(p.x, p.y, shade(color, -0.2))
  }

  // The crab stands just above the note it is on.
  const spot = (path: string): Dot | undefined => {
    if (path === '') return { x: cx, y: cy }
    const k = indexOf(path)
    return places.has(k) ? scaled(places.get(k)!) : undefined
  }
  const { at, look } = crabAt(graph, scene, spot, { x: cx, y: cy })
  const colors: Record<string, string> = {
    c: look.cap, w: look.spot, g: look.gill, b: look.body, x: look.speck, e: EYE,
    5: look.legs[0], 6: look.legs[1], 7: look.legs[2], a: look.armL, r: look.armR,
  }
  const left = Math.round(at.x) - 3
  const top = Math.round(at.y) - MINI.length - 1
  // A clear ring one pixel wide around it, so the crab reads apart from the strands behind it.
  const body = new Set<number>()
  MINI.forEach((row, j) => [...row].forEach((ch, i) => ch !== '.' && body.add((top + j) * W + left + i)))
  for (const key of body) {
    const [i, j] = [key % W, Math.floor(key / W)]
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const near = (j + dy) * W + i + dx
        const isInside = i + dx >= 0 && i + dx < W && j + dy >= 0 && j + dy < H
        if (isInside && !body.has(near)) px[near] = undefined
      }
  }
  MINI.forEach((row, j) => [...row].forEach((ch, i) => ch !== '.' && set(left + i, top + j, colors[ch]!)))

  // Two pixels to a cell: the upper one in the character, the lower one behind it.
  const out: Run[][] = []
  for (let r = 0; r < H / 2; r++) {
    const runs: Run[] = []
    for (let i = 0; i < W; i++) {
      const up = px[2 * r * W + i]
      const down = px[(2 * r + 1) * W + i]
      const run: Run =
        up && down ? { text: '▀', color: up, backgroundColor: down } : up ? { text: '▀', color: up } : down ? { text: '▄', color: down } : { text: ' ' }
      const last = runs[runs.length - 1]
      if (last && last.color === run.color && last.backgroundColor === run.backgroundColor && last.text.endsWith(run.text)) last.text += run.text
      else runs.push(run)
    }
    out.push(runs)
  }
  return out
}
