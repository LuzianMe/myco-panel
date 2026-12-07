// Draws the README images with the panel's own drawing code, from an invented bakery's notes:
//   screens.png   the desktop panel: the map, the map in a short pane, Used and To look at
//   terminal.png  the panel in a terminal: tabs, the half-block map with the mini crab, the turn's notes
//   single.png    the desktop map alone, at twice the size (for the Myco Notes README)
//   wide.png      the map in a wide pane: the map, the notes, the changes and the big crab
// Run from this folder: npm install, then  npx tsx screens.mts [out folder]   (default: ../../assets)
// Animations are not drawn: each image is the first frame. Fonts: DejaVu Sans and DejaVu Sans Mono.
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = resolve(process.argv[2] ?? resolve(repo, 'assets'))
const { buildGraph, areasOf, crabColors, draw } = await import(`${repo}/hooks/graph.ts`)
const { bigCrab, BIG } = await import(`${repo}/hooks/pixel.ts`)
const { cells } = await import(`${repo}/hooks/cells.ts`)
const { drawBuddy, drawUsed, drawLook } = await import(`${repo}/hooks/tables.ts`)

const notes: Record<string, string> = {}
const add = (path: string, area: string, links: string[]) => {
  notes[path] = `---\narea: ${area}\n---\n${links.map(l => `[[${l}]]`).join(' ')}`
}
add('plans/spring-menu.md', 'Plans', ['rye-loaf', 'allergens', 'pricing', 'suppliers', 'seasonal-fruit', 'second-oven'])
add('plans/second-oven.md', 'Plans', ['pricing', 'equipment', 'opening-hours'])
add('plans/summer-menu.md', 'Plans', ['spring-menu', 'seasonal-fruit'])
add('plans/catering.md', 'Plans', ['pricing', 'allergens'])
add('plans/holiday-orders.md', 'Plans', ['opening-hours', 'staff-rota'])
add('plans/website-refresh.md', 'Plans', ['website'])
for (const [name, extra] of [
  ['rye-loaf', ['sourdough-starter', 'flours']],
  ['sourdough-starter', ['flours']],
  ['croissants', ['butter', 'flours']],
  ['baguette', ['flours', 'sourdough-starter']],
  ['seeded-rolls', ['rye-loaf', 'flours']],
  ['cinnamon-buns', ['butter']],
  ['focaccia', ['flours']],
  ['seasonal-fruit', ['suppliers']],
] as const)
  add(`recipes/${name}.md`, 'Recipes', [...extra])
for (const [name, extra] of [
  ['suppliers', ['flours', 'butter']],
  ['flours', []],
  ['butter', []],
  ['packaging', ['suppliers']],
  ['deliveries', ['suppliers', 'opening-hours']],
] as const)
  add(`supply/${name}.md`, 'Supply', [...extra])
for (const [name, extra] of [
  ['allergens', ['rye-loaf', 'croissants', 'seeded-rolls']],
  ['hygiene', ['equipment']],
  ['inspections', ['hygiene']],
  ['labels', ['allergens', 'packaging']],
] as const)
  add(`safety/${name}.md`, 'Safety', [...extra])
for (const [name, extra] of [
  ['pricing', ['flours', 'butter']],
  ['opening-hours', []],
  ['staff-rota', ['opening-hours']],
  ['website', ['menu-photos', 'opening-hours']],
  ['till', ['pricing']],
  ['equipment', []],
  ['loyalty-cards', ['till']],
] as const)
  add(`shop/${name}.md`, 'Shop', [...extra])
for (const [name, extra] of [
  ['2026-02', ['spring-menu']],
  ['2026-03', ['second-oven']],
  ['meetings', ['staff-rota']],
  ['ideas', ['summer-menu']],
  ['menu-photos', ['website']],
  ['customer-notes', ['allergens']],
] as const)
  add(`logs/${name}.md`, 'Log', [...extra])

