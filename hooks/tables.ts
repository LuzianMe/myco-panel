// Pure: the "Used" and "To look at" pages as drawn tables. One SVG unit is one pane pixel.
import { INK, LIMIT, SOFT, cut, esc, heading, n, tip, words } from './graph'
import { COLORS, type Row } from './notes'
import { BIG, DEEP, LIGHT, bigCrab, spell, bigCrabWalk, card, type Clock, type Motion, cluster, idle, rooted, sponge, spellWidth, steps, type Pose } from './pixel'

export type Entry = { name: string; color: string; pill: string; isEdited: boolean; ask: string; why: string; rel?: string }
/** `spots`: where a note's name goes, in pane pixels from the drawing's top left, for the panel to lay a real link on. */
export type Spot = { index: number; top: number; left: number; width: number; name: string }
export type Sheet = { source: string; height: number; width?: number; spots?: Spot[] }

// The pane sets text in 20 by 8 pixel cells: a name that becomes a link sits on a whole row and column,
// so the link the panel lays over the drawing lands where the name is drawn.
export const CELL_ROW = 20
export const CELL_COL = 8
const HEAD = 20
const GROUP = 40
const ROW = 20
const ASK = 40

const fit = (px: number, size: number): number => Math.max(4, Math.floor(px / (size * 0.56)))

/** Room the sponge takes on every side of a list. */
export const PAD = 20
const FOOT = 12

const svg = (width: number, height: number, body: string): string =>
  // Wider markup than the pane, so the surface scales it down rather than up.
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 3}" height="${height * 3}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, system-ui, sans-serif">${body}</svg>`

/** A list inside a thin sponge. `width` is the whole drawing; `body` is `width - 2 * PAD` wide. */
const sheet = (width: number, height: number, body: string, isStill: boolean, spots?: Spot[]): Sheet => {
  const total = Math.ceil(height + 2 * PAD + FOOT)
  let source = ''
  // A long page gets bigger pixels, so the drawing still fits.
  for (const coarse of [1, 1.5, 2.2, 3.2]) {
    const frame = sponge(width, total, true, coarse)
    const foot = total - frame.line
    // One slow spore and a glint or two: a list is for reading.
    const loop = (seconds: number, offset = 0) => `begin="-${n(offset % seconds)}s" dur="${seconds}s" repeatCount="indefinite"`
    const moving = isStill ? '' : idle(frame, [{ x: width - 30, y: foot - 20 }], loop)
    source = svg(width, total, `${frame.body}<g transform="translate(${PAD} ${PAD})">${body}</g>${rooted(width - 30, total - 12, 2.4, 'small')}${rooted(width - 50, total - 10, 1.8, 'tiny', LIGHT)}${moving}`)
    if (source.length <= LIMIT) break
  }
  return spots ? { height: total, source, spots } : { height: total, source }
}

/** A heading in pixel letters over a group of the app's own controls. */
export const drawHeading = (text: string, width: number): Sheet => ({ height: 14, source: svg(width, 14, heading(1, 11, text, 1.3, LIGHT)) })

/** Your Myco-Brawn's name in the panel's pixel letters, light coral on a deep coral shadow one pixel below: big on one
 * line where it fits `width`, else word by word over more lines, smaller. */
export function drawPalName(name: string, width: number): Sheet & { width: number } {
  const words = name.trim().split(/\s+/)
  let u = spellWidth(name, 3) <= width ? 3 : 2
  const fit = (size: number): string[] => {
    const lines: string[] = []
    for (const word of words) {
      const last = lines[lines.length - 1]
      if (last !== undefined && spellWidth(`${last} ${word}`, size) <= width) lines[lines.length - 1] = `${last} ${word}`
      else lines.push(word)
    }
    return lines
  }
  let lines = fit(u)
  if (lines.some(line => spellWidth(line, u) > width)) {
    u = 1
    lines = fit(u)
  }
  const w = Math.min(width, Math.max(...lines.map(line => spellWidth(line, u))))
  const lineH = 10 * u
  const height = lines.length * lineH - 2 * u
  const art = lines.map((line, k) => spell(0, k * lineH + 8 * u, line, u, DEEP) + spell(0, k * lineH + 7 * u, line, u, LIGHT)).join('')
  return { width: w, height, source: svg(w, height, art) }
}

