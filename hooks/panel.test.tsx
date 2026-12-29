import { expect, mock, test } from 'claude-code/testing'

import { LIMIT, ZOOM, arrange, drawPocket, areasOf, buildGraph, crabColors, crabLook, crabTimeline, draw, layoutDots, mapOf, pick, sameLayer, seat, strandsOf, legsOf, route, settleAt, tipsOf } from './graph'
import { PLACES, POSES, bigCrab, poseArt, shade, soaked, startPalette } from './pixel'
import { cells } from './cells'
import { brief, changePages, drawBuddy, drawChanges, wrap, drawLook, drawStrip, drawUsed, lookPages, usedPages } from './tables'
import { isAtLeast, addUse, ago, askOf, commitsOf, fixRequest, freshness, searchHits, changedPaths, gitItems, layout, noteOf, notesInCommand, parseLint, rows, unsorted } from './notes'

/** Whether any drawing (Svg) on a mounted surface has `pattern` in its source: `find` matches tags, keys and text only. */
const drawn = async (ui: { findAll: (q: { type: string }) => Promise<unknown[]> }, pattern: RegExp) =>
  (await ui.findAll({ type: 'Svg' })).some(one => pattern.test(String((one as { props?: { source?: unknown } }).props?.source ?? '')))

const LAY = layout('/home/u/lab', 'MYCO_DIR=myco-notes\n# NOTES_DIR=x\nTOOLS_DIR="myco-notes/tools"\n')

test('only notes count as notes', () => {
  expect(noteOf(LAY, '/home/u/lab/myco-notes/network.md')).toBe('myco-notes/network.md')
  expect(noteOf(LAY, '/home/u/lab/AGENTS.md')).toBe('AGENTS.md')
  expect(noteOf(LAY, '/home/u/lab/myco-notes/docs/FORMAT.md')).toBe(undefined)
  expect(noteOf(LAY, '/home/u/lab/README.md')).toBe(undefined)
  expect(noteOf(LAY, '/home/u/other/myco-notes/a.md')).toBe(undefined)
  expect(layout('/r', '').notes).toBe('notes')
})

test('shell commands name notes only when they point at the repository', () => {
  const of = (command: string, cwd = '/home/u') => notesInCommand(LAY, command, cwd, '/home/u')
  expect(of('cat ~/lab/myco-notes/network.md')).toEqual(['myco-notes/network.md'])
  expect(of('cd /home/u/lab && sed -n 1p myco-notes/server.md AGENTS.md')).toEqual(['myco-notes/server.md', 'AGENTS.md'])
  expect(of('grep x runbook.md', '/home/u/lab/myco-notes')).toEqual(['myco-notes/runbook.md'])
  expect(of('cat README.md', '/home/u/code')).toEqual([])
  expect(of('ssh box cat /home/u/lab/myco-notes/server.md')).toEqual([])
})

test('a note keeps the strongest use and moves to the front', () => {
  let list = addUse([], 'a.md', 'edited')
  list = addUse(list, 'b.md', 'read')
  list = addUse(list, 'a.md', 'read')
  expect(list).toEqual([
    { path: 'a.md', use: 'edited', count: 2 },
    { path: 'b.md', use: 'read', count: 1 },
  ])
})

test('lint, git and inbox are read', () => {
  const report = parseLint(
    LAY,
    'WARN  myco-notes/a.md:3 follow-up date 2026-12-01 has passed (about); re-check or mark DONE\n' +
      'ERROR myco-notes/b.md:4 secret-looking string (token; remove it)\n' +
      'WARN  myco-notes/c.md:1 reference to missing note `d.md`\n' +
      'INFO  myco-notes/c.md:1 no other note mentions this file by name\n' +
      'notes-lint: 3 notes, 1 errors, 2 warnings, 1 info\n',
  )
  expect(report?.notes).toBe(3)
  expect(report?.items.map(item => item.group)).toEqual(['followups', 'secrets', 'missing'])
  expect(report?.items[1]?.text).toBe('b.md:4 secret-looking string')
  expect(parseLint(LAY, 'Traceback')).toBe(undefined)

  const changed = changedPaths('R  myco-notes/new.md\0myco-notes/old.md\0 M src/x.py\0')
  expect(changed).toEqual(['myco-notes/new.md', 'src/x.py'])
  expect(gitItems(LAY, changed).map(item => item.group)).toEqual(['sync', 'uncommitted'])
  expect(gitItems(LAY, ['myco-notes/a.md', 'myco-notes/sync-tracker.md']).length).toBe(2)

  expect(unsorted('# Inbox\n## one\ntext\n## two\n→ moved to a.md (2026-01-01)\n')).toEqual(['one'])
})