const graph = buildGraph(notes)
const now = 1_000_000_000
const min = 60_000
const used = [
  { path: 'plans/spring-menu.md', use: 'edited', count: 2, at: now - 1 * min, why: { ask: 'can we add a seeded rye to the spring menu?', doing: 'Add seeded rye to the menu' } },
  { path: 'recipes/rye-loaf.md', use: 'read', count: 1, at: now - 2 * min, why: { doing: 'Read the rye recipe' } },
  { path: 'safety/allergens.md', use: 'read', count: 1, at: now - 3 * min, why: { doing: 'Check sesame is listed' } },
  { path: 'shop/pricing.md', use: 'shell', count: 1, at: now - 4 * min, why: { doing: 'Compare flour costs' } },
  { path: 'supply/suppliers.md', use: 'searched', count: 1, at: now - 5 * min, why: { doing: 'Found by searching “seeds”' } },
]
// The crab has walked the turn and waits on the last note.
const steps = [...used].reverse().map(one => ({ to: one.path, at: now - 30 * min }))
const label = (path: string) => path.replace(/\.md$/, '')
const scene = {
  used,
  trail: [...used].reverse().map(one => one.path),
  steps,
  isRunning: true,
  isStill: true,
  now,
  label,
  title: 'bakery',
  notes: Object.keys(notes).length,
  checkedAt: '10:00',
  toLookAt: 6,
  ask: 'can we add a seeded rye to the spring menu?',
  fresh: { text: 'committed 12m ago', isStale: false },
  changes: [
    { subject: 'spring menu: add seeded rye', age: '12m' },
    { subject: 'allergens: sesame in two loaves', age: '3h' },
    { subject: 'suppliers: new flour order day', age: '2d' },
    { subject: 'recipes: focaccia proof time', age: '3d' },
    { subject: 'staff rota: summer weekends', age: '4d' },
    { subject: 'pricing: butter went up', age: '5d' },
    { subject: 'website: new opening hours', age: '6d' },
  ],
}
const colorOf = (path: string) => {
  const area = graph.notes.find((n: { path: string }) => n.path === path)?.area
  return areasOf(graph).find((a: { name: string }) => a.name === area)?.color ?? '#a6ec6c'
}
const entries = used.map(one => ({
  name: label(one.path).split('/').pop()!,
  color: colorOf(one.path),
  pill: one.use === 'shell' ? 'in shell' : one.use,
  isEdited: one.use === 'edited',
  ask: scene.ask,
  why: one.why.doing,
}))
const rows = [
  { kind: 'head', group: 'uncommitted', name: 'Not committed', detail: '1' },
  { kind: 'item', group: 'uncommitted', name: 'spring-menu.md', detail: '' },
  { kind: 'head', group: 'followups', name: 'Follow-ups passed', detail: '2' },
  { kind: 'item', group: 'followups', name: 'plans/second-oven', detail: 'due Mar 1' },
  { kind: 'item', group: 'followups', name: 'suppliers', detail: 'due Mar 4' },
  { kind: 'head', group: 'reviews', name: 'Reviews due', detail: '1' },
  { kind: 'item', group: 'reviews', name: 'allergens', detail: 'due Mar 10' },
  { kind: 'head', group: 'missing', name: 'Missing references', detail: '1' },
  { kind: 'item', group: 'missing', name: 'website', detail: '→ menu-photos.md' },
  { kind: 'head', group: 'other', name: 'Other warnings', detail: '1' },
  { kind: 'item', group: 'other', name: 'pricing', detail: 'summary too long (214/200)' },
]


// The desktop panel.
// Place a drawing (its own <svg>) at x, y, shown `w` wide.
const place = (svg: string, x: number, y: number, w: number, h: number) =>
  svg.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, `<svg $1x="${x}" y="${y}" width="${w}" height="${h}"`)
const card = (x: number, y: number, w: number, h: number, title: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#141722" stroke="#22263a"/>` +
  `<text x="${x + 17}" y="${y + 28}" font-size="13" font-weight="700" fill="#8d94a8" font-family="DejaVu Sans">${title}</text>`

const W = 1562
const H = 868
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#0b0d13"/>`
svg += card(20, 20, 494, 820, 'Map')
svg += place(draw(graph, { ...scene, width: 460, height: 770 }), 37, 60, 460, 770)
svg += card(534, 20, 494, 420, 'Map, short pane')
svg += place(draw(graph, { ...scene, width: 460, height: 370 }), 551, 60, 460, 370)
const usedSheet = drawUsed(entries, 460, true)
svg += card(534, 461, 494, usedSheet.height + 70, 'Used')
svg += place(usedSheet.source, 551, 501, 460, usedSheet.height)
const lookSheet = drawLook(rows, 460, true)
// The big crab in the room left under the list, in the colors the walk gave it.
const look = crabColors(graph, steps, now)
const lookBuddy = drawBuddy('look', [{ t: 0, landed: look }], 460, 230, true)!
svg += card(1048, 20, 494, lookSheet.height + lookBuddy.height + 80, 'To look at')
svg += place(lookSheet.source, 1065, 60, 460, lookSheet.height)
svg += place(lookBuddy.source, 1065, 70 + lookSheet.height, 460, lookBuddy.height)
// Its pose on each of the other tabs.
const poseTop = 20 + lookSheet.height + lookBuddy.height + 100
const u = 3.6
const cell = 494 / 4
svg += card(1048, poseTop, 494, H - 20 - poseTop, 'The crab under Used, To look at, Changes, Tools')
;(['used', 'look', 'changes', 'links'] as const).forEach((pose, k) =>
  (svg += bigCrab(1048 + k * cell + (cell - BIG.cols * u) / 2, poseTop + 44, u, pose, look)))
svg += '</svg>'

const png = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'width', value: W } }).render().asPng()
writeFileSync(resolve(outDir, 'screens.png'), png)