/** A short run of sponge with a mushroom on it, to go above and below the app's own controls. */
export function drawStrip(width: number): Sheet {
  const height = 30
  const band = sponge(width, 14, true).body
  return { height, source: svg(width, height, `<g transform="translate(0 ${height - 14})">${band}</g>${rooted(width - 30, height - 10, 2.2, 'small')}`) }
}

const box = (x: number, y: number, w: number, h: number, fill: string, opacity: number, k = 2): string =>
  `<path d="${steps(x, y, w, h, Math.min(k, w / 4, h / 4))}" fill="${fill}" opacity="${opacity}"/>`

/** "plans/some-plan" with the folder faint and the note's own name bold. */
function title(x: number, y: number, path: string, px: number, size: number): string {
  const cutAt = path.lastIndexOf('/') + 1
  // Bold names run wider than plain text.
  const most = Math.max(4, Math.floor(px / (size * 0.61)))
  let folder = path.slice(0, cutAt)
  let name = path.slice(cutAt)
  // The name matters more than the folder.
  if (folder.length + name.length > most) folder = name.length >= most - 2 ? '' : cut(folder, most - name.length)
  name = cut(name, most - folder.length)
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}">${tip(path, folder + name)}<tspan fill="${SOFT}">${esc(folder)}</tspan><tspan fill="${INK}" font-weight="700">${esc(name)}</tspan></text>`
}

/** A tinted label ending at `right`; gives back its width. */
function pill(right: number, y: number, text: string, color: string, full?: string): { out: string; w: number } {
  const w = Math.round(text.length * 6.8 + 16)
  return {
    out: box(right - w, y, w, 18, color, 0.2) + words(right - w / 2, y + 12.5, text, 10.5, color, 'text-anchor="middle" font-weight="700"', full),
    w,
  }
}

const heightOf = (row: Row): number => (row.kind === 'head' ? GROUP : ROW)

/** Rows in pages of at most `room` pixels; a group split over pages is named again. */
export function lookPages(rows: Row[], all: number): Row[][] {
  const pages: Row[][] = []
  let page: Row[] = []
  const room = all - 2 * PAD - FOOT
  let used = HEAD
  let head: Row | undefined
  rows.forEach(row => {
    if (row.kind === 'head') head = row
    // A heading never ends a page.
    const needed = row.kind === 'head' ? GROUP + ROW : ROW
    if (page.length > 0 && used + needed > room) {
      pages.push(page)
      page = row.kind === 'item' && head ? [head] : []
      used = HEAD + page.length * GROUP
    }
    page.push(row)
    used += heightOf(row)
  })
  if (page.length > 0) pages.push(page)
  return pages
}

/** A pill's worth: file names without folders, and a count for the rest. */
export function brief(detail: string): string {
  const missing = detail.split(', ').filter(part => part.startsWith('→ '))
  if (missing.length > 0) {
    const first = missing[0]!.slice(2)
    return `→ ${first.slice(first.lastIndexOf('/') + 1)}${missing.length > 1 ? ` +${missing.length - 1}` : ''}`
  }
  return detail.replace(/^summary too long \((.*)\)$/, 'summary $1')
}