test('the pane shows used notes and what needs attention', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  const files: Record<string, string> = {
    '/home/u/lab/.myco-notes.conf': 'MYCO_DIR=myco-notes\n',
    '/home/u/lab/myco-notes/network.md': 'x',
    '/home/u/.claude/plugins/installed_plugins.json': JSON.stringify({
      plugins: { 'myco-notes@myco-notes': [{ installPath: '/kit' }] },
    }),
  }
  const ran: string[][] = []
  on('command.register', () => ({ value: { command: 'myco-panel' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/home/u/lab' }))
  on('fs.exists', (_, e) => ({ value: e.path in files || e.path.startsWith('/kit/') }))
  on('fs.read', (_, e) => {
    const text = files[e.path]
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  const listed: Record<string, { name: string; kind: 'file' | 'dir' }[]> = {
    '/home/u/lab/myco-notes': [
      { name: 'network.md', kind: 'file' },
      { name: 'plans', kind: 'dir' },
    ],
    '/home/u/lab/myco-notes/plans': [{ name: 'next.md', kind: 'file' }],
  }
  const walked: string[] = []
  on('fs.list', (_, e) => {
    walked.push(e.path)
    return { value: (listed[e.path] ?? []).map(entry => ({ ...entry, size: 1, mtimeMs: 0, isLink: false })) }
  })
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const stdout =
      e.argv[0] === 'git'
        ? ''
        : 'WARN  myco-notes/a.md:3 follow-up date 2026-12-01 has passed (about)\nnotes-lint: 7 notes, 0 errors, 1 warnings, 0 info\n'
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('tool.call', () => ({ result: {} }))
  on('turn.start', (_, e) => e)
  const filled: string[] = []
  on('store.get', () => ({ value: 'https://x.lan/notes/index.html' }))
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('session.version', () => ({ value: { version: '2.1.337', base: '2.1.337', builtAt: '' } }))

  await $.session.start({ cwd: '/home/u/lab', surface: 'desktop', isInteractive: true })
  await clock.advance(1)
  await $.tool.call({ tool: 'Read', file_path: '/home/u/lab/myco-notes/network.md' })

  expect(walked).toContain('/home/u/lab/myco-notes/plans')
  expect(ran.find(argv => argv[0] === 'python3')?.[2]).toBe('/kit/skills/myco-notes/tools/notes-lint.py')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'myco-panel',
      surface,
      component: 'Pane',
      requestId: 'myco-panel',
      props: {
        title: 'Notes',
        isFocused: false,
        bodyColumns: 50,
        placement: 'dock',
        scroll: { offset: 0, bodyRows: 30 },
        view: {},
      },
    })
    // The desktop draws tables, the terminal writes lines.
    const shows = (text: RegExp) =>
      surface === 'desktop' ? ui.find({ type: 'Svg' }) : ui.find({ type: 'Text', text })
    await ui.press({ key: 'used' })
    expect(await shows(/network/)).toBeDefined()
    // The used note's name is itself a link the app can open, with no "Open:" line under the list.
    if (surface === 'terminal') expect(await ui.find({ type: 'Link', href: 'file:///home/u/lab/myco-notes/network.md' } as never)).toBeDefined()
    // The desktop opens file: links only from Markdown: the name laid on the drawn card.
    else expect(await ui.find({ type: 'Markdown', text: /^\[network\]\(file:\/\/\/home\/u\/lab\/myco-notes\/network\.md\)$/ })).toBeDefined()
    expect(await ui.find({ type: 'Markdown', text: /^Open:/ }).catch(() => undefined)).toBeUndefined()
    // The terminal scrolls the list in its own Box.
    if (surface === 'terminal') expect(await ui.find({ type: 'Box', overflowY: 'scroll' } as never)).toBeDefined()
    await ui.press({ key: 'look' })
    expect(await shows(/due Dec 1/)).toBeDefined()
    await ui.press({ key: 'fix' })
    expect(filled.at(-1)).toContain('wait for my yes')
    await ui.press({ key: 'changes' })
    // Five clicks on the funguy under the tabs, and it scratches its brain under the cap.
    if (surface === 'desktop') {
      for (let k = 0; k < 5; k++) await ui.post('poke', { in: 'funguy' } as never)
      expect({ scratch: await drawn(ui, /keyTimes="0;\.08;\.78"/) }).toEqual({ scratch: true })
    }
    await ui.press({ key: 'links' })
    expect(await ui.find({ type: 'Link' })).toBeDefined()
    // Your Myco-Brawn's name, editable above the maintenance chores.
    await ui.press({ key: 'pal-edit' })
    expect(await ui.find({ type: 'Input', key: 'pal-name' } as never)).toBeDefined()
    await ui.press({ key: 'pal-she' })
    expect(await ui.find({ type: 'Button', key: 'pal-they', plain: true } as never)).toBeDefined()
    await ui.press({ key: 'pal-cancel' })
    expect(await ui.find({ type: 'Button', key: 'pal-edit' } as never)).toBeDefined()
    // A drawing surface shows each chore as a picture card: the funguy and the chore's name.
    if (surface === 'desktop') expect(await ui.find({ type: 'Text', text: /^Health check$/ })).toBeDefined()
    for (const key of ['update', 'review', 'audit', 'inbox', 'health', 'wrap']) {
      await ui.press({ key })
      expect(filled.at(-1)).toContain('/home/u/lab')
    }
    await ui.press({ key: 'map' })
    // The map's funguy takes the clicks too.
    if (surface === 'desktop') expect(await ui.find({ type: 'Client', key: 'funguy-map' } as never)).toBeDefined()
    if (surface === 'desktop') {
      // The right button: a click, a snack, eaten in bites. Three eaten close together and it is full: the fourth
      // comes up, is refused and withers.
      const snack = () => drawn(ui, /<mask id="bite/)
      const refused = () => drawn(ui, /#6e5a40/)
      expect(await ui.find({ type: 'Client', key: 'pocket-right' } as never)).toBeDefined()
      expect(await ui.find({ type: 'Client', key: 'pocket-left' } as never)).toBeDefined()
      expect(await snack()).toBe(false)
      for (let k = 0; k < 3; k++) {
        await ui.post('down', { in: 'pocket-right' } as never)
        await clock.advance(100)
        expect(await snack()).toBe(true)
        await ui.post('up', { in: 'pocket-right' } as never)
        await clock.advance(6500)
        expect(await snack()).toBe(false)
      }
      await ui.post('down', { in: 'pocket-right' } as never)
      await clock.advance(500)
      expect(await refused()).toBe(true)
      await ui.post('up', { in: 'pocket-right' } as never)
      await clock.advance(6500)
      expect(await refused()).toBe(false)
      // The second snack left crumbs. While Claude works a snack waits for rest, but the left button cleans them up.
      const cleans = () => drawn(ui, /dur="5s" fill="freeze"/)
      await $.turn.start({ turnId: 't1', text: 'check the network' })
      await ui.post('down', { in: 'pocket-right' } as never)
      await clock.advance(500)
      expect(await snack()).toBe(false)
      expect(await cleans()).toBe(false)
      await ui.post('down', { in: 'pocket-left' } as never)
      await clock.advance(500)
      expect(await cleans()).toBe(true)
      await clock.advance(5000)
      expect(await cleans()).toBe(false)
      // The left button with nothing to clean up changes nothing.
      await ui.post('down', { in: 'pocket-left' } as never)
      await clock.advance(500)
      expect(await cleans()).toBe(false)
      expect(await drawn(ui, /#cfcb92/)).toBe(false)
    }
    // The terminal's map lists the notes of the turn under it.
    if (surface === 'terminal') expect(await ui.find({ type: 'Text', text: /network/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the colony reads links and areas, and draws', { timeoutMs: 20_000 }, () => {
  const graph = buildGraph({
    'n/a.md': '---\narea: Net\n---\nsee `b.md` and [[c]]',
    'n/b.md': '---\narea: Net\n---\nback to a.md, missing z.md',
    'n/c.md': 'no header',
  })
  expect(graph.links.length).toBe(2)
  expect(areasOf(graph).map(area => `${area.name}:${area.count}`)).toEqual(['Net:2', 'other:1'])
  expect(pick(graph, ['n/c.md'], 2)).toEqual([2, 0])

  const scene = {
    used: [{ path: 'n/b.md', use: 'edited' as const, count: 1, at: 1000 }],
    trail: ['n/a.md', 'n/b.md'],
    isRunning: true,
    isStill: false,
    width: 480,
    height: 700,
    now: 2000,
    label: (path: string) => path.slice(2),
    title: 'lab',
    notes: 3,
    checkedAt: '10:00',
    toLookAt: 2,
    ask: 'check the network',
  }
  expect(draw(graph, scene)).toContain('>Editing · Net')
  expect(draw(graph, scene)).toContain('note 2 of this turn')
  expect(draw(graph, { ...scene, isRunning: false })).toContain('Last edited')
  // The tooltip layer keeps only text with a tooltip, invisible, and stays the same while the clock moves.
  const long = { ...scene, width: 300, ask: 'a request far too long to fit on one line of the card, so it is cut short' }
  // Before any note is used, it waits in the middle in its own colours; after, in its note's colors.
  const ownCap = `stroke="${startPalette().cap}"`
  expect(draw(graph, { ...scene, used: [] })).toContain(ownCap)
  expect(soaked([]).cap).toBe('#f070a8')
  // Each landing paints the next place, spread over the crab: one arm at a time, never all of them;
  // past the last place, the newest paints over the oldest.
  const some = soaked(['#111111', '#222222', '#333333', '#444444'])
  expect(some.legs).toEqual(['#111111', '#444444', startPalette().legs[2], startPalette().legs[3]])
  expect(some.speck).toBe('#222222')
  expect(some.spot).toBe(shade('#333333', 0.2))
  expect(some.body).toBe('#8f5fdc')
  expect(soaked([...Array.from({ length: PLACES }, () => '#111111'), '#999999']).legs[0]).toBe('#999999')
  // Landing on a note paints its first arm's tip in that note's color; the cap stays its own until later landings.
  const landed = draw(graph, { ...scene, steps: [{ to: 'n/b.md', at: -9000 }] })
  expect(landed).toContain(ownCap)
  expect(landed).toContain(`stroke="${areasOf(graph)[0]!.color}"`)
  // While Claude works the crab stays put and bobs; a walk planned for after the turn is one path,
  // with a crab in each note's colors taking over as it sets off.
  const busy = draw(graph, { ...scene, steps: [{ to: 'n/a.md', at: -5000 }] })
  expect(busy.includes('<animateMotion values=')).toBe(false)
  expect(busy).toContain('values="0 0;0 ')
  const walked = draw(graph, { ...scene, isRunning: false, steps: [{ to: 'n/a.md', at: 1000 }, { to: 'n/b.md', at: 3500 }] })
  expect(walked).toContain('<animateMotion values=')
  expect(walked).toContain('calcMode="discrete" values="1;0"')
  const layer = tipsOf(draw(graph, long))
  expect(layer).toContain('<title>“a request far too long')
  expect(layer).toContain('fill-opacity="0"')
  // Nothing moves in it but the crab at rest, which it holds whole while watching the pointer; a later drawing
  // differs only in when that starts, so the frame already shown is kept and its clock runs on.
  expect(tipsOf(draw(graph, { ...long, isStill: true })).includes('<animate')).toBe(false)
  expect(sameLayer(tipsOf(draw(graph, { ...long, now: 7000 })), layer)).toBe(true)
  const resting = tipsOf(draw(graph, { ...long, isRunning: false, isStill: false }))
  if (resting.includes('class="gz')) {
    expect(resting).toMatch(/class="gz g0" pointer-events="none"><g><animateTransform/)
    // The crab watching the pointer is in the frame alone, its body and eyes on one clock; the image has none of it.
    // (The big crab is the only group drawn in screen pixels, `<g transform="scale(`.)
    expect(mapOf(draw(graph, { ...long, isRunning: false, isStill: false }))).not.toContain('<g transform="scale(')
    expect(resting).toContain('<g transform="scale(')
    expect(draw(graph, { ...long, isStill: true })).toContain('<g transform="scale(')
  }
  // Done and the person not back yet: the crab waves with a bubble instead of watching; once back, it watches again.
  const waiting = draw(graph, { ...long, isRunning: false, isStill: false, isReady: true })
  if (resting.includes('class="gz')) {
    expect(tipsOf(waiting).includes('class="gz')).toBe(false)
    expect(waiting).not.toBe(draw(graph, { ...long, isRunning: false, isStill: false }))
  }
  // Whatever the pane's shape, the drawing is exactly that size and nothing is written below it.
  for (const [width, height] of [[860, 368], [860, 820], [432, 300], [300, 160]] as const) {
    const svg = draw(graph, { ...scene, width, height })
    const tall = Math.round(height / ZOOM)
    expect(svg).toContain(`viewBox="0 0 ${Math.round(width / ZOOM)} ${tall}"`)
    expect(svg).toMatch(/to look( at)?/)
    for (const [, y] of svg.matchAll(/<text x="[^"]+" y="([\d.]+)"/g)) expect(Number(y) <= tall).toBe(true)
  }
  expect(draw(graph, { ...scene, isStill: true }).includes('<animate')).toBe(false)

  // Four cells, whatever the pane's shape: the colony at the top left, the big crab at the bottom right, the notes
  // before the changes; inside the room, never overlapping; the colony about square, and each cell at least its least.
  for (const [width, height] of [[460, 770], [460, 370], [300, 900], [860, 368], [860, 820], [600, 600], [1200, 500], [1600, 900], [700, 1000], [432, 300]] as const) {
    const W = Math.round(width / ZOOM)
    const A = Math.round(height / ZOOM) - 24
    const { cells } = arrange(W, A)
    const { graph: g, notes, changes, crab } = cells
    expect(g && notes && changes && crab ? 'all four' : `missing at ${width}x${height}`).toBe('all four')
    const all = [g!, notes!, changes!, crab!]
    for (const box of all) expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= W && box.y + box.h <= A).toBe(true)
    all.forEach((a, i) => all.slice(i + 1).forEach(b => expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)))
    expect(all.every(box => g!.x <= box.x && g!.y <= box.y)).toBe(true)
    expect(all.every(box => crab!.x + crab!.w >= box.x + box.w && crab!.y + crab!.h >= box.y + box.h)).toBe(true)
    expect(notes!.y + notes!.h <= changes!.y || notes!.x + notes!.w <= changes!.x).toBe(true)
    expect(Math.max(g!.w, g!.h) / Math.min(g!.w, g!.h) <= 1.25).toBe(true)
    expect(notes!.w >= 230 && changes!.w >= 200 && changes!.h >= 50).toBe(true)
  }
  // A small pane keeps the colony and the counts when the other cells do not fit.
  const tiny = arrange(Math.round(300 / ZOOM), Math.round(160 / ZOOM) - 24)
  expect(Boolean(tiny.cells.graph && tiny.cells.notes)).toBe(true)
  // A pane narrower than the notes' least still drops one cell at a time: the crab first, then the changes.
  const thin = (height: number) => Object.keys(arrange(Math.round(230 / ZOOM), Math.round(height / ZOOM) - 24).cells).sort().join()
  expect(thin(900)).toBe('changes,crab,graph,notes')
  expect(thin(400)).toBe('changes,graph,notes')

  // Using a note never moves a hub.
  const before = layoutDots(graph, [])
  const after = layoutDots(graph, ['n/c.md'])
  for (const [i, dot] of before) expect(after.get(i)).toEqual(dot)

  // Every note sits on a strand, and a later one moves no earlier one.
  const strands = strandsOf(graph)
  const onStrand = (dot: { x: number; y: number }) =>
    strands.some(({ from, via, to }) =>
      [0.25, 0.5, 0.75, 1].some(u => {
        const x = (1 - u) ** 2 * from.x + 2 * (1 - u) * u * via.x + u * u * to.x
        const y = (1 - u) ** 2 * from.y + 2 * (1 - u) * u * via.y + u * u * to.y
        return Math.hypot(x - dot.x, y - dot.y) < 1e-9
      }),
    )
  const seated = seat(graph, after)
  for (const dot of seated.values()) expect(onStrand(dot)).toBe(true)
  for (const [i, dot] of seat(graph, before)) expect(seated.get(i)).toEqual(dot)
})

test('rot lies still in the pocket until it is cleaned up, swept off in clumps', () => {
  const graph = buildGraph({ 'a.md': '---\nsummary: a\n---\n' })
  const base = { steps: [], used: [], trail: [], isStill: false, now: 1e9, label: (q: string) => q, title: '', notes: undefined, checkedAt: '', toLookAt: undefined, ask: '', isRunning: false, width: 300, height: 290 }
  const rot = drawPocket(graph, { ...base, mess: { seed: 7 } }).source
  expect(rot).toContain('#cfcb92')
  // Still: the rot itself has no animation of its own.
  expect(drawPocket(graph, base).source).not.toContain('#cfcb92')
  const cleaning = drawPocket(graph, { ...base, mess: { seed: 7, cleaning: 1 } }).source
  expect(cleaning).toContain('begin="-1s" dur="5s" fill="freeze"')
  // Once it is over, a mess still there (not yet cleared) shows still again.
  expect(drawPocket(graph, { ...base, mess: { seed: 7, cleaning: 6 } }).source).not.toContain('dur="5s" fill="freeze"')
  // Sent to clean while Claude works, it puts its work down, cleans just as at rest, and then is back at work.
  const work = { ...base, isRunning: true, activity: 'gear' as const, toolOut: 3 }
  expect(drawPocket(graph, { ...work, mess: { seed: 7, cleaning: 1 } }).source).toBe(cleaning)
  expect(drawPocket(graph, { ...work, mess: { seed: 7, cleaning: 6 } }).source).toBe(drawPocket(graph, { ...work, mess: { seed: 7 } }).source)
  expect(drawPocket(graph, work).source).not.toBe(drawPocket(graph, base).source)
})

test('each mess draws still, and is cleaned up its own way', () => {
  const graph = buildGraph({ 'a.md': '---\nsummary: a\n---\n' })
  const base = { steps: [], used: [], trail: [], isStill: false, now: 1e9, label: (q: string) => q, title: '', notes: undefined, checkedAt: '', toLookAt: undefined, ask: '', isRunning: false, width: 300, height: 290 }
  const marks = { bug: '#b6ec8a', crumbs: '#e0b877', cobweb: '#d9dde6', knot: '#bfb193', puddle: '#4f8fcb' } as const
  const plain = drawPocket(graph, base).source
  for (const [kind, mark] of Object.entries(marks)) {
    const still = drawPocket(graph, { ...base, mess: { kind: kind as never, seed: 7 } }).source
    expect(plain).not.toContain(mark)
    expect(still).toContain(mark)
    expect(drawPocket(graph, { ...base, mess: { kind: kind as never, seed: 7, cleaning: 1 } }).source).toContain('dur="5s" fill="freeze"')
  }
})

test('warnings are one short row per note', () => {
  const said = (line: number, date: string) => ({
    group: 'followups' as const,
    text: `plans/a.md:${line} follow-up date ${date} has passed (about); re-check or mark DONE`,
  })
  expect(rows([said(1, '2026-12-01'), said(2, '2026-12-01')])).toEqual([
    { kind: 'head', group: 'followups', name: 'Follow-ups passed', detail: '2' },
    { kind: 'item', group: 'followups', name: 'plans/a', detail: 'due Dec 1 ×2' },
  ])
})

test('a use keeps why it happened', () => {
  expect(askOf('<system-reminder>x\n</system-reminder>\n\n  how are   backups done?\nmore')).toBe('how are backups done?')
  expect(askOf('<pasted_content id="2ce4">\nThis is a read-only test.\nmore\n</pasted_content id="2ce4">')).toBe('This is a read-only test.')
  expect(askOf('<note id="1">hidden</note id="1">\nwhat runs on ct104?')).toBe('what runs on ct104?')
  let list = addUse([], 'a.md', 'shell', 1, { ask: 'one', doing: 'List backups' })
  list = addUse(list, 'a.md', 'read', 2, { ask: 'one' })
  expect(list[0]?.why).toEqual({ ask: 'one', doing: 'List backups' })
  list = addUse(list, 'a.md', 'read', 3, { ask: 'two' })
  expect(list[0]?.why).toEqual({ ask: 'two' })
})

test('tables page by height and name a split group again', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ group: 'followups' as const, text: `n${i}.md:1 follow-up date 2026-12-01 has passed` }))
  const pages = lookPages(rows(items), 200)
  expect(pages.length > 1).toBe(true)
  expect(pages[1]?.[0]?.kind).toBe('head')
  expect(pages.flat().filter(row => row.kind === 'item').length).toBe(12)
  for (const page of pages) expect(drawLook(page, 400).height <= 202).toBe(true)

  const entry = { name: 'plans/<a>', color: '#fff', pill: 'read', isEdited: false, ask: 'why & when', why: '' }
  expect(usedPages([entry, entry, entry], 191).length).toBe(2)
  expect(drawUsed([entry, entry], 400).source.split('YOU ASKED').length).toBe(2)
  expect(brief('→ tools/a.py, → modes/b.md')).toBe('→ a.py +1')
  expect(drawUsed([entry], 400).source).toContain('why &amp; when')
  expect(drawUsed([entry], 400).source).toContain('&lt;a&gt;')
})

test('freshness, searches and the fix request', () => {
  const commits = commitsOf('100\x1fadd a note\n\nbad line\n')
  expect(commits).toEqual([{ at: 100_000, subject: 'add a note' }])
  expect(ago(30_000)).toBe('now')
  expect(ago(3 * 3_600_000)).toBe('3h')
  expect(freshness([], commits, 100_000 + 12 * 60_000)).toEqual({ text: 'committed 12m ago', isStale: false })
  const open = [
    { group: 'sync' as const, text: 'x' },
    { group: 'uncommitted' as const, text: 'a.md' },
  ]
  expect(freshness(open, commits, 0)).toEqual({ text: '1 not committed · no sync line', isStale: true })

  const out = '# search: x (2 note(s))\n\n- `n/a.md` [9.0]: about\n    3: text\n- `n/b.md` [2.0]: more\n'
  expect(searchHits('tools/search --limit 5 "backup copy" | head', out)).toEqual({ query: 'backup copy', paths: ['n/a.md', 'n/b.md'] })
  expect(searchHits('cat n/a.md', out)).toBe(undefined)
  expect(searchHits('ssh box tools/search x', out)).toBe(undefined)
  expect(fixRequest(open, '/r')).toContain('sync log 1, not committed 1')

  const graph = buildGraph({ 'n/a.md': 'x' })
  const scene = { used: [], trail: [], isRunning: false, isStill: true, width: 432, height: 800, now: 0, label: (p: string) => p, title: 'lab', notes: 1, checkedAt: '10:00', toLookAt: 0, ask: '', fresh: { text: 'committed 3h ago', isStale: false }, changes: [{ subject: 'add <a> note', age: '3h' }] }
  expect(draw(graph, scene)).toContain('committed 3h ago')
  expect(draw(graph, scene)).toContain('add &lt;a&gt; note')
  // The changes have a cell of their own, so a short pane shows them too.
  expect(draw(graph, { ...scene, height: 350 })).toContain('add &lt;a&gt; note')
  expect(draw(graph, { ...scene, height: 350 })).toContain('committed 3h ago')
})

test('commits wrap to two lines and page by height', () => {
  expect(wrap('short', 20)).toEqual(['short'])
  expect(wrap('alpha beta gamma delta', 12)).toEqual(['alpha beta', 'gamma delta'])
  const list = Array.from({ length: 20 }, () => ({ subject: 'a <b> change '.repeat(12), age: '3h' }))
  const pages = changePages(list, 376, 300)
  expect(pages.flat().length).toBe(20)
  for (const page of pages) expect(drawChanges(page, 376).height <= 300).toBe(true)
  expect(drawChanges(pages[0]!, 376).source).toContain('&lt;b&gt;')
})

test('first run asks for the folder, then the map, and remembers both', async ($, on) => {
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  const kept: Record<string, unknown> = {}
  const opened: string[] = []
  on('command.register', () => ({ value: { command: 'myco-panel' } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/tmp' }))
  on('store.get', (_, e) => ({ value: kept[e.key] as never }))
  on('store.set', (_, e) => {
    kept[e.key] = e.value
    return { value: undefined as never }
  })
  on('fs.exists', (_, e) => ({ value: e.path === '/home/u/lab/.myco-notes.conf' }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.list', () => ({ value: [] }))

  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  expect(opened.length).toBe(1)
  const ui = await $.ui.mount({
    plugin: 'myco-panel',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'myco-panel',
    props: { title: 'MyCo-Panel', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect(await ui.find({ type: 'Text', text: /not installed/ })).toBeDefined()
  await ui.input({ key: 'folder', text: '/nowhere' })
  expect(await ui.find({ type: 'Text', text: /No \.myco-notes\.conf/ })).toBeDefined()
  await ui.input({ key: 'folder', text: '~/lab' })
  expect(kept.root).toBe('/home/u/lab')
  await ui.input({ key: 'map', text: 'not an address' })
  expect(await ui.find({ type: 'Text', text: /web address/ })).toBeDefined()
  expect('map:/home/u/lab' in kept).toBe(false)
  await ui.press({ key: 'skip' })
  expect(kept['map:/home/u/lab']).toBe('')
  await ui.press({ key: 'links' })
  await ui.press({ key: 'change' })
  await ui.input({ key: 'map', text: 'https://x.lan/map/index.html' })
  expect(kept['map:/home/u/lab']).toBe('https://x.lan/map/index.html')
  expect(await ui.find({ type: 'Link' })).toBeDefined()
  await ui.unmount()
})

test('the sponge fits the size cap, rests when still and draws back after a turn', { timeoutMs: 20_000 }, () => {
  const texts: Record<string, string> = {}
  for (let i = 0; i < 200; i++) texts[`n/${i}.md`] = `---\narea: A${i % 8}\n---\nsee ${(i * 7) % 200}.md and ${(i + 1) % 200}.md`
  const graph = buildGraph(texts)
  const scene = { used: [{ path: 'n/1.md', use: 'read' as const, count: 1, at: 0 }], trail: ['n/1.md'], isRunning: true, isStill: false, width: 480, height: 700, now: 10_000, label: (p: string) => p, title: 'lab', notes: 200, checkedAt: '', toLookAt: 0, ask: '' }
  for (const [width, height] of [[480, 700], [900, 1600], [1400, 2400]] as const) {
    expect(draw(graph, { ...scene, width, height }).length <= LIMIT).toBe(true)
  }
  expect(draw(graph, { ...scene, isStill: true }).includes('<animate')).toBe(false)
  const rest = { ...scene, isRunning: false }
  expect(draw(graph, { ...rest, endedAt: 9_500 })).toContain('fill="freeze"')
  expect(draw(graph, { ...rest, endedAt: 1_000 }).includes('fill="freeze"')).toBe(false)
  const entry = { name: 'a', color: '#ffffff', pill: 'read', isEdited: false, ask: 'q', why: '' }
  expect(drawUsed([entry], 400, true).source.includes('<animate')).toBe(false)
  expect(drawUsed([entry], 400).source).toContain('<animate')
  expect(drawStrip(400).source.length <= LIMIT).toBe(true)
})

test('the crab walks to each note in turn, queued when reads come fast, and never jumps', () => {
  const spots: Record<string, { x: number; y: number }> = { a: { x: 0, y: 0 }, b: { x: 140, y: 0 }, c: { x: 140, y: 70 } }
  const steps = [
    { to: 'a', at: 5_000 },
    { to: 'b', at: 10_000 },
    { to: 'c', at: 10_200 },
  ]
  const legs = legsOf(steps, path => spots[path])
  // a to b takes 1.6s (the most a step takes); b to c waits for it, then takes 1s.
  expect(legs.map(leg => [leg.start, leg.end])).toEqual([[10_000, 11_600], [11_600, 12_600]])
  // Halfway to b, then the two corners still to come.
  expect(route(legs, 11_000)).toEqual([
    { t: 0, p: { x: 87.5, y: 0 } },
    { t: 600, p: { x: 140, y: 0 } },
    { t: 1_600, p: { x: 140, y: 70 } },
  ])
  // Long after, it stands on the last note: nothing left to move.
  expect(route(legs, 60_000)).toEqual([{ t: 0, p: { x: 140, y: 70 } }])
  // Before its first walk, it waits where that walk starts.
  expect(route(legs, 9_000)[0]!.p).toEqual({ x: 0, y: 0 })
  // A later step does not change the walks planned before it.
  const more = legsOf([...steps, { to: 'a', at: 12_500 }], path => spots[path])
  expect(more.slice(0, 2)).toEqual(legs)
  expect(more[2]!.start).toBe(12_600)
  // A redraw after this time finds every walk over, however far apart the notes are.
  expect(settleAt(steps)).toBeGreaterThanOrEqual(legs[legs.length - 1]!.end)
  expect(settleAt([])).toBe(-Infinity)
  // Notes not on the map are skipped.
  expect(legsOf([{ to: 'a', at: 1 }, { to: 'x', at: 2 }], path => spots[path])).toEqual([])
})

test('the terminal map is half-block cells with the sponge, the notes and the mini crab', () => {
  const graph = buildGraph({
    'n/a.md': '---\narea: Net\n---\nsee [[b]] and [[c]]',
    'n/b.md': '---\narea: Net\n---\nback to [[a]]',
    'n/c.md': '---\narea: Home\n---\nno links',
  })
  const scene = { used: [{ path: 'n/b.md', use: 'read' as const, count: 1, at: 1000 }], steps: [], now: 2000, isStill: false, cols: 40, rows: 12 }
  const rows = cells(graph, scene)
  expect(rows.length).toBe(12)
  // Every row is exactly as wide as asked.
  for (const row of rows) expect(row.map(run => [...run.text].length).reduce((a, b) => a + b, 0)).toBe(40)
  const all = rows.flat()
  // The sponge's coral, and your Myco-Brawn waiting in the middle in its own purple.
  expect(all.some(run => run.color === '#8f5fdc' || run.backgroundColor === '#8f5fdc')).toBe(true)
  expect(all.some(run => run.color === '#d97757' || run.backgroundColor === '#d97757')).toBe(true)
  // Once it has walked to b, its first leg takes b's area color.
  const walked = cells(graph, { ...scene, steps: [{ to: 'n/b.md', at: -9000 }] }).flat()
  const spot = areasOf(graph).find(area => area.name === 'Net')!.color
  expect(walked.some(run => run.color === spot || run.backgroundColor === spot)).toBe(true)
})

test('the big crab fills spare room in a pose of each tab, painted by the notes it landed on', () => {
  for (const pose of Object.keys(POSES) as (keyof typeof POSES)[]) {
    const art = poseArt(pose)
    expect(art.solid.every(row => row.length === art.solid[0]!.length)).toBe(true)
    const sheet = drawBuddy(pose, [{ t: 0, landed: ['#3fd6b8'] }], 400, 260)!
    expect(sheet.height <= 260).toBe(true)
    expect(sheet.source.length < LIMIT).toBe(true)
  }
  expect(drawBuddy('used', [{ t: 0, landed: [] }], 400, 60)).toBe(undefined)
  expect(drawBuddy('used', [{ t: 0, landed: [] }], 400, 260, true)!.source.includes('<animate')).toBe(false)
  // The first note splotches a leg; the newest paint over the oldest once every place is taken.
  expect(bigCrab(0, 0, 4, 'look', ['#123456']).includes('#123456')).toBe(true)
  const many = Array.from({ length: PLACES }, (_, k) => `#0000${k.toString(16).padStart(2, "0")}`)
  expect(bigCrab(0, 0, 4, 'look', [...many, '#abcdef']).includes('#000000')).toBe(false)
  expect(bigCrab(0, 0, 4, 'look', [...many, '#abcdef']).includes('#abcdef')).toBe(true)
  const graph = buildGraph({ 'a.md': '---\narea: one\n---\n', 'b.md': '---\narea: two\n---\n' })
  const color = areasOf(graph).find(area => area.name === 'two')!.color
  // Landed on b long ago; a note used just now is not yet reached.
  expect(crabColors(graph, [{ to: 'b.md', at: 0 }, { to: 'a.md', at: 9_999 }], 10_000)).toEqual([color])
  expect(crabLook(graph, [], 0)).toEqual(startPalette())
  // On another tab the drawing carries the walk: each landing still to come, in turn, then nothing more.
  const walk = [{ to: 'b.md', at: 10_000 }, { to: 'a.md', at: 10_000 }]
  const timeline = crabTimeline(graph, walk, 10_000)
  expect(timeline.map(one => one.landed.length)).toEqual([0, 1, 2])
  expect(timeline[1]!.t > 0 && timeline[2]!.t > timeline[1]!.t).toBe(true)
  const walking = drawBuddy('used', timeline, 400, 260)!.source
  expect(walking.match(/attributeName="opacity" calcMode="discrete"/g)!.length >= 3).toBe(true)
  expect(walking.length < LIMIT).toBe(true)
  expect(crabTimeline(graph, walk, 99_000)).toEqual([{ t: 0, landed: [color, areasOf(graph).find(area => area.name === 'one')!.color] }])
  // While Claude works the crab bobs faster.
  // Thinking has a pose of its own, with thought bubbles; reading runs the eyes along a line, face by face.
  expect(drawBuddy('think', timeline.slice(0, 1), 400, 260, false, 'thinking')!.source).toContain('<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0"')
  expect(drawBuddy('used', timeline.slice(0, 1), 400, 260, false, 'reading')!.source.match(/attributeName="opacity" calcMode="discrete"/g)!.length >= 3).toBe(true)
  // Writing appears on the scroll as it is written.
  expect(drawBuddy('changes', timeline.slice(0, 1), 400, 260, false, 'editing')!.source).toContain('clip-path="url(#paper')
  // Claude's own parts step in whole pixels; still, nothing moves.
  expect(drawBuddy('look', timeline.slice(0, 1), 400, 260, false, 'searching')!.source).toContain('calcMode="discrete" values="-10 0;0 0')
  expect(drawBuddy('look', timeline.slice(0, 1), 400, 260, true, 'searching')!.source).not.toContain('<animate')
  // Each kind of work moves what it holds in its own way; at rest nothing turns. The wrench turns a bolt: the handle
  // ratchets a pixel with each push while the jaw holds on, and nothing waves about.
  const fixing = drawBuddy('links', timeline.slice(0, 1), 400, 260, false, 'shell')!.source
  expect(fixing).toContain('calcMode="discrete" values="0 0;10 -10" keyTimes="0.0000;0.5000"')
  expect(fixing).not.toContain('type="rotate"')
  expect(drawBuddy('links', timeline.slice(0, 1), 400, 260, false, 'calm')!.source).not.toContain('type="rotate"')
})

test('picture buttons and scrolling lists need Claude Code 2.1.337 or later', () => {
  expect(isAtLeast('2.1.331', '2.1.337')).toBe(false)
  expect(isAtLeast('2.1.337', '2.1.337')).toBe(true)
  expect(isAtLeast('2.1.340-dev.20261209.t101500.sha1a2b3c4', '2.1.337')).toBe(true)
  expect(isAtLeast('2.2.0', '2.1.337')).toBe(true)
  expect(isAtLeast('2.0.999', '2.1.337')).toBe(false)
})

// Reads the panel's activity from beside it, as a tool the test calls.
const peek = {
  name: 'peek',
  register: (on: any) => {
    on('command.run', { command: 'peek' }, async ($: any) => ({ text: ((await $.state.get({ plugin: 'myco-panel', key: 'activity' })).value as { value: string }).value }))
  },
}
test('a long shell command moves on to another job every 10 s, and stops when it ends', { plugins: [peek] }, async ($, on) => {
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  on('command.register', () => ({ value: { command: 'myco-panel' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/home/u' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => { throw new Error('ENOENT') })
  on('fs.list', () => ({ value: [] }))
  on('store.get', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.version', () => ({ value: { version: '2.1.337', base: '2.1.337', builtAt: '' } }))
  on('turn.start', (_, e) => e)
  let finish = () => {}
  on('tool.call', { tool: 'Bash' }, () => new Promise(done => { finish = () => done({ result: {} }) }))
  await $.session.start({ cwd: '/home/u', surface: 'desktop', isInteractive: true })
  const activity = async () => (await $.command.run({ command: 'peek', args: '' } as never) as { text: string }).text
  await $.turn.start({ turnId: 't1', text: 'check the backups' })
  const ran = $.tool.call({ tool: 'Bash', command: 'sleep 60' })
  await clock.advance(10)
  const seen = [await activity()]
  for (let i = 0; i < 3; i++) {
    await clock.advance(10_100)
    seen.push(await activity())
  }
  for (let i = 1; i < seen.length; i++) expect(seen[i] === seen[i - 1]).toBe(false)
  for (const one of seen) expect(['shell', 'water', 'typing', 'gear']).toContain(one)
  finish()
  await ran
  const last = await activity()
  await clock.advance(30_000)
  expect(await activity()).toBe(last)
})
