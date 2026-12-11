// Builds demo.html: a made-up chat beside the panel, played as one turn of the bakery's notes. The person types
// (the big crab watches the caret), Claude reads, searches, runs a command and edits (the small crab walks to each
// note, the big crab takes each pose, the notes cell and the Used count follow), commits (the changes cell), and
// ends its turn (the big crab waves: your turn). Every panel picture is the panel's own drawing at that moment;
// a new drawing replaces the last only when something changes, as in the app.
//   npx tsx demo.mts [out folder]   then   python3 record-demo.py [out folder]   (see that file)
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = resolve(process.argv[2] ?? '.')
const { buildGraph, draw, settleAt } = await import(`${repo}/hooks/graph.ts`)
const { notes } = await import('./bakery.mts')

const graph = buildGraph(notes)
const BASE = 1_000_000_000
const min = 60_000
const PANEL_W = 440
const PANEL_H = 600
const ask = 'can we add a seeded rye to the spring menu?'

type Use = 'read' | 'searched' | 'shell' | 'edited'
type Line = { kind: 'tool' | 'text'; text: string }
type State = {
  typed: string
  sent: boolean
  lines: Line[]
  used: { path: string; use: Use; count: number; at: number; why: { ask?: string; doing: string } }[]
  steps: { to: string; at: number }[]
  isRunning: boolean
  activity: 'thinking' | 'reading' | 'searching' | 'editing' | 'shell'
  endedAt?: number
  isReady: boolean
  changes: { subject: string; age: string }[]
  fresh: { text: string; isStale: boolean }
}
const state: State = {
  typed: '',
  sent: false,
  lines: [],
  used: [],
  steps: [],
  isRunning: false,
  activity: 'thinking',
  isReady: false,
  changes: [
    { subject: 'allergens: sesame in two loaves', age: '3h' },
    { subject: 'suppliers: new flour order day', age: '2d' },
    { subject: 'recipes: focaccia proof time', age: '3d' },
    { subject: 'staff rota: summer weekends', age: '4d' },
  ],
  fresh: { text: 'committed 3h ago', isStale: false },
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const label = (path: string) => path.replace(/\.md$/, '')

/** The chat as it stands: the person's message, Claude's steps and answer, the input line. */
function chat(): string {
  let out = ''
  if (state.sent) out += `<div class="you">${esc(ask)}</div>`
  for (const line of state.lines)
    out +=
      line.kind === 'tool'
        ? `<div class="tool"><span class="dot">●</span>${line.text}</div>`
        : `<div class="text">${line.text}</div>`
  if (state.isRunning) out += `<div class="working"><span class="spin">✻</span> ${esc({ thinking: 'Thinking', reading: 'Reading', searching: 'Searching', editing: 'Editing', shell: 'Running' }[state.activity])}…</div>`
  return out
}

/** The panel's drawing at clock time `now`. */
function panel(now: number): string {
  return draw(graph, {
    pal: 'Mossy Crumb',
    together: '1h 24m',
    used: state.used,
    trail: state.used.map(one => one.path).reverse(),
    steps: state.steps,
    isRunning: state.isRunning,
    activity: state.isRunning ? state.activity : undefined,
    isStill: false,
    now,
    label,
    title: 'bakery',
    notes: Object.keys(notes).length,
    checkedAt: '10:00',
    toLookAt: 6,
    ask: state.sent ? ask : '',
    width: PANEL_W,
    height: PANEL_H,
    fresh: state.fresh,
    changes: state.changes,
    endedAt: state.endedAt,
    typing: !state.sent && state.typed.length > 0 ? state.typed.length / ask.length : undefined,
    isReady: state.isReady,
  })
}

type Frame = { t: number; chat: string; input: string; used: number; svg?: string }
const frames: Frame[] = []
/** Records the page at `t` ms; `redraw` also draws the panel again. */
const at = (t: number, redraw = true) =>
  frames.push({ t, chat: chat(), input: state.sent ? '' : state.typed, used: state.used.length, svg: redraw ? panel(BASE + t) : undefined })

// At rest, then the person types; the big crab follows the caret (a new drawing every few letters, as the app's).
at(0)
for (let i = 1; i <= ask.length; i++) {
  state.typed = ask.slice(0, i)
  at(700 + i * 55, i % 3 === 0 || i === ask.length)
}
let t = 700 + ask.length * 55 + 500
state.sent = true
state.isRunning = true
at(t)

const step = (gap: number, path: string, use: Use, activity: State['activity'], tool: string, doing: string) => {
  t += gap
  state.activity = activity
  state.lines.push({ kind: 'tool', text: tool })
  state.used.unshift({ path, use, count: 1, at: BASE + t, why: { ask, doing } })
  state.steps.push({ to: path, at: BASE + t })
  at(t)
  // When the walk ends, one more drawing with the crab at rest, as the app draws once a walk is over.
  const rest = settleAt(state.steps) - BASE
  return rest
}
const settles: number[] = []
settles.push(step(1100, 'recipes/rye-loaf.md', 'read', 'reading', '<b>Read</b> recipes/rye-loaf.md', 'Read the rye recipe'))
settles.push(step(2300, 'supply/suppliers.md', 'searched', 'searching', '<b>Search</b> “seeds” in supply/', 'Found by searching “seeds”'))
settles.push(step(2300, 'safety/allergens.md', 'read', 'reading', '<b>Read</b> safety/allergens.md', 'Check sesame is listed'))
settles.push(step(2300, 'shop/pricing.md', 'shell', 'shell', '<b>Bash</b> grep flour shop/pricing.md', 'Compare flour costs'))
settles.push(step(2300, 'plans/spring-menu.md', 'edited', 'editing', '<b>Update</b> plans/spring-menu.md <span class="add">+4</span>', 'Add seeded rye to the menu'))

// The commit: the changes cell shows it.
t += 2200
state.activity = 'shell'
state.lines.push({ kind: 'tool', text: '<b>Bash</b> notes-commit "spring menu: add seeded rye"' })
state.changes = [{ subject: 'spring menu: add seeded rye', age: 'now' }, ...state.changes]
state.fresh = { text: 'committed just now', isStale: false }
at(t)

// The answer, and the turn ends.
t += 1500
state.lines.push({
  kind: 'text',
  text: 'Added a <b>seeded rye</b> to the spring menu at $7.50, from the rye-loaf recipe with sunflower and sesame. Sesame is now listed in the allergens, and the seeds come with the Tuesday flour order. Committed.',
})
state.isRunning = false
state.endedAt = BASE + t
state.isReady = true
at(t)
// Once the last walk is over: the drawing at rest, the crab waving.
const lastRest = Math.max(...settles)
if (lastRest > t) at(lastRest + 150)
const END = Math.max(t, lastRest) + 3500

const data = JSON.stringify({ frames, end: END })
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0 }
  body { width: 1000px; height: 700px; background: #0b0d13; font: 14px/1.45 'DejaVu Sans', sans-serif; color: #e6e9f2; display: flex; gap: 16px; padding: 16px }
  .chat { flex: 1; background: #141722; border: 1px solid #22263a; border-radius: 12px; display: flex; flex-direction: column; overflow: hidden }
  .bar, .pbar { height: 34px; display: flex; align-items: center; padding: 0 14px; color: #8d94a8; font-size: 12px; border-bottom: 1px solid #22263a; gap: 8px }
  .log { flex: 1; padding: 16px 18px; display: flex; flex-direction: column; gap: 9px; overflow: hidden; justify-content: flex-end }
  .you { align-self: flex-end; background: #262b3d; padding: 8px 12px; border-radius: 12px; max-width: 85% }
  .tool { color: #b8bdcc; font-family: 'DejaVu Sans Mono', monospace; font-size: 12.5px }
  .tool b { color: #e6e9f2 } .dot { color: #a6ec6c; margin-right: 8px } .add { color: #a6ec6c }
  .text { margin-top: 4px }
  .working { color: #e07a5f; font-size: 13px } .spin { display: inline-block; animation: spin 1.2s linear infinite }
  @keyframes spin { to { transform: rotate(360deg) } }
  .input { margin: 0 14px 14px; border: 1px solid #343a52; border-radius: 10px; padding: 10px 12px; min-height: 42px; color: #e6e9f2 }
  .input .hint { color: #5d6478 } .caret { display: inline-block; width: 1px; height: 16px; background: #e6e9f2; vertical-align: -3px; animation: blink 1s steps(1) infinite }
  @keyframes blink { 50% { opacity: 0 } }
  .panel { width: ${PANEL_W + 24}px; background: #141722; border: 1px solid #22263a; border-radius: 12px; overflow: hidden }
  .tabs { display: flex; gap: 6px; padding: 10px 12px 8px; flex-wrap: wrap }
  .tabs span { background: #262b3d; border-radius: 8px; padding: 3px 10px; font-size: 13px }
  .tabs span.on { background: #f1f2f6; color: #141722 }
  .pic { padding: 0 12px; height: ${PANEL_H}px } .pic img { display: block; width: ${PANEL_W}px; height: ${PANEL_H}px }
</style></head><body>
  <div class="chat"><div class="bar">Chat · bakery notes</div><div class="log" id="log"></div><div class="input" id="input"></div></div>
  <div class="panel"><div class="tabs"><span class="on">Map</span><span id="used">Used 0</span><span>Look 6</span><span>Log</span><span>Tools</span></div><div class="pic"><img id="pic"></div></div>
<script>
  const { frames, end } = ${data}
  const log = document.getElementById('log'), input = document.getElementById('input'), pic = document.getElementById('pic'), used = document.getElementById('used')
  const show = f => {
    log.innerHTML = f.chat
    input.innerHTML = f.input ? f.input.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '<span class="caret"></span>' : '<span class="caret"></span><span class="hint">Reply…</span>'
    used.textContent = 'Used ' + f.used
    if (f.svg) pic.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(f.svg)))
  }
  window.demoEnd = end
  window.play = () => { const start = performance.now(); frames.forEach(f => setTimeout(() => show(f), f.t)) }
  show(frames[0])
</script></body></html>`
writeFileSync(resolve(outDir, 'demo.html'), html)
console.log(`wrote demo.html (${frames.length} frames, ${frames.filter(f => f.svg).length} drawings, ${(END / 1000).toFixed(1)} s) to ${outDir}`)