/** With `canLink`, the names it accepts are left out of the drawing and given back as spots. */
export function drawLook(rows: Row[], whole: number, isStill = false, canLink?: (row: Row) => boolean): Sheet {
  const width = whole - 2 * PAD
  const spots: Spot[] = []
  let out = heading(20, 12, 'NOTE', 1.1, SOFT)
  out += heading(width - 10 - spellWidth('WHAT', 1.1), 11, 'WHAT', 1.1, SOFT)
  let y = HEAD
  let stripe = false
  for (const row of rows) {
    const color = COLORS[row.group]
    if (row.kind === 'head') {
      out += box(0, y + 10, width, 24, color, 0.2)
      out += box(0, y + 10, 4, 24, color, 1, 2)
      const named = cut(row.name.toUpperCase(), Math.floor((width - 60) / 8))
      out += `<g>${tip(row.name.toUpperCase(), named)}${heading(14, y + 26.5, named, 1.25, color)}</g>`
      out += words(width - 10, y + 27, row.detail, 13, color, 'text-anchor="end" font-weight="800"')
      stripe = false
      y += GROUP
      continue
    }
    if (stripe) out += box(0, y, width, ROW, SOFT, 0.07)
    stripe = !stripe
    out += box(0, y + 4, 4, ROW - 8, color, 0.75, 2)
    const detail = brief(row.detail)
    let taken = 0
    if (detail) {
      const mark = pill(width - 6, y + 1, cut(detail, fit(width * 0.46, 11)), color, row.detail)
      out += mark.out
      taken = mark.w
    }
    const room = width - taken - 34
    if (canLink?.(row)) spots.push({ index: rows.indexOf(row), top: PAD + y, left: PAD + 20, width: room, name: row.name })
    else out += title(20, y + 14.5, row.name, room, 12.5)
    y += ROW
  }
  return sheet(whole, y + 4, out, isStill, canLink ? spots : undefined)
}

// A card's name row, then its why row: whole pane rows from one name to the next.
const cardHeight = (entry: Entry): number => (entry.why ? 3 : 2) * CELL_ROW

/** Pages of at most `room` pixels, each counting the request headings it needs. */
export function usedPages(entries: Entry[], all: number): Entry[][] {
  const room = all - 2 * PAD - FOOT
  const pages: Entry[][] = []
  let page: Entry[] = []
  let used = 0
  for (const entry of entries) {
    const heading = page.length === 0 || page[page.length - 1]!.ask !== entry.ask ? ASK : 0
    const h = cardHeight(entry)
    if (page.length > 0 && used + heading + h > room) {
      pages.push(page)
      page = []
      used = 0
    }
    used += (page.length === 0 ? ASK : heading) + h
    page.push(entry)
  }
  if (page.length > 0) pages.push(page)
  return pages
}

/** The notes under the request they served, each with why it was opened. With `linked`, a note that has a `rel`
 * is drawn without its name, which comes back as a spot for the panel's link. */
export function drawUsed(entries: Entry[], whole: number, isStill = false, linked = false): Sheet {
  const width = whole - 2 * PAD
  const spots: Spot[] = []
  let out = ''
  let y = 0
  entries.forEach((entry, i) => {
    // One heading for a run of notes, so the question is not repeated on every card.
    if (i === 0 || entries[i - 1]!.ask !== entry.ask) {
      out += heading(2, y + 11, 'YOU ASKED', 1.2, '#e8df7a')
      out += words(2, y + 28, entry.ask ? `“${cut(entry.ask, fit(width - 16, 11.5))}”` : 'not recorded', 11.5, entry.ask ? INK : SOFT, '', entry.ask ? `“${entry.ask}”` : undefined)
      y += ASK
    }
    // The name row is y to y + 20; the card reaches 6 pixels past its rows, 8 pixels apart.
    const h = cardHeight(entry) - 8
    out += card(10, y - 6, width - 10, h)
    out += cluster(19, y - 6 + h / 2, 4.5, entry.color)
    const mark = pill(width - 7, y + 1, entry.pill, entry.isEdited ? '#ffb454' : entry.color)
    out += mark.out
    const room = width - mark.w - 44
    if (linked && entry.rel) spots.push({ index: i, top: PAD + y, left: PAD + 28, width: room, name: entry.name })
    else out += title(28, y + 15, entry.name, room, 13)
    if (entry.why) out += words(28, y + 34, cut(entry.why, fit(width - 38, 11)), 11, SOFT, '', entry.why)
    y += cardHeight(entry)
  })
  return sheet(whole, Math.max(1, y - 12), out, isStill, linked ? spots : undefined)
}

export type Change = { subject: string; age: string }

