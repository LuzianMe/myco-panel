// Builds pal.html: your Myco-Brawn alone in its pocket, at work through a few of Claude's activities and then waving:
// your turn. Each step is the panel's own pocket drawing, put in fresh so its animation starts from the beginning.
//   npx tsx pal.mts [out folder]   then   python3 record-demo.py [out folder] ../../assets/pal.gif pal.html 360 300 300
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = resolve(process.argv[2] ?? '.')
const { buildGraph, draw, drawPocket } = await import(`${repo}/hooks/graph.ts`)
const { notes } = await import('./bakery.mts')

const graph = buildGraph(notes)
const now = 1_000_000_000
const base = { steps: [], used: [], trail: [], isStill: false, now, label: (q: string) => q, title: '', notes: undefined, checkedAt: '', toLookAt: undefined, ask: '', isRunning: false }
// The map is drawn once first: the pocket's view behind your Myco-Brawn comes from it.
draw(graph, { ...base, width: 600, height: 600 })
const W = 300
const H = 290
// What Claude does, and for how long (ms); the tools come out from under its cap.
const STEPS: [string, number, object][] = [
  ['reading', 4200, { isRunning: true, activity: 'reading', toolOut: 0 }],
  ['searching', 4200, { isRunning: true, activity: 'searching', toolOut: 0 }],
  ['watering', 6500, { isRunning: true, activity: 'water', toolOut: 0 }],
  ['laptop', 4200, { isRunning: true, activity: 'typing', toolOut: 0 }],
  ['your turn', 4400, { isRunning: false, isReady: true }],
]
let t = 0
const frames = STEPS.map(([name, ms, scene]) => {
  const pocket = drawPocket(graph, { ...base, width: W, height: H, ...scene })
  const frame = { t, name, svg: pocket.source.replace('<svg ', `<svg style="width:${W}px;height:${pocket.height}px;display:block" `) }
  t += ms
  return frame
})
const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#141722}#pal{width:${W}px;height:${H}px;display:flex;align-items:center;justify-content:center;padding:5px 30px}</style>
<div id="pal"></div>
<script>
const frames = ${JSON.stringify(frames)}
const show = f => { document.getElementById('pal').innerHTML = f.svg }
show(frames[0])
window.demoEnd = ${t}
window.play = () => frames.forEach(f => setTimeout(() => show(f), f.t))
</script>`
writeFileSync(resolve(outDir, 'pal.html'), html)
console.log('wrote pal.html to', outDir, `(${frames.map(f => f.name).join(', ')}; ${t / 1000} s)`)
