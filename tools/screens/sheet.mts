// Every situation of your Myco-Brawn in its pocket on one page (sheet.html in the folder given), alive: to look over a change
// of its drawing. Usage: npx tsx sheet.mts OUTDIR [title] [lead]
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const { buildGraph, draw, drawPocket } = await import('../../hooks/graph.ts')
const { notes } = await import('./bakery.mts')
const graph = buildGraph(notes)
const now = 1_000_000_000
const base = { steps: [], used: [], trail: [], isStill: false, now, label: (q: string) => q, title: '', notes: undefined, checkedAt: '', toLookAt: undefined, ask: '', isRunning: false }
draw(graph, { ...base, width: 600, height: 600 })
const run = (activity: string, more = {}) => ({ isRunning: true, activity, ...more })
const mess = (kind: string, cleaning?: number) => ({ mess: { kind, seed: 3, cleaning } })
const names = Object.keys(notes)
const landed = names.slice(0, 10).map((to, k) => ({ to, at: now - 900_000 + k * 1000, n: 1 }))
export const cells: [string, object][] = [
  ['En reposo', {}], ['Listo, te espera', { isReady: true }], ['Se rasca bajo el gorro', { scratch: 0 }],
  ['Pensando', run('thinking')], ['Leyendo', run('reading')], ['Buscando', run('searching')], ['Escribiendo', run('editing')],
  ['Cosechando', run('shell')], ['Regando', run('water', { toolOut: 0 })], ['En la computadora', run('typing')], ['Con el engrane', run('gear')], ['Saca una herramienta', run('gear', { toolOut: 0 })],
  ['Un bocadillo', { snack: { since: 0, isRefused: false, crumbs: 3 } }], ['Ya no quiere más', { snack: { since: 0, isRefused: true } }],
  ['Limpia lo podrido', mess('rot', 0)], ['La telaraña', mess('cobweb', 0)], ['El bicho', mess('bug', 0)], ['Las migas', mess('crumbs', 0)], ['El nudo', mess('knot', 0)], ['El charco', mess('puddle', 0)],
  ['Cansado', { mood: { tired: true } }], ['Marchito', { mood: { wilting: true } }], ['Se enfría', { mood: { chill: 'cooling', chillLeft: 240_000 } }], ['Congelado', { mood: { chill: 'cold' } }],
  ['Saca el pergamino', run('editing', { toolOut: 0 })], ['Saca el libro', run('reading', { toolOut: 0 })], ['Saca la lupa', run('searching', { toolOut: 0 })], ['Saca la computadora', run('typing', { toolOut: 0 })],
  ['Algo podrido', mess('rot')], ['Una telaraña', mess('cobweb')], ['Un bicho', mess('bug')], ['Migas en el suelo', mess('crumbs')], ['Un nudo', mess('knot')], ['Un charco', mess('puddle')],
  ['Pintado por las notas', { steps: landed }], ['Un color nuevo', { steps: [...landed.slice(0, 2), { to: names[4]!, at: now - 100, n: 2 }, { to: names[7]!, at: now - 50, n: 2 }] }],
]
const out = cells.map(([name, scene]) => {
  draw(graph, { ...base, width: 600, height: 600, ...scene } as never)
  const p = drawPocket(graph, { ...base, width: 300, height: 290, ...scene } as never)!
  return `<figure data-size="${p.source.length}">${p.source.replace('<svg ', `<svg style="width:300px;height:${p.height}px" `)}<figcaption>${name}</figcaption></figure>`
})
const dir = resolve(process.argv[2] ?? '.')
mkdirSync(dir, { recursive: true })
writeFileSync(resolve(dir, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${process.argv[3] ?? 'Sheet'}</title><style>body{margin:0;background:#12151e;color:#e8e6ef;font:17px/1.5 system-ui,sans-serif}main{max-width:1300px;margin:auto;padding:20px 12px 60px}h1{font-size:clamp(24px,5vw,34px);margin:0}p{color:#b9b4c8}.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}figure{margin:0;background:#1a1e2a;border-radius:14px;padding:12px 0;text-align:center;overflow:hidden}svg{display:inline-block}</style><main><h1>${process.argv[3] ?? 'Sheet'}</h1><p>${process.argv[4] ?? ''}</p><div class="g">${out.join('')}</div></main></html>`)
const big = [[300, 600], [700, 700], [1200, 900], [500, 1400]].map(([width, height]) => `${width}x${height} ` + cells.map(([name, scene]) => [draw(graph, { ...base, width, height, ...scene } as never).length, name] as const).sort((a, b) => b[0] - a[0]).slice(0, 1).join())
console.log(big.join('\n'))
console.log(cells.map(([name], k) => `${name}: ${out[k]!.length}`).join('\n'))