/** A commit subject on at most two lines, broken between words. */
export function wrap(text: string, most: number): string[] {
  if (text.length <= most) return [text]
  const space = text.lastIndexOf(' ', most)
  const at = space > most / 2 ? space : most
  return [text.slice(0, at), cut(text.slice(at).trim(), most)]
}

const subjectRoom = (width: number): number => fit(width - 2 * PAD - 66, 12)
const changeHeight = (change: Change, width: number): number => (wrap(change.subject, subjectRoom(width)).length > 1 ? 42 : 27)

export function changePages(changes: Change[], width: number, all: number): Change[][] {
  const room = all - 2 * PAD - FOOT
  const pages: Change[][] = []
  let page: Change[] = []
  let used = 0
  for (const change of changes) {
    const h = changeHeight(change, width)
    if (page.length > 0 && used + h > room) {
      pages.push(page)
      page = []
      used = 0
    }
    page.push(change)
    used += h
  }
  if (page.length > 0) pages.push(page)
  return pages
}

/** The commits, newest first: how long ago, then what changed. */
export function drawChanges(changes: Change[], whole: number, isStill = false): Sheet {
  const width = whole - 2 * PAD
  let out = ''
  let y = 0
  changes.forEach((change, i) => {
    const h = changeHeight(change, whole)
    if (i % 2) out += box(0, y, width, h, SOFT, 0.07)
    out += box(0, y + 5, 4, h - 10, '#a6ec6c', 0.75, 2)
    out += words(46, y + 17.5, change.age, 11, '#a6ec6c', 'text-anchor="end" font-weight="700"')
    const lines = wrap(change.subject, subjectRoom(whole))
    // Cut short on its second line: hovering either line shows the whole subject.
    const full = lines.join(' ') === change.subject ? undefined : change.subject
    lines.forEach((line, k) => {
      out += words(58, y + 17.5 + k * 15, line, 12, INK, '', full)
    })
    y += h
  })
  return sheet(whole, Math.max(1, y), out, isStill)
}

/** The big crab for the room left under a tab, or nothing when the room is too small for it. */
export function drawBuddy(
  pose: Pose,
  timeline: { t: number; landed: string[] }[],
  width: number,
  room: number,
  isStill = false,
  motion: Motion = 'calm',
  toolOut?: number,
  scratch?: number,
): Sheet | undefined {
  // Whole pane pixels to a crab pixel, so the edges stay crisp; never so big that it crowds the list.
  const u = Math.min(10, Math.floor(Math.min((room - 8) / (BIG.rows + 2), (width - 8) / (BIG.cols + 6))))
  if (u < 3) return undefined
  const w = (BIG.cols + 2) * u
  const height = (BIG.rows + 2) * u + 4
  const loop = isStill ? undefined : (seconds: number, offset = 0) => `begin="-${n(offset % seconds)}s" dur="${seconds}s" repeatCount="indefinite"`
  const x = Math.round((width - w) / 2) + u
  // Landings still to come paint in one by one as the crab on the map walks. Still: the crab as it is now;
  // the panel redraws later.
  const steps = isStill ? timeline.slice(0, 1) : timeline
  const source = svg(width, height, bigCrabWalk(x, u + 2, u, pose, steps, loop, motion, undefined, toolOut, scratch))
  // Too long for one drawing: now and the end alone.
  if (source.length > LIMIT && steps.length > 2) return drawBuddy(pose, [steps[0]!, steps[steps.length - 1]!], width, room, isStill, motion, toolOut, scratch)
  return { height, source }
}

/** A small funguy in a pose, for a picture button: whole crab pixels, `u` pane pixels each.
 * With a clock it idles as the big one does at rest (a glance, a blink, a hop, a wave); without, it stands still. */
export function drawIcon(pose: Pose, u = 2, loop?: Clock): Sheet {
  const width = (BIG.cols + 2) * u
  const height = (BIG.rows + 2) * u
  return { height, source: svg(width, height, bigCrab(u, u, u, pose, [], loop, 'calm')) }
}
