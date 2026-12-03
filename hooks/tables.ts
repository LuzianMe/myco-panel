// Pure: the "Used" and "To look at" pages as drawn tables. One SVG unit is one pane pixel.
import { INK, SOFT, cut, esc, n, words } from './graph'
import { COLORS, type Row } from './notes'

export type Entry = { name: string; color: string; pill: string; isEdited: boolean; ask: string; why: string }
export type Sheet = { source: string; height: number }

const HEAD = 18
const GROUP = 30
const ROW = 27
const ASK = 30

const fit = (px: number, size: number): number => Math.max(4, Math.floor(px / (size * 0.56)))

const sheet = (width: number, height: number, body: string): Sheet => ({
  height,
  // Wider markup than the pane, so the surface scales it down rather than up.
  source: `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 3}" height="${height * 3}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, system-ui, sans-serif">${body}</svg>`,
})

const box = (x: number, y: number, w: number, h: number, fill: string, opacity: number, rx = 6): string =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${rx}" fill="${fill}" opacity="${opacity}"/>`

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
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}"><tspan fill="${SOFT}">${esc(folder)}</tspan><tspan fill="${INK}" font-weight="700">${esc(name)}</tspan></text>`
}

/** A tinted label ending at `right`; gives back its width. */
function pill(right: number, y: number, text: string, color: string): { out: string; w: number } {
  const w = Math.round(text.length * 6.8 + 16)
  return {
    out: box(right - w, y, w, 18, color, 0.18, 9) + words(right - w / 2, y + 12.5, text, 10.5, color, 'text-anchor="middle" font-weight="700"'),
    w,
  }
}

const heightOf = (row: Row): number => (row.kind === 'head' ? GROUP : ROW)

/** Rows in pages of at most `room` pixels; a group split over pages is named again. */
export function lookPages(rows: Row[], room: number): Row[][] {
  const pages: Row[][] = []
  let page: Row[] = []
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

export function drawLook(rows: Row[], width: number): Sheet {
  let out = words(14, 11, 'NOTE', 9, SOFT, 'font-weight="700" letter-spacing="1"')
  out += words(width - 10, 11, 'WHAT', 9, SOFT, 'text-anchor="end" font-weight="700" letter-spacing="1"')
  let y = HEAD
  let stripe = false
  for (const row of rows) {
    const color = COLORS[row.group]
    if (row.kind === 'head') {
      out += box(0, y + 3, width, 24, color, 0.2)
      out += box(0, y + 3, 4, 24, color, 1, 2)
      out += words(14, y + 19.5, row.name.toUpperCase(), 11.5, color, 'font-weight="800" letter-spacing="0.6"')
      out += words(width - 10, y + 20, row.detail, 13, color, 'text-anchor="end" font-weight="800"')
      stripe = false
      y += GROUP
      continue
    }
    if (stripe) out += box(0, y, width, ROW, SOFT, 0.07)
    stripe = !stripe
    out += box(0, y + 5, 4, ROW - 10, color, 0.75, 2)
    const detail = brief(row.detail)
    let taken = 0
    if (detail) {
      const mark = pill(width - 6, y + 4.5, cut(detail, fit(width * 0.46, 11)), color)
      out += mark.out
      taken = mark.w
    }
    out += title(14, y + 18, row.name, width - taken - 28, 12.5)
    y += ROW
  }
  return sheet(width, y + 2, out)
}

const cardHeight = (entry: Entry): number => (entry.why ? 45 : 30)

/** Pages of at most `room` pixels, each counting the request headings it needs. */
export function usedPages(entries: Entry[], room: number): Entry[][] {
  const pages: Entry[][] = []
  let page: Entry[] = []
  let used = 0
  for (const entry of entries) {
    const heading = page.length === 0 || page[page.length - 1]!.ask !== entry.ask ? ASK : 0
    const h = cardHeight(entry) + 5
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

/** The notes under the request they served, each with why it was opened. */
export function drawUsed(entries: Entry[], width: number): Sheet {
  let out = ''
  let y = 0
  entries.forEach((entry, i) => {
    // One heading for a run of notes, so the question is not repeated on every card.
    if (i === 0 || entries[i - 1]!.ask !== entry.ask) {
      out += words(2, y + 10, 'YOU ASKED', 9, '#e8df7a', 'font-weight="800" letter-spacing="1"')
      out += words(2, y + 24, entry.ask ? `“${cut(entry.ask, fit(width - 16, 11.5))}”` : 'not recorded', 11.5, entry.ask ? INK : SOFT)
      y += ASK
    }
    const h = cardHeight(entry)
    out += box(10, y, width - 10, h, SOFT, 0.09, 8)
    out += box(10, y + 6, 4, h - 12, entry.color, 1, 2)
    const mark = pill(width - 7, y + 6, entry.pill, entry.isEdited ? '#ffb454' : entry.color)
    out += mark.out
    out += title(23, y + 20, entry.name, width - mark.w - 38, 13)
    if (entry.why) out += words(23, y + 36, cut(entry.why, fit(width - 32, 11)), 11, SOFT)
    y += h + 5
  })
  return sheet(width, Math.max(1, y), out)
}

export type Change = { subject: string; age: string }

/** A commit subject on at most two lines, broken between words. */
export function wrap(text: string, most: number): string[] {
  if (text.length <= most) return [text]
  const space = text.lastIndexOf(' ', most)
  const at = space > most / 2 ? space : most
  return [text.slice(0, at), cut(text.slice(at).trim(), most)]
}

const subjectRoom = (width: number): number => fit(width - 66, 12)
const changeHeight = (change: Change, width: number): number => (wrap(change.subject, subjectRoom(width)).length > 1 ? 42 : 27)

export function changePages(changes: Change[], width: number, room: number): Change[][] {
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
export function drawChanges(changes: Change[], width: number): Sheet {
  let out = ''
  let y = 0
  changes.forEach((change, i) => {
    const h = changeHeight(change, width)
    if (i % 2) out += box(0, y, width, h, SOFT, 0.07)
    out += box(0, y + 5, 4, h - 10, '#a6ec6c', 0.75, 2)
    out += words(46, y + 17.5, change.age, 11, '#a6ec6c', 'text-anchor="end" font-weight="700"')
    wrap(change.subject, subjectRoom(width)).forEach((line, k) => {
      out += words(58, y + 17.5 + k * 15, line, 12, INK)
    })
    y += h
  })
  return sheet(width, Math.max(1, y), out)
}