// A terminal pane, as the panel lays it out: tabs, the line above the map, the map, the turn's notes.
const columns = 48
const mapRows = Math.round((columns - 3) / 2.3)
const mapCols = Math.round(mapRows * 2.3)
const CW = 10, CH = 20
const texts: string[] = []
const text = (row: number, col: number, t: string, fill: string, bold = false) =>
  texts.push(`<text x="${16 + col * CW}" y="${16 + row * CH + 15}" fill="${fill}" font-family="DejaVu Sans Mono" font-size="16"${bold ? ' font-weight="700"' : ''} xml:space="preserve">${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`)
text(0, 0, '[ Map ]', '#7fb6ff', true)
text(0, 8, '[ Used 5 ] [ Look 6 ] [ Log ] [ Tools ] ↻', '#c8ccd8')
text(2, 0, 'bakery · 36 notes · “can we add a seeded r…', '#8d94a8')
const grid = cells(graph, { used, steps, now, isStill: false, cols: mapCols, rows: mapRows })
let px = ''
grid.forEach((row: { text: string; color?: string; backgroundColor?: string }[], r: number) => {
  let c = 0
  for (const run of row) for (const ch of run.text) {
    const x = 16 + c * CW, y = 16 + (3 + r) * CH
    if (run.backgroundColor) px += `<rect x="${x}" y="${y + CH / 2}" width="${CW}" height="${CH / 2}" fill="${run.backgroundColor}"/>`
    if (ch === '▀' && run.color) px += `<rect x="${x}" y="${y}" width="${CW}" height="${CH / 2}" fill="${run.color}"/>`
    if (ch === '▄' && run.color) px += `<rect x="${x}" y="${y + CH / 2}" width="${CW}" height="${CH / 2}" fill="${run.color}"/>`
    c++
  }
})
const turn = [...used].reverse()
turn.forEach((one, k) => {
  const row = 3 + mapRows + k
  const isLast = k === turn.length - 1
  text(row, 0, `${String(k + 1).padStart(2)} `, '#8d94a8')
  text(row, 3, '●', colorOf(one.path))
  text(row, 5, label(one.path).split('/').pop()!, isLast ? '#e6e9f2' : '#9aa0b2', isLast)
  const name = label(one.path).split('/').pop()!
  text(row, 5 + name.length + 2, one.use + (isLast ? ' · last' : ''), '#8d94a8')
})
const TW = 32 + columns * CW
const TH = 32 + (3 + mapRows + turn.length) * CH
const termSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TW}" height="${TH}"><rect width="${TW}" height="${TH}" rx="12" fill="#1e2128"/>${px}${texts.join('')}</svg>`
writeFileSync(resolve(outDir, 'terminal.png'), new Resvg(termSvg, { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans Mono' }, fitTo: { mode: 'zoom', value: 2 } }).render().asPng())

// The desktop map alone, twice the size.
const map = draw(graph, { ...scene, width: 460, height: 740 })
  .replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, '<svg $1x="16" y="16" width="460" height="740"')
const singleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="492" height="772"><rect width="492" height="772" rx="12" fill="#141722"/>${map}</svg>`
writeFileSync(resolve(outDir, 'single.png'), new Resvg(singleSvg, { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'zoom', value: 2 } }).render().asPng())
console.log('wrote screens.png, terminal.png and single.png to', outDir)

// wide.png: a wide pane: the map kept square at the left, the notes, the changes and the big crab at the right.
const wideMap = draw(graph, { ...scene, width: 1100, height: 470 })
const wideSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1132" height="502"><rect width="1132" height="502" rx="12" fill="#141722"/>${place(wideMap, 16, 16, 1100, 470)}</svg>`
writeFileSync(resolve(outDir, 'wide.png'), new Resvg(wideSvg, { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'zoom', value: 1.5 } }).render().asPng())
console.log('wrote wide.png to', outDir)
