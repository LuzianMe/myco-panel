// The moods picture for the README: your Myco-Brawn at rest when the 5-hour limit is nearly spent, the 7-day one, the
// cache cooling and cold, and tired in the frost. Writes moods.html to the folder given (default: this folder) and
// shoots it, paused at 2.4 s, to ../../assets/moods.png with shoot.py (PYTHON=a Python with Playwright).
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const { buildGraph, draw, drawPocket } = await import('../../hooks/graph.ts')
const { notes } = await import('./bakery.mts')
const graph = buildGraph(notes)
const now = 1_000_000_000
const base = { steps: [], used: [], trail: [], isStill: false, now, label: (q: string) => q, title: '', notes: undefined, checkedAt: '', toLookAt: undefined, ask: '', isRunning: false }
draw(graph, { ...base, width: 600, height: 600 })
const moods: [string, string, object][] = [
  ['Tired', '5H nearly spent', { tired: true }],
  ['Wilting', '7D nearly spent', { wilting: true }],
  ['Snow', 'cache cooling', { chill: 'cooling', chillLeft: 240_000 }],
  ['Frost', 'cache cold', { chill: 'cold' }],
  ['Tired in the frost', '5H spent, cache cold', { tired: true, chill: 'cold' }],
]
const cells = moods.map(([name, why, mood]) => {
  const p = drawPocket(graph, { ...base, width: 240, height: 230, mood })
  return `<div class="c">${p.source.replace('<svg ', '<svg style="width:240px;height:' + p.height + 'px;display:block" ')}<b>${name}</b><i>${why}</i></div>`
})
writeFileSync(resolve(process.argv[2] ?? '.', 'moods.html'), `<!doctype html><style>body{margin:0;background:#1a1210;display:flex;gap:6px;padding:10px;font:13px 'DejaVu Sans',sans-serif;color:#f3e6d8}.c{display:flex;flex-direction:column;align-items:center}b{margin-top:2px}i{color:#b9a596;font-style:normal;font-size:11px}</style><body>${cells.join('')}</body>`)
const here = dirname(fileURLToPath(import.meta.url))
execFileSync(process.env.PYTHON ?? 'python3', ['-I', resolve(here, 'shoot.py'), resolve(process.argv[2] ?? '.', 'moods.html'), resolve(here, '../../assets/moods.png'), '1300', '222', '2', '2.4'], { stdio: 'inherit' })
