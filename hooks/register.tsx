import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Graph, Item, Status, Use, Used } from '../types'
import {
  CHORES,
  COLORS,
  absolute,
  addUse,
  ago,
  askOf,
  commitsOf,
  fixRequest,
  freshness,
  searchHits,
  changedPaths,
  gitItems,
  layout,
  noteOf,
  notesInCommand,
  parseLint,
  rows as warningRows,
  shortName,
  unsorted,
  type Layout,
  isAtLeast,
} from './notes'
import { cells } from './cells'
import { type MessKind, drawPocket, mapButton, mapCrab, mapLeft, mapRight, SOFT, type UsagePart, areasOf, cut, buildGraph, crabTimeline, draw, mapOf, PALETTE, sameLayer, settleAt, tipsOf, WORKING, type Step } from './graph'
import { CLEAN_S, HARVEST, SCRATCH_S, canSpell, type Clock, type Mood, type Pose } from './pixel'
import { changePages, drawBuddy, drawPalName, drawIcon, drawChanges, drawHeading, drawLook, drawStrip, drawUsed, lookPages, usedPages, type Entry } from './tables'

const PANE = 'myco-panel'
const CONF = '.myco-notes.conf'

const rootAtom = atom({ plugin: 'myco-panel', key: 'root' } as const, '', { shape: 'root-1' })
const usedAtom = atom({ plugin: 'myco-panel', key: 'used' } as const, [] as Used[], { shape: 'used-4' })
const statusAtom = atom({ plugin: 'myco-panel', key: 'status' } as const, null as Status | null, {
  shape: 'status-2',
})
const graphAtom = atom({ plugin: 'myco-panel', key: 'graph' } as const, null as Graph | null, {
  shape: 'graph-2',
})

const trailAtom = atom({ plugin: 'myco-panel', key: 'trail' } as const, [] as string[], { shape: 'trail-1' })
const askAtom = atom({ plugin: 'myco-panel', key: 'ask' } as const, '', { shape: 'ask-1' })
const mapAtom = atom({ plugin: 'myco-panel', key: 'mapUrl' } as const, '', { shape: 'map-1' })
const askedAtom = atom({ plugin: 'myco-panel', key: 'mapAsked' } as const, false, { shape: 'asked-1' })
// While your Myco-Brawn's name is being typed on the Tools tab, and the name itself (so the panel redraws with it).
const namingAtom = atom({ plugin: 'myco-panel', key: 'isNamingPal' } as const, false, { shape: 'naming-1' })
const palAtom = atom({ plugin: 'myco-panel', key: 'palName' } as const, '', { shape: 'pal-1' })
const pronounAtom = atom({ plugin: 'myco-panel', key: 'palPronoun' } as const, '', { shape: 'pronoun-1' })
// Bumped when Claude Code reports new usage figures, and each minute while the prompt cache cools, to redraw the line.
/** When the session started, for the time together under the pocket. */
let startedAt = 0
/** When the pocket's big button was last pressed: your Myco-Brawn waves for a few seconds. */
let wavedAt = 0
const WAVE_MS = 3500
const waveAtom = atom({ plugin: 'myco-panel', key: 'wave' } as const, 0, { shape: 'wave-1' })
/** A click on the pocket's right button gives your Myco-Brawn a snack: the harvest, at rest, once. More than
 * `FULL_AFTER` within `FULL_MS` and it is full: it refuses the next until one of those is old enough. */
const SNACK_MS = HARVEST.loop * 1000
const FULL_AFTER = 3
const FULL_MS = 120_000
let eaten: number[] = []
const snackAtom = atom({ plugin: 'myco-panel', key: 'snack' } as const, { at: 0, isRefused: false }, { shape: 'snack-1' })
/** Rot left in the pocket after work (`seed` 0: none), and when the left button sent your Myco-Brawn to clean it up.
 * It stays, still, until then. */
const ROT_CHANCE = 0.25
let toolsThisTurn = 0
let failsThisTurn = 0
let wateredThisTurn = false
let eatenSinceCrumbs = 0
/** Left after a turn: a bug when tools failed, a knot after a turn of many notes, a puddle after watering, rot after
 * other work; crumbs after two snacks; a cobweb after half an hour with no turn. One mess at a time. */
const IDLE_WEB_MS = 30 * 60_000
type Mess = { kind: MessKind; seed: number; cleanAt: number }
const messAtom = atom({ plugin: 'myco-panel', key: 'mess' } as const, { kind: 'rot', seed: 0, cleanAt: 0 } as Mess, { shape: 'mess-2' })
async function leave($: EngineInterface, kind: MessKind) {
  if ((await read($, messAtom)).seed) return
  await update($, messAtom, () => ({ kind, seed: 1 + Math.floor(Math.random() * 997), cleanAt: 0 }))
}
/** The snack and the mess as a drawing takes them. */
const snackOf = (one: { at: number; isRefused: boolean }, now: number, isRunning: boolean) =>
  !isRunning && one.at > 0 && now - one.at < SNACK_MS ? { since: (now - one.at) / 1000, isRefused: one.isRefused } : undefined
const messOf = (one: Mess, now: number) =>
  one.seed ? { kind: one.kind, seed: one.seed, cleaning: one.cleanAt ? (now - one.cleanAt) / 1000 : undefined } : undefined
async function snackNow($: EngineInterface) {
  const now = await $.clock.now()
  if (await read($, runningAtom)) return
  const last = (await read($, snackAtom)).at
  if (last > 0 && now - last < SNACK_MS) return
  eaten = eaten.filter(t => now - t < FULL_MS)
  const isRefused = eaten.length >= FULL_AFTER
  if (!isRefused) eaten.push(now)
  // Every second snack eaten leaves crumbs, once it is over.
  if (!isRefused && ++eatenSinceCrumbs >= 2) {
    eatenSinceCrumbs = 0
    $.clock.after(SNACK_MS + 200, () => void leave($, 'crumbs'))
  }
  await update($, snackAtom, () => ({ at: now, isRefused }))
  // One more drawing once it is over, so the button is back at rest.
  $.clock.after(SNACK_MS + 150, () => void update($, settledAtom, k => k + 1))
}
/** Works while Claude does too: the drawing shows the cleaning in place of the work for its few seconds. */
async function cleanNow($: EngineInterface) {
  const mess = await read($, messAtom)
  if (!mess.seed || mess.cleanAt) return
  const now = await $.clock.now()
  await update($, messAtom, () => ({ ...mess, cleanAt: now }))
  $.clock.after(CLEAN_S * 1000 + 150, () => void update($, messAtom, () => ({ kind: 'rot', seed: 0, cleanAt: 0 })))
}
/** "2h 14m", "14m", or "just now". */
const togetherText = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
const usageTickAtom = atom({ plugin: 'myco-panel', key: 'usageTick' } as const, 0, { shape: 'usage-tick-1' })
const editingAtom = atom({ plugin: 'myco-panel', key: 'isEditingMap' } as const, false, { shape: 'editing-1' })
const errorAtom = atom({ plugin: 'myco-panel', key: 'setupError' } as const, '', { shape: 'error-1' })
const runningAtom = atom({ plugin: 'myco-panel', key: 'isRunning' } as const, false, { shape: 'running-1' })
const choreAtom = atom({ plugin: 'myco-panel', key: 'chore' } as const, { offered: '', text: '', running: '' }, { shape: 'chore-1' })
const endedAtom = atom({ plugin: 'myco-panel', key: 'endedAt' } as const, 0, { shape: 'ended-1' })
const viewAtom = atom({ plugin: 'myco-panel', key: 'view' } as const, 'map' as 'map' | 'used' | 'look' | 'changes' | 'links', {
  shape: 'view-3',
})
// Where the crab has been sent, oldest first; it walks them in turn. Only ever added to.
const crabAtom = atom({ plugin: 'myco-panel', key: 'crab' } as const, [] as Step[], { shape: 'crab-1' })
const tickAtom = atom({ plugin: 'myco-panel', key: 'crabTick' } as const, 0, { shape: 'tick-1' })
// When the funguy last scratched under its cap (at random while at rest, or after five quick clicks on it).
/** What the person calls their Myco-Brawn (the crab in the panel); set with /myco-panel name, kept across sessions. */
const PAL = 'Myco-Brawn'
let palName = PAL
// What is typed in the name field so far, for its Save button.
let palDraft = ''
const scratchAtom = atom({ plugin: 'myco-panel', key: 'scratch' } as const, 0, { shape: 'scratch-1' })
const settledAtom = atom({ plugin: 'myco-panel', key: 'crabSettled' } as const, 0, { shape: 'settled-1' })
type Activity = 'thinking' | 'reading' | 'searching' | 'editing' | 'shell' | 'water' | 'typing' | 'gear'
// Running commands is most of the work, so the funguy has several ways to be at it: a wrench, a watering can, a laptop, a gear.
// One is picked at random when commands start, never the last one again, and another after a while of steady work.
const AT_WORK: Activity[] = ['shell', 'water', 'typing', 'gear']
const AT_WORK_MS = 10_000
let atWork = { tool: 'shell' as Activity, since: 0 }
const toolFor = (current: Activity, now: number): Activity => {
  if (AT_WORK.includes(current) && now - atWork.since < AT_WORK_MS) return current
  const others = AT_WORK.filter(one => one !== atWork.tool)
  atWork = { tool: others[Math.floor(Math.random() * others.length)]!, since: now }
  return atWork.tool
}
// During one long shell command the funguy moves on to another of its jobs every AT_WORK_MS (it used to keep one
// until the next tool, minutes in a wait loop). Only the latest call, still running, in a running turn, outside the demo.
let latestCall = 0
const callsRunning = new Set<number>()
function keepAtWork($: EngineInterface, call: number) {
  $.clock.after(AT_WORK_MS + 50, async () => {
    if (call !== latestCall || !callsRunning.has(call) || isDemo || !(await read($, runningAtom))) return
    const current = await read($, activityAtom)
    if (!AT_WORK.includes(current)) return
    const at = await $.clock.now()
    const doing = toolFor(current, at)
    if (doing === 'water') wateredThisTurn = true
    if (doing !== current) {
      takenOutAt = at
      await update($, activityAtom, () => doing)
    }
    keepAtWork($, call)
  })
}
// At rest, now and then (one to five minutes apart, at random) the funguy scratches its brain under the cap.
const SCRATCH_GAP_MS = [60_000, 300_000] as const
let isScratchPlanned = false
let clicks: number[] = []
async function scratchNow($: EngineInterface) {
  const at = await $.clock.now()
  await update($, scratchAtom, () => at)
  // One more drawing once it is over, so the cap is back at rest.
  $.clock.after(SCRATCH_S * 1000 + 150, () => void update($, settledAtom, k => k + 1))
}
function planScratch($: EngineInterface) {
  const [least, most] = SCRATCH_GAP_MS
  $.clock.after(least + Math.random() * (most - least), async () => {
    if (!(await read($, runningAtom)) && !isDemo) await scratchNow($)
    planScratch($)
  })
}
/** How long the prompt cache stays warm after Claude's last reply (a subscription's one hour). */
const CACHE_WARM_MS = 60 * 60_000
const LIMIT_NAMES: Record<string, string> = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }

/** "2h 10m", "3d 4h", "12m": time until a moment, short. */
function until(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${minutes % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/** The plan's limits and the prompt cache, as short parts of one line: the metric's name, its reading, a detail
 * (time left), and whether it is close to full. */
function usageParts(limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[], now: number, endedAt: number, isRunning: boolean): UsagePart[] {
  const parts: UsagePart[] = limits.map(limit => {
    const resets = limit.resetsAt ? Date.parse(limit.resetsAt) : NaN
    return {
      label: LIMIT_NAMES[limit.kind] ?? limit.kind,
      value: `${Math.round(limit.percentUsed)}%`,
      detail: Number.isFinite(resets) && resets > now ? until(resets - now) : '',
      isHigh: limit.percentUsed >= 80,
    }
  })
  if (isRunning) parts.push({ label: 'cache', value: 'hot', detail: '', isHigh: false })
  else if (endedAt > 0) {
    const left = endedAt + CACHE_WARM_MS - now
    parts.push(left > 0 ? { label: 'cache', value: 'warm', detail: until(left), isHigh: false } : { label: 'cache', value: 'cold', detail: '', isHigh: true })
  }
  return parts
}

/**
 * How your Myco-Brawn feels: tired when the 5-hour limit is past 75% and nearly spent, wilting when the 7-day one is
 * past 80% and nearly spent (`strained`), in falling snow the last 15 minutes before the cache goes cold (piling on the
 * floor as it nears), frosted and still in a full drift once cold.
 * The demo shows its own.
 */
async function moodNow($: EngineInterface, now: number, isRunning: boolean): Promise<Mood | undefined> {
  if (isDemo) return demoMood
  const limits = (await $.session.usage().catch(() => undefined))?.rateLimits ?? []
  const of = (kind: string) => limits.find(one => one.kind === kind)
  const tired = strained(of('five_hour'), 5 * 60 * 60_000, 75, now)
  const wilting = strained(of('seven_day'), 7 * 24 * 60 * 60_000, 80, now)
  const endedAt = await read($, endedAtom)
  // While Claude works the cache is hot.
  const left = isRunning ? Infinity : endedAt > 0 ? endedAt + CACHE_WARM_MS - now : Infinity
  const chill = left <= 0 ? 'cold' : left <= 15 * 60_000 ? 'cooling' : undefined
  return tired || wilting || chill ? { tired, wilting, chill, chillLeft: chill === 'cooling' ? left : undefined } : undefined
}

/**
 * Whether a limit is nearly spent: past `floor`%, and either 95% used or on pace (its use so far in this window, kept
 * up till it resets) to reach 95% before it resets. So 99% with 27 minutes left is tired, 80% with 20 minutes left is not.
 */
function strained(limit: { percentUsed: number; resetsAt?: string } | undefined, window: number, floor: number, now: number): boolean {
  if (!limit || limit.percentUsed <= floor) return false
  if (limit.percentUsed >= 95) return true
  const left = limit.resetsAt ? Date.parse(limit.resetsAt) - now : NaN
  if (!Number.isFinite(left)) return true
  if (left <= 0) return false
  const gone = 1 - Math.min(1, left / window)
  return gone <= 0 || limit.percentUsed / gone >= 95
}

/** Your Myco-Brawn's first name, for Claude's own lines; none while it is plain Myco-Brawn. */
const palFirst = (): string | undefined => (palName === PAL ? undefined : palName.trim().split(/\s+/)[0])

/** How the spinner refers to your Myco-Brawn between its names: "she", "he", "they" or "it"; set with /myco-panel pronoun. */
const PRONOUNS: Record<string, [string, string]> = { she: ['She', "She's"], he: ['He', "He's"], they: ['They', "They're"], it: ['It', "It's"] }
let palPronoun = 'they'
// This turn's spinner lines, each kept as first said so a redraw does not flip it, and how many there were.
let saidThisTurn = new Map<string, string>()

/** The same, with the name read back from storage first if this copy of the plugin has not loaded it yet. */
let isPalLoaded = false
async function palFirstOf($: EngineInterface): Promise<string | undefined> {
  if (!isPalLoaded) {
    isPalLoaded = true
    const named = await $.store.get('palName').catch(() => undefined)
    if (typeof named === 'string' && named && palName === PAL) palName = named
    const pronoun = await $.store.get('palPronoun').catch(() => undefined)
    if (typeof pronoun === 'string' && pronoun in PRONOUNS) palPronoun = pronoun
  }
  return palFirst()
}

/** Sets how Claude's working line calls your Myco-Brawn between its names, keeps it, and redraws the Tools tab. */
async function pronounPal($: EngineInterface, given: string) {
  if (!(given in PRONOUNS)) return
  palPronoun = given
  await $.store.set('palPronoun', given).catch(() => undefined)
  await update($, pronounAtom, () => given)
}

/** Names the Myco-Brawn (empty: plain Myco-Brawn again), keeps it, and redraws so the panel shows it. */
async function namePal($: EngineInterface, given: string) {
  const name = given.trim().slice(0, 32)
  palName = name || PAL
  await $.store.set('palName', name).catch(() => undefined)
  await update($, palAtom, () => palName)
}

/** The demo's animations, in order: one plays (and replays) till the pal is clicked. */
/** The pocket's small buttons, for the demo: a snack eaten, one refused, rot, and the clean-up. */
type DemoPlay = 'snack' | 'snack refused' | `${MessKind} (left button)`
const MESSES: MessKind[] = ['rot', 'bug', 'crumbs', 'cobweb', 'knot', 'puddle']
const DEMO_PLAYS: Record<DemoPlay, { snack?: boolean; mess?: MessKind; again?: number }> = {
  snack: { snack: false, again: HARVEST.loop * 1000 + 800 },
  'snack refused': { snack: true, again: HARVEST.loop * 1000 + 800 },
  ...(Object.fromEntries(MESSES.map(kind => [`${kind} (left button)`, { mess: kind, again: 2500 + CLEAN_S * 1000 + 800 }])) as Record<`${MessKind} (left button)`, { mess: MessKind; again: number }>),
}
/** The person's own rot while the demo shows its own, put back after. */
let keptMess: Mess | undefined
async function demoTidy($: EngineInterface, play?: (typeof DEMO_PLAYS)[DemoPlay]) {
  await update($, snackAtom, () => ({ at: 0, isRefused: false }))
  if (play?.mess && keptMess === undefined) keptMess = await read($, messAtom)
  if (!play?.mess && keptMess !== undefined) {
    const kept = keptMess
    keptMess = undefined
    await update($, messAtom, () => kept)
  }
}
const DEMO: (Activity | DemoMood | DemoMix | DemoPlay)[] = ['thinking', 'reading', 'searching', 'editing', 'shell', 'water', 'typing', 'gear', 'tired', 'wilting', 'first snow', 'snow', 'frost', 'tired in the frost', 'laptop while tired', 'harvest while wilting', 'snack', 'snack refused', ...MESSES.map(kind => `${kind} (left button)` as const)]
/** Work with a mood's small signs on it. */
type DemoMix = 'laptop while tired' | 'harvest while wilting'
const DEMO_MIXES: Record<DemoMix, { tool: Activity; mood: Mood }> = {
  'laptop while tired': { tool: 'typing', mood: { tired: true } },
  'harvest while wilting': { tool: 'shell', mood: { wilting: true } },
}
/** The moods at rest, for the demo: what each shows. */
type DemoMood = 'tired' | 'wilting' | 'first snow' | 'snow' | 'frost' | 'tired in the frost'
const DEMO_MOODS: Record<DemoMood, Mood> = {
  tired: { tired: true },
  wilting: { wilting: true },
  'first snow': { chill: 'cooling', chillLeft: 13 * 60_000 },
  snow: { chill: 'cooling', chillLeft: 4 * 60_000 },
  frost: { chill: 'cold' },
  'tired in the frost': { tired: true, chill: 'cold' },
}
let demoMood: Mood | undefined
/** The watering is told once, and outside the demo a tool is out about 10 s (`AT_WORK_MS`): the demo starts it over
 * after 12 s, so it shows what a real one shows. The rest loop by themselves. */
const DEMO_ONCE_MS: Partial<Record<Activity, number>> = { water: 12_000 }
let demoAt = 0
const DEMO_NAMES: Record<Activity | DemoMood | DemoMix | DemoPlay, string> = { snack: 'snack (click the right button)', 'snack refused': 'snack refused (overfed)', ...(Object.fromEntries(MESSES.map(kind => [`${kind} (left button)`, `${kind} (left button)`])) as Record<`${MessKind} (left button)`, string>), 'laptop while tired': 'laptop while tired', 'harvest while wilting': 'harvest while wilting', thinking: 'thinking', reading: 'reading', searching: 'searching', editing: 'writing', shell: 'harvest', water: 'watering', typing: 'laptop', gear: 'gear', tired: 'tired (5H)', wilting: 'wilting (7D)', 'first snow': 'first snow (cache cooling)', snow: 'snow (cache nearly cold)', frost: 'frost (cache cold)', 'tired in the frost': 'tired in the frost' }
let demoRun = 0
/** Shows the demo's current animation from its start, and starts it over each time it ends. */
async function demoShow($: EngineInterface) {
  const run = ++demoRun
  const tool = DEMO[demoAt % DEMO.length]!
  const play = async () => {
    if (!isDemo || run !== demoRun) return
    const at = await $.clock.now()
    const button = DEMO_PLAYS[tool as DemoPlay]
    await demoTidy($, button)
    if (button) {
      // At rest, the pal's own mood; the snack or the mess as the button would make it.
      demoMood = undefined
      await update($, runningAtom, () => false)
      await update($, readyAtom, () => false)
      if (button.snack !== undefined) await update($, snackAtom, () => ({ at, isRefused: button.snack! }))
      // A mess lies still a moment, then it is cleaned up.
      if (button.mess) {
        const kind = button.mess
        await update($, messAtom, () => ({ kind, seed: 7, cleanAt: 0 }))
        $.clock.after(2500, () => void (run === demoRun && update($, messAtom, one => ({ ...one, cleanAt: at + 2500 }))))
        $.clock.after(2500 + CLEAN_S * 1000 + 150, () => void (run === demoRun && update($, messAtom, () => ({ kind, seed: 0, cleanAt: 0 }))))
      }
      await update($, settledAtom, k => k + 1)
      // Back at rest when the snack is over, then again.
      if (button.snack !== undefined) $.clock.after(SNACK_MS + 150, () => void update($, settledAtom, k => k + 1))
      if (button.again) $.clock.after(button.again, () => void play())
      return
    }
    if (tool in DEMO_MOODS) {
      // A mood shows at rest: nothing running, the mood standing in for the real one.
      demoMood = DEMO_MOODS[tool as DemoMood]
      await update($, runningAtom, () => false)
      await update($, readyAtom, () => false)
      await update($, settledAtom, k => k + 1)
      return
    }
    const mix = DEMO_MIXES[tool as DemoMix]
    demoMood = mix?.mood
    const job = mix ? mix.tool : (tool as Activity)
    if (AT_WORK.includes(job)) atWork = { tool: job, since: at }
    takenOutAt = at
    await update($, runningAtom, () => true)
    await update($, activityAtom, () => job)
    await update($, settledAtom, k => k + 1)
    const once = DEMO_ONCE_MS[job]
    if (once) $.clock.after(once, () => void play())
  }
  await play()
}

/** A click on the funguy (on the map or under the tabs): five close together and it scratches its brain. In the
 * demo, a click shows the next animation instead. */
async function pokeFunguy($: EngineInterface) {
  if (isDemo) {
    demoAt++
    await demoShow($)
    return
  }
  const at = await $.clock.now()
  clicks = [...clicks.filter(t => at - t < 2500), at]
  if (clicks.length >= 5) {
    clicks = []
    await scratchNow($)
  }
}
/** Seconds since the scratch began, while it plays and Claude is at rest. */
const scratchAt = (at: number, now: number, isRunning: boolean): number | undefined =>
  !isRunning && at > 0 && now - at < SCRATCH_S * 1000 ? (now - at) / 1000 : undefined
let isDemo = false
/** What the funguy holds for each activity comes out from under its cap when it starts: tools, the book, lens, scroll. */
const TAKES_OUT: Activity[] = [...AT_WORK, 'reading', 'searching', 'editing']
let takenOutAt = 0
/** Seconds since what is in hand came out: its cap-lift plays in the first of them, the watering after. */
const toolOutAt = (activity: Activity, now: number): number | undefined =>
  TAKES_OUT.includes(activity) ? (now - takenOutAt) / 1000 : undefined
const activityAtom = atom({ plugin: 'myco-panel', key: 'activity' } as const, 'thinking' as Activity, { shape: 'activity-1' })
/** What a tool call is, for the big crab: anything else is thinking between tools. */
const ACTIVITY: Record<string, Activity> = {
  Read: 'reading', NotebookRead: 'reading',
  Grep: 'searching', Glob: 'searching', WebSearch: 'searching', WebFetch: 'searching',
  Edit: 'editing', Write: 'editing', NotebookEdit: 'editing',
  Bash: 'shell',
}
const pageAtom = atom({ plugin: 'myco-panel', key: 'page' } as const, 0, { shape: 'page-1' })
// While the person types: how far along its line the caret is, in sixths, for the big crab to watch; -1 when not typing.
// A turn has ended and the person has done nothing since that the panel can see: the big crab waves, ready.
const readyAtom = atom({ plugin: 'myco-panel', key: 'isReady' } as const, false, { shape: 'ready-1' })
const typingAtom = atom({ plugin: 'myco-panel', key: 'typing' } as const, -1, { shape: 'typing-1' })

/** A desktop pane's cell, in CSS pixels, as measured on a screenshot: only the drawing's shape depends on it. */
const ROW_PX = 20
/** Room under the map that the row count leaves unused in the app; given back to the map. */
const MAP_SPARE_PX = 8
const COLUMN_PX = 8
let lastSize = 'not drawn yet'
/** How many of a turn's notes the crab walks to, and how long after the turn it sets off (the refresh lands first). */
const WALK_MOST = 8
const WALK_WAIT_MS = 1500
// The drawing kept while the crab walks, and the walk it shows.
let held: { until: number; shape: string; source: string } | undefined
// A terminal moves the crab itself: one redraw asked for at a time, this often.
const TICK_MS = 140
let ticking = false
// The redraw already asked for when the crab's walk ends.
let settling = 0
// The redraw already asked for when the big crab's last splotch is on.
let buddySettle = 0
// When the person last typed, and whether a look back is already asked for.
let typedAt = 0
let isTypingTimed = false
/** How long after the last key the crab stops watching the caret. */
const TYPING_MS = 2500
// The tooltips' layer as last drawn: kept while a new one differs only in when its animations start (sameLayer).
let layer = ''
/** The map address given at install, used while a repository has none saved of its own. */
let installMap = ''

let running = false
let again = false

const homeOf = async ($: EngineInterface) => (await $.env.get('HOME')) ?? ''

/** The person did something the panel can see: the big crab is no longer waiting for them. */
async function back($: EngineInterface): Promise<void> {
  if (await read($, readyAtom)) await update($, readyAtom, () => false)
}

/** A key in the prompt box: the crab at rest on the map looks along the line to the caret, then back after a while. */
async function typed($: EngineInterface, text: string, cursor: number): Promise<void> {
  await back($)
  if ((await read($, runningAtom)) || (await read($, viewAtom)) !== 'map') return
  typedAt = await $.clock.now()
  // About 72 characters fill a line of the prompt box.
  const column = cursor - (text.lastIndexOf('\n', cursor - 1) + 1)
  const sixths = Math.round(Math.min(1, column / 72) * 6)
  if ((await read($, typingAtom)) !== sixths) await update($, typingAtom, () => sixths)
  if (isTypingTimed) return
  isTypingTimed = true
  const check = async (): Promise<void> => {
    const left = typedAt + TYPING_MS - (await $.clock.now())
    if (left > 0) return void $.clock.after(left, () => void check())
    isTypingTimed = false
    await update($, typingAtom, () => -1)
  }
  $.clock.after(TYPING_MS, () => void check())
}

async function layoutAt($: EngineInterface, root: string): Promise<Layout | undefined> {
  const conf = await $.fs.read(`${root}/${CONF}`).catch(() => undefined)
  return conf === undefined ? undefined : layout(root, conf)
}

/** The nearest folder at or above `from` that is a notes repository. */
async function findRoot($: EngineInterface, from: string): Promise<string | undefined> {
  let dir = from
  while (dir !== '/' && dir !== '') {
    if (await $.fs.exists(`${dir}/${CONF}`).catch(() => false)) return dir
    dir = dir.slice(0, dir.lastIndexOf('/')) || '/'
  }
  return undefined
}

/** notes-lint of the installed Myco Notes plugin, never a script from the repository being read. */
async function installedLint($: EngineInterface): Promise<string | undefined> {
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await homeOf($)}/.claude`
  const text = await $.fs.read(`${config}/plugins/installed_plugins.json`).catch(() => undefined)
  if (text === undefined) return undefined
  const plugins = (JSON.parse(text) as { plugins?: Record<string, { installPath?: string }[]> }).plugins ?? {}
  for (const [name, installs] of Object.entries(plugins)) {
    if (!name.startsWith('myco-notes@')) continue
    for (const one of installs) {
      const lint = `${one.installPath}/skills/myco-notes/tools/notes-lint.py`
      if (await $.fs.exists(lint).catch(() => false)) return lint
    }
  }
  return undefined
}

async function check($: EngineInterface, lay: Layout): Promise<Status> {
  const items: Item[] = []
  let notes = 0
  let problem = ''

  const git = await $.process
    .run(
      ['git', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', 'status', '--porcelain', '-z', '-uall'],
      { cwd: lay.root },
    )
    .catch(() => undefined)
  if (git?.exitCode === 0) items.push(...gitItems(lay, changedPaths(git.stdout)))
  else problem = 'git status failed'

  const lint = await installedLint($).catch(() => undefined)
  if (lint === undefined) {
    problem = 'Myco Notes plugin not found: lint checks skipped'
  } else {
    const ran = await $.process
      .run(['python3', '-I', lint, '--root', lay.root, '--quiet'], { cwd: lay.root, timeoutMs: 60000 })
      .catch(() => undefined)
    const report = ran && parseLint(lay, ran.stdout)
    if (report) {
      items.push(...report.items)
      notes = report.notes
    } else problem = 'notes-lint did not finish'
  }

  const inbox = `${lay.root}/${lay.notes}/inbox`
  for (const entry of await $.fs.list(inbox).catch(() => [])) {
    if (!/^\d{4}-\d{2}\.md$/.test(entry.name)) continue
    const text = await $.fs.read(`${inbox}/${entry.name}`).catch(() => '')
    items.push(...unsorted(text).map((title): Item => ({ group: 'inbox', text: title })))
  }

  const log = await $.process
    .run(['git', '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', 'log', '-n', '40', '--format=%ct%x1f%s'], {
      cwd: lay.root,
    })
    .catch(() => undefined)
  const commits = log?.exitCode === 0 ? commitsOf(log.stdout) : []

  const at = new Date(await $.clock.now())
  const checkedAt = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  return { items, notes, checkedAt, problem, commits }
}

/** The current notes (not the history folders) with their text. */
async function readNotes($: EngineInterface, lay: Layout): Promise<Record<string, string>> {
  const texts: Record<string, string> = {}
  const queue = [lay.notes]
  while (queue.length > 0) {
    const dir = queue.shift()!
    for (const entry of await $.fs.list(`${lay.root}/${dir}`).catch(() => [])) {
      const rel = `${dir}/${entry.name}`
      if (entry.name.startsWith('.') || lay.skip.includes(rel) || lay.history.includes(rel)) continue
      if (entry.kind === 'dir') queue.push(rel)
      else if (entry.kind === 'file' && noteOf(lay, `${lay.root}/${rel}`) !== undefined) {
        texts[rel] = await $.fs.read(`${lay.root}/${rel}`).catch(() => '')
      }
    }
  }
  return texts
}

/** One check at a time; a request made meanwhile runs once more after. */
async function refresh($: EngineInterface): Promise<void> {
  if (running) {
    again = true
    return
  }
  running = true
  try {
    do {
      again = false
      const root = await read($, rootAtom)
      const lay = root ? await layoutAt($, root) : undefined
      if (!lay) return
      const graph = buildGraph(await readNotes($, lay))
      await update($, graphAtom, () => graph)
      const status = await check($, lay)
      await update($, statusAtom, () => status)
    } while (again)
  } finally {
    running = false
  }
}

async function adopt($: EngineInterface, root: string): Promise<void> {
  if ((await read($, rootAtom)) !== root) {
    await update($, rootAtom, () => root)
    await update($, usedAtom, () => [])
    await update($, crabAtom, () => [])
    await update($, trailAtom, () => [])
    await update($, statusAtom, () => null)
    await update($, graphAtom, () => null)
  }
  // A saved empty address means it was skipped or removed: do not ask again.
  const saved = await $.store.get(`map:${root}`).catch(() => undefined)
  await update($, mapAtom, () => (typeof saved === 'string' ? saved : installMap))
  await update($, askedAtom, () => typeof saved === 'string' || installMap !== '')
  $.clock.after(0, () => void refresh($))
}

/** Remembers the folder, so later sessions find it from anywhere. Answers why not, or ''. */
async function saveFolder($: EngineInterface, typed: string): Promise<string> {
  const path = absolute(typed.trim(), await $.session.cwd(), await homeOf($))
  const root = typed.trim() ? await findRoot($, path) : undefined
  if (!root) return typed.trim() ? `No ${CONF} in ${path} or above it.` : 'Type the folder of your notes.'
  await $.store.set('root', root)
  await adopt($, root)
  return ''
}

/** An empty address is kept too: it means "none, stop asking". Answers why not, or ''. */
async function saveMap($: EngineInterface, typed: string): Promise<string> {
  const url = typed.trim()
  if (url && !/^https?:\/\/\S+$/.test(url)) return 'Type a web address starting with https:// or http://'
  const root = await read($, rootAtom)
  await $.store.set(`map:${root}`, url)
  await update($, mapAtom, () => url)
  await update($, askedAtom, () => true)
  await update($, editingAtom, () => false)
  return ''
}

async function record(
  $: EngineInterface,
  openAtStart: boolean,
  files: string[],
  use: Use,
  shell?: string,
  doing?: string,
): Promise<void> {
  const home = await homeOf($)
  const cwd = await $.session.cwd()
  let root = await read($, rootAtom)
  if (!root) {
    for (const file of files) {
      const found = await findRoot($, absolute(file, cwd, home))
      if (found) {
        await adopt($, found)
        if (openAtStart) void $.ui.open({ id: PANE, title: 'MyCo-Panel' })
        root = found
        break
      }
    }
  }
  const lay = root ? await layoutAt($, root) : undefined
  if (!lay) return
  const notes =
    shell !== undefined
      ? notesInCommand(lay, shell, cwd, home)
      : files.map(file => noteOf(lay, absolute(file, cwd, home))).filter(rel => rel !== undefined)
  const at = await $.clock.now()
  const ask = await read($, askAtom)
  for (const rel of notes) {
    // A name in a command or a test is not a note unless the file is there.
    if (!(await $.fs.exists(`${lay.root}/${rel}`).catch(() => false))) continue
    await update($, trailAtom, list => (list.includes(rel) ? list : [...list, rel]))
    await update($, usedAtom, list => addUse(list, rel, use, at, { ask, doing }))
  }
}

const colorOfNote = (graph: Graph, path: string): string => {
  const area = graph.notes.find(note => note.path === path)?.area
  const areas = areasOf(graph)
  return (areas.find(one => one.name === area) ?? areas.find(one => one.name === 'other'))?.color ?? PALETTE[0]!
}

// The Tools cards: which funguy pose shows each chore, and their size in pane pixels.
const CHORE_POSE: Record<string, Pose> = { update: 'used', review: 'look', audit: 'audit', inbox: 'inbox', health: 'links', wrap: 'changes' }
// Small tiles, the funguy and the chore's name, as many to a row as the pane holds (two in a narrow one;
// a tile is at least CARD_PX pane pixels so a name like "Health check" fits),
// so the six chores take two or three short rows and the Tools tab needs no scrolling.
const ICON_W = 66
const CARD_PX = 120
const CARD_GAP_PX = 8
const CARD_ROW_PX = 54 + 20 + 24 + CARD_GAP_PX
/**
 * How the Tools tiles fit with no scrolling: as many columns as the width allows, and more (smaller pictures if need be)
 * until their rows fit `room` pane pixels. Gives the columns, the picture size and a row's height.
 */
function tilesFor(width: number, room: number): { perRow: number; u: number; rowPx: number } {
  const gridPx = Math.min(width, 720)
  let best = { perRow: 6, u: 1, rowPx: CARD_ROW_PX - 27 }
  for (let perRow = cardsPerRow(width); perRow <= 6; perRow++) {
    const tilePx = (gridPx - CARD_GAP_PX * (perRow - 1)) / perRow
    const u = tilePx >= ICON_W + 10 ? 2 : 1
    if (u === 1 && tilePx < ICON_W / 2 + 8) break
    const rowPx = CARD_ROW_PX - (u === 1 ? 27 : 0)
    const option = { perRow, u, rowPx }
    if (Math.ceil(CHORES.length / perRow) * rowPx <= room) return option
    best = option
  }
  return best
}
const cardsPerRow = (width: number) => Math.min(6, Math.max(1, Math.floor((width + CARD_GAP_PX) / (CARD_PX + CARD_GAP_PX))))

let hasCards: boolean | undefined
async function canDrawCards($: EngineInterface): Promise<boolean> {
  if (hasCards === undefined) {
    try {
      hasCards = isAtLeast((await $.session.version()).version, '2.1.337')
    } catch {
      hasCards = false
    }
  }
  return hasCards
}

export const register: Register = (on, options) => {
  const configured = typeof options.notesRoot === 'string' ? options.notesRoot.trim() : ''
  const openAtStart = options.openAtStart !== false
  const isStill = options.motion === 'still'
  installMap = typeof options.mapUrl === 'string' && /^https?:\/\//.test(options.mapUrl.trim()) ? options.mapUrl.trim() : ''

  on('session.start', async ($, e, next) => {
    if (!startedAt) startedAt = await $.clock.now()
    if (!isScratchPlanned) {
      isScratchPlanned = true
      planScratch($)
    }
    await $.command.register({
      name: 'myco-panel',
      description: 'Show MyCo-Panel; give a folder to point it at a notes repository',
      argumentHint: '[folder | map URL | demo | name <name> | pronoun she|he|they|it]',
    })
    const kept = await read($, rootAtom)
    const home = await homeOf($)
    const remembered = await $.store.get('root').catch(() => undefined)
    const root =
      kept ||
      (await findRoot($, await $.session.cwd())) ||
      (configured ? await findRoot($, absolute(configured, '/', home)) : undefined) ||
      (typeof remembered === 'string' ? await findRoot($, remembered) : undefined)
    if (root) await adopt($, root)
    const named = await $.store.get('palName').catch(() => undefined)
    if (typeof named === 'string' && named) palName = named
    // With no repository yet the pane opens to ask for one, until "Not now".
    const isDismissed = !root && (await $.store.get('setupDismissed').catch(() => undefined)) === true
    if (openAtStart && !isDismissed) void $.ui.open({ id: PANE, title: 'MyCo-Panel' })
    return next(e)
  })

  // Claude's spinner says who is at work: "Mossy is sauteing…", by your Myco-Brawn's first name; unnamed, untouched.
  // On the desktop the row shows the step ("Reading services.md"), carried as the word or as a message.
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const first = await palFirstOf($)
    if (!first) return next(e)
    // Its name on the turn's first line and every fourth after; "She's reading…" in between, so it is not name, name, name.
    const [, isWord] = PRONOUNS[palPronoun] ?? PRONOUNS.they!
    const say = (text: string) => {
      const known = saidThisTurn.get(text)
      if (known !== undefined) return known
      const step = text.trim()
      const verb = step.match(/^([A-Za-z]+ing)\b(.*)$/)
      const isNamed = saidThisTurn.size % 4 === 0
      const said = verb
        ? `${isNamed ? `${first} is` : isWord} ${verb[1]!.toLowerCase()}${verb[2]}`
        : `${first} · ${step}`
      saidThisTurn.set(text, said)
      return said
    }
    const props = e.props.message !== null ? { ...e.props, message: say(e.props.message) } : { ...e.props, word: say(e.props.word) }
    return next({ ...e, props })
  })
  // And the line that ends a turn: "Mossy baked for 3s".
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const first = await palFirstOf($)
    if (!first) return next(e)
    return next({ ...e, props: { ...e.props, word: `${first} ${e.props.word.toLowerCase()}` } })
  })

  on('command.run', { command: 'myco-panel' }, async ($, e) => {
    const wanted = e.args.trim()
    if (wanted === 'size') return { text: `Pane last drawn: ${lastSize}` }
    // A demo of the funguy at work, to watch its tools without a turn: on, it works with a new tool every few
    // seconds, getting each out from under its cap; run again to stop.
    // Naming your pal: "/myco-panel name Mossy"; "/myco-panel name" alone says it, "name -" goes back to Myco-Brawn.
    if (wanted === 'name' || wanted.startsWith('name ')) {
      const given = wanted.slice(4).trim().slice(0, 32)
      if (!given) return { text: `MyCo-Panel: your Myco-Brawn is called ${palName}. Rename it with /myco-panel name <name>.` }
      await namePal($, given === '-' ? '' : given)
      return { text: palName === PAL ? 'MyCo-Panel: your pal is plain Myco-Brawn again.' : `MyCo-Panel: your Myco-Brawn is now called ${palName}.` }
    }
    // "/myco-panel pronoun she": how Claude's working line calls your pal between its names.
    if (wanted === 'pronoun' || wanted.startsWith('pronoun ')) {
      await palFirstOf($)
      const given = wanted.slice(7).trim().toLowerCase()
      if (!(given in PRONOUNS)) return { text: `MyCo-Panel: ${palName} goes by "${palPronoun}". Change it with /myco-panel pronoun she, he, they or it.` }
      await pronounPal($, given)
      return { text: `MyCo-Panel: ${palName} goes by "${given}" now.` }
    }
    if (wanted === 'demo') {
      isDemo = !isDemo
      if (!isDemo) {
        await demoTidy($)
        await update($, runningAtom, () => false)
        await update($, activityAtom, () => 'thinking')
        return { text: 'MyCo-Panel demo: off.' }
      }
      demoAt = 0
      await demoShow($)
      return { text: `MyCo-Panel demo: on. ${palName} shows each animation in turn, over and over, till you click ${palName} for the next: ${DEMO.map(one => DEMO_NAMES[one]).join(', ')}. Run /myco-panel demo again to stop.` }
    }
    const map = /^map(?:\s+(\S+))?$/.exec(wanted)
    if (map) {
      const root = await read($, rootAtom)
      if (!root) return { text: 'Point the panel at a repository first: /myco-panel FOLDER' }
      const url = map[1] ?? ''
      if (url && !/^https?:\/\//.test(url)) return { text: 'Give a web address: /myco-panel map https://…' }
      await saveMap($, url)
      return { text: url ? `Map address saved for ${root}` : 'Map address removed.' }
    }
    if (wanted) {
      const path = absolute(wanted, await $.session.cwd(), await homeOf($))
      const root = await findRoot($, path)
      if (!root) return { text: `No ${CONF} in ${path} or above it.` }
      await $.store.set('root', root)
      await adopt($, root)
    } else {
      $.clock.after(0, () => void refresh($))
    }
    await $.ui.open({ id: PANE, title: 'MyCo-Panel' })
    const root = await read($, rootAtom)
    return { text: root ? `MyCo-Panel: ${root}` : 'MyCo-Panel opened. Point it at a repository: /myco-panel FOLDER' }
  })

  on('tool.call', async ($, e, next) => {
    // Only a change redraws: a run of reads draws once.
    const current = await read($, activityAtom)
    const kind = ACTIVITY[e.tool] ?? 'thinking'
    const at = await $.clock.now()
    const doing = kind === 'shell' ? toolFor(current, at) : kind
    toolsThisTurn++
    if (doing === 'water') wateredThisTurn = true
    if (current !== doing) takenOutAt = at
    if (current !== doing) await update($, activityAtom, () => doing)
    const call = ++latestCall
    callsRunning.add(call)
    if (kind === 'shell') keepAtWork($, call)
    let ran
    try {
      ran = await next(e)
    } finally {
      callsRunning.delete(call)
    }
    // Watching only: a failure here must never change the call's answer.
    if (ran.isError === true) failsThisTurn++
    if (ran.deny === undefined && ran.isError !== true) {
      try {
        if (e.tool === 'Read') await record($, openAtStart, [e.file_path], 'read')
        else if (e.tool === 'Edit' || e.tool === 'Write') await record($, openAtStart, [e.file_path], 'edited')
        else if (e.tool === 'Grep' && e.path) await record($, openAtStart, [e.path], 'searched', undefined, `Searched for “${e.pattern}”`)
        else if (e.tool === 'Bash') {
          await record($, openAtStart, [], 'shell', e.command, e.description)
          const stdout = (ran.result as { stdout?: string } | undefined)?.stdout ?? ''
          const found = searchHits(e.command, stdout)
          const root = await read($, rootAtom)
          if (found && root) {
            // Best last, so it ends up on top of the list.
            const files = [...found.paths].reverse().map(path => `${root}/${path}`)
            await record($, openAtStart, files, 'searched', undefined, `Found by searching “${found.query}”`)
          }
        }
      } catch (error) {
        $.ui.log(`myco-panel: ${String(error)}`)
      }
    }
    return ran
  })

  // The crab at rest watches the caret while the person types (map only; a redraw only when its look changes).
  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)
    if (!isStill) $.clock.after(0, () => void typed($, box.text, box.cursor))
    return box
  })

  // Scrolling the pane, or the window coming back into focus while the crab waits, is the person back.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    $.clock.after(0, () => void back($))
    return next(e)
  })
  on('ui.message', async ($, e) => {
    if (e.element === 'focus' && e.data === 'back') await back($)
    if ((e.element === 'funguy-map' || e.element === 'funguy') && e.data === 'poke') await pokeFunguy($)
    // The right button: a snack (a click during one changes nothing).
    if (e.element === 'pocket-right' && e.data === 'down') await snackNow($)
    // The left button: your Myco-Brawn cleans up the rot, if there is any.
    if (e.element === 'pocket-left' && e.data === 'down') await cleanNow($)
    if (e.element === 'pocket-button' && e.data === 'wave') {
      wavedAt = await $.clock.now()
      await update($, waveAtom, k => k + 1)
      $.clock.after(WAVE_MS + 100, () => void update($, waveAtom, k => k + 1))
    }
    return {}
  })

  on('turn.start', async ($, e, next) => {
    // A subagent's start is part of the request already running.
    if (!e.agentId) {
      isDemo = false
      saidThisTurn = new Map()
      await update($, typingAtom, () => -1)
      await update($, readyAtom, () => false)
      await update($, runningAtom, () => true)
      await update($, activityAtom, () => 'thinking')
      await update($, trailAtom, () => [])
      // A continued turn has no typed text and keeps the request before it.
      const ask = askOf(e.text)
      if (ask) await update($, askAtom, () => ask)
      // A Tools chore that was sent: it runs while this turn does. A later turn of the same chore (after a yes)
      // has other text, so the spinner shows only while Claude is working on the chore itself.
      await update($, choreAtom, one =>
        one.text && (e.text ?? '').includes(one.text) ? { offered: '', text: '', running: one.offered } : { ...one, running: '' },
      )
    }
    return next(e)
  })

  // New usage figures from Claude Code: redraw the limits line.
  on('session.measure', async ($, e, next) => {
    await update($, usageTickAtom, n => n + 1)
    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    // A subagent's turn ends inside the main one.
    if (!('agentId' in e && e.agentId)) {
      // Set first: the redraw that follows draws back what grew.
      const at = await $.clock.now()
      await update($, endedAtom, () => at)
      // The cache line counts down each minute until it says cold; a newer turn takes over the count.
      const tick = () => {
        $.clock.after(60_000, async () => {
          if ((await read($, endedAtom)) !== at) return
          await update($, usageTickAtom, n => n + 1)
          // On past the cache going cold: the time together under the pocket counts on too.
          tick()
        })
      }
      tick()
      await update($, runningAtom, () => false)
      await update($, readyAtom, () => true)
      // Now and then work leaves rot in the pocket, for the left button; one at a time.
      const touched = (await read($, trailAtom)).length
      if (failsThisTurn > 0 && Math.random() < 0.5) await leave($, 'bug')
      else if (touched >= 6 && Math.random() < 0.5) await leave($, 'knot')
      else if (wateredThisTurn && Math.random() < 0.3) await leave($, 'puddle')
      else if (toolsThisTurn >= 3 && Math.random() < ROT_CHANCE) await leave($, 'rot')
      toolsThisTurn = 0
      failsThisTurn = 0
      wateredThisTurn = false
      // Half an hour with no new turn, and a cobweb grows in the corner.
      $.clock.after(IDLE_WEB_MS, async () => {
        if ((await read($, endedAtom)) === at && !(await read($, runningAtom))) await leave($, 'cobweb')
      })
      await update($, choreAtom, one => ({ ...one, running: '' }))
      // The crab stayed put while Claude worked; now it walks the turn's notes in the order first used.
      // Walking while the map is redrawn on every tool call made it jump and repeat itself.
      const trail = await read($, trailAtom)
      await update($, crabAtom, list => {
        // Each step numbered for the whole session, so dropping the oldest moves no colour on the crab.
        const out = list.map((one, k) => (one.n === undefined ? { ...one, n: k } : one))
        for (const to of trail.slice(-WALK_MOST)) if (out[out.length - 1]?.to !== to) out.push({ to, at: at + WALK_WAIT_MS, n: (out[out.length - 1]?.n ?? -1) + 1 })
        return out.slice(-20)
      })
      // The app restarts the map's animation whenever the pane changes, so the refresh waits until
      // the crab has stopped: run during the walk, its results pulled the crab back to its start.
      const rest = isStill ? -Infinity : settleAt(await read($, crabAtom))
      $.clock.after(Math.max(0, rest - at) + 200, () => void refresh($))
      return next(e)
    }
    $.clock.after(0, () => void refresh($))
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Link, Text } = $.ui.resolve(e)
    const root = await read($, rootAtom)
    const setupError = await read($, errorAtom)
    if (!root) {
      const hasKit = (await installedLint($).catch(() => undefined)) !== undefined
      return (
        <Box flexDirection="column" gap={1}>
          <Text bold>Set up MyCo-Panel</Text>
          <Text>Which folder holds your Myco Notes? It has a {CONF} file.</Text>
          <Input
            key="folder"
            label="Notes folder"
            placeholder="~/my-project"
            submitLabel="save"
            onSubmit={async value => {
              const why = await saveFolder($, value)
              await update($, errorAtom, () => why)
            }}
          />
          {setupError ? <Text color="warning">{setupError}</Text> : null}
          {!hasKit && (
            <Box flexDirection="column">
              <Text color="warning">The myco-notes plugin is not installed. In Claude Code:</Text>
              <Text>/plugin marketplace add LuzianMe/myco-notes</Text>
              <Text>/plugin install myco-notes@myco-notes</Text>
              <Text dimColor>No notes yet? Then open your project and say "start the myco notes here".</Text>
            </Box>
          )}
          <Box>
            <Button
              key="later"
              plain
              dimColor
              label="Not now"
              onPress={async () => {
                await $.store.set('setupDismissed', true)
                await $.ui.close({ id: PANE })
              }}
            />
          </Box>
        </Box>
      )
    }

    const isAsked = await read($, askedAtom)
    const isEditing = await read($, editingAtom)
    const used = await read($, usedAtom)
    const status = await read($, statusAtom)
    const graph = await read($, graphAtom)
    const now = await $.clock.now()
    const lay = (await layoutAt($, root)) ?? layout(root, '')
    const name = root.slice(root.lastIndexOf('/') + 1)
    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text bold>{name}</Text>
          <Text dimColor>
            {used.length} used · {status ? `${status.items.length} to look at` : 'checking'}
          </Text>
        </Box>
      )
    }

    // Asked once per repository; the Tools tab can change it later.
    if (!isAsked || isEditing) {
      const current = await read($, mapAtom)
      return (
        <Box flexDirection="column" gap={1}>
          <Text bold>{isEditing ? 'Notes map address' : 'One more thing (optional)'}</Text>
          <Text>If your notes map is served somewhere, paste its address for the Tools tab.</Text>
          <Input
            key="map"
            label="Map address"
            placeholder="https://…"
            value={current}
            submitLabel="save"
            onSubmit={async value => {
              const why = await saveMap($, value)
              await update($, errorAtom, () => why)
            }}
          />
          {setupError ? <Text color="warning">{setupError}</Text> : null}
          <Box>
            <Button
              key="skip"
              label={isEditing ? 'Cancel' : 'Skip'}
              onPress={async () => {
                await update($, errorAtom, () => '')
                if (isEditing) await update($, editingAtom, () => false)
                else await saveMap($, '')
              }}
            />
          </Box>
        </Box>
      )
    }

    const trail = await read($, trailAtom)
    const isRunning = await read($, runningAtom)
    const view = await read($, viewAtom)
    const endedAt = await read($, endedAtom)
    const ask = await read($, askAtom)
    const mapUrl = await read($, mapAtom)
    const page = await read($, pageAtom)
    const rows = e.props.scroll.bodyRows
    const columns = e.props.bodyColumns
    // Five tabs fit one row of a narrow pane only with short names.
    const isNarrow = columns < 64
    // The tab names, shorter when the pane is narrow. A terminal draws a button as "[ name ]": there the counts
    // go when even short names do not fit one row, and past that the tabs wrap whole onto a second row.
    const looking = status?.items.length ?? 0
    const fullNames = { map: 'Map', used: `Used ${used.length}`, look: `${isNarrow ? 'Look' : 'To look at'} ${looking}`, changes: isNarrow ? 'Log' : 'Changes', links: 'Tools' }
    const cellsFor = (names: Record<string, string>) => Object.values(names).reduce((sum, one) => sum + one.length + 5, 0) + 2
    const bareNames = { ...fullNames, used: 'Used', look: 'Look', changes: 'Log' }
    const isTerminal = e.surface === 'terminal'
    // Older engines: plain buttons and pages, as in 0.9.1.
    const isNewEngine = await canDrawCards($)
    const scrolls = isTerminal && isNewEngine
    // On the desktop a button is about 7.3 pixels a letter and 30 of padding, 8 between buttons; the ↻ about 36 with
    // its gap. Too wide for one row: the used count goes first, then the ↻ (a turn's end refreshes anyway), so the
    // tabs never wrap a lone button onto a second row.
    const deskPx = (names: Record<string, string>) => Object.values(names).reduce((sum, one) => sum + one.length * 7.3 + 38, -8)
    const deskRoom = columns * COLUMN_PX - 24
    const deskNames = deskPx(fullNames) + 36 <= deskRoom ? fullNames : { ...fullNames, used: 'Used' }
    const hasRefresh = isTerminal || deskPx(deskNames) + 36 <= deskRoom
    const tabNames = isTerminal ? (cellsFor(fullNames) > columns ? bareNames : fullNames) : deskNames
    const tabRows = isTerminal && cellsFor(tabNames) > columns ? 2 : 1
    lastSize = `${columns} columns, ${rows} rows, ${e.props.placement}, on ${e.surface}`

    // Measured in the app (2026-12-11, 39 columns): the pane's content is about 20 px wider than its columns say,
    // and 24 px less left a strip empty at the right; a little more than the columns still leaves a margin.
    const width = Math.floor(columns * COLUMN_PX + 4)
    // The terminal has no Svg element: it keeps the text alone.
    let colony = null
    let usageLine: UsagePart[] = []
    if (view === 'map' && e.surface !== 'terminal' && graph && graph.notes.length > 0) {
      const { Svg } = $.ui.resolve(e)
      const Client = e.surface === 'desktop' ? $.ui.resolve(e).Client : undefined
      // Rows left for the drawing once the lines above it have theirs.
      // Never taller than the pane, so nothing needs scrolling: the tabs take two rows, a problem line one more.
      // A narrow pane wraps the tabs onto a second line: about 8 px a letter and 34 more for each tab's padding and
      // gap, then the refresh button.
      // Measured in the app (2026-12-11): five tabs (Map, Tools, Look 0, Used, Log) took about 280 px, about 7 px a
      // letter and 26 a tab; the old 8 and 34 had them wrap at 39 columns when they did not, and the map lost two rows.
      const tabsPx = Object.values(tabNames).reduce((sum, one) => sum + one.length * 7 + 26, 0) + 34
      const wrapped = tabsPx > width + 24 ? 2 : 0
      await read($, usageTickAtom)
      const usage = await $.session.usage().catch(() => undefined)
      usageLine = usageParts(usage?.rateLimits ?? [], now, endedAt, isRunning)
      // Measured in the app (2026-12-11, 39 columns, 44 rows): about 50 px were left empty under the map, so it
      // gets part of that back (`MAP_SPARE_PX`); 40 and 20 made the pane scroll.
      const height = Math.max(160, (rows - (status?.problem ? 3 : 2) - wrapped) * ROW_PX - 8 + MAP_SPARE_PX)
      const steps = await read($, crabAtom)
      await read($, settledAtom)
      // Once the walk has ended, one more drawing with the crab at rest: if the app shows a drawing
      // again, its walk plays again, and a drawing at rest has none.
      const rest = settleAt(steps)
      if (!isStill && rest > now && rest !== settling) {
        settling = rest
        $.clock.after(rest - now + 150, () => void update($, settledAtom, k => k + 1))
      }
      // While the crab walks, the same drawing stays: each new one restarts the walk from a moment
      // ago and the crab steps back. What changed meanwhile shows when it stops.
      const activity = isRunning ? await read($, activityAtom) : 'thinking'
      const typing = await read($, typingAtom)
      await read($, waveAtom)
      const isReady = (await read($, readyAtom)) || now - wavedAt < WAVE_MS
      const together = startedAt ? togetherText(now - startedAt) : undefined
      // A clean-up starting or ending shows at once, also in the middle of a walk.
      const { cleanAt } = await read($, messAtom)
      const shape = `${width}x${height} ${isRunning} ${activity} ${cleanAt} ${usageLine.map(one => one.value + one.detail).join()} ${together}`
      const isWalking = !isStill && rest > now
      const map =
        isWalking && held?.until === rest && held.shape === shape
          ? held.source
          : draw(graph, {
            steps,
            used,
            trail,
            isRunning,
            activity,
            toolOut: isRunning ? toolOutAt(activity, now) : undefined,
            scratch: scratchAt(await read($, scratchAtom), now, isRunning),
            snack: snackOf(await read($, snackAtom), now, isRunning),
            mess: messOf(await read($, messAtom), now),
            usage: usageLine,
            mood: await moodNow($, now, isRunning),
            pal: (await palFirstOf($)) && palName,
            together,
            isStill,
            endedAt: endedAt || undefined,
            width,
            height,
            fresh: status ? freshness(status.items, status.commits, now) : undefined,
            changes: status?.commits.map(one => ({ subject: one.subject, age: ago(now - one.at) })),
            now,
            label: path => shortName(lay, path),
            title: name,
            notes: status?.notes,
            checkedAt: status?.checkedAt ?? '',
            toLookAt: status?.items.length,
            ask,
            typing: typing >= 0 && !isRunning ? typing / 6 : undefined,
            isReady,
          })
      held = isWalking ? { until: rest, shape, source: map } : undefined
      const tips = tipsOf(map)
      if (!sameLayer(tips, layer)) layer = tips
      colony = (
        <Box position="relative">
          {/* An image: it changes on every redraw, and a frame would flash each time. */}
          <Svg
            width={width}
            height={height}
            source={mapOf(map)}
            alt={`Note network: ${graph.notes.length} current notes, ${used.length} used`}
          />
          <Box position="absolute" top={0} left={0}>
            <Svg width={width} height={height} source={layer} alt="" isInteractive />
          </Box>
          {/* Over the funguy: a click area, five quick clicks and it scratches its brain. */}
          {mapCrab ? (
            <Box
              key="funguy-spot"
              position="absolute"
              top={Math.max(0, Math.min(Math.round(mapCrab.top / ROW_PX), Math.floor(height / ROW_PX) - Math.round(mapCrab.height / ROW_PX)))}
              left={Math.round(mapCrab.left / COLUMN_PX)}
            >
              {Client ? <Client key="funguy-map" module="./poke.tsx" width={Math.round(mapCrab.width / COLUMN_PX)} height={Math.round(mapCrab.height / ROW_PX)} /> : null}
            </Box>
          ) : null}
          {/* Over the pocket's big button: a press and your Myco-Brawn waves. */}
          {mapButton && Client ? (
            // Kept inside the drawing: rounded past its last row, the area would make the pane scroll.
            <Box key="pocket-spot" position="absolute" top={Math.min(Math.round(mapButton.top / ROW_PX), Math.floor(height / ROW_PX) - 1)} left={Math.round(mapButton.left / COLUMN_PX)}>
              <Client key="pocket-button" module="./wave.tsx" width={Math.max(1, Math.round(mapButton.width / COLUMN_PX))} height={Math.max(1, Math.round(mapButton.height / ROW_PX))} />
            </Box>
          ) : null}
          {/* Over the small buttons: click the right one for a snack; the left one cleans up. */}
          {Client
            ? ([['pocket-left', mapLeft], ['pocket-right', mapRight]] as const).map(([key, at]) =>
                at ? (
                  <Box key={`${key}-spot`} position="absolute" top={Math.min(Math.round(at.top / ROW_PX), Math.floor(height / ROW_PX) - 1)} left={Math.round(at.left / COLUMN_PX)}>
                    <Client key={key} module="./press.tsx" width={Math.max(1, Math.round(at.width / COLUMN_PX))} height={Math.max(1, Math.round(at.height / ROW_PX))} />
                  </Box>
                ) : null,
              )
            : null}
          {/* While the crab waits: a cell that hears the window coming back into focus. */}
          {Client && isReady && !isRunning ? <Client key="focus" module="./focus.tsx" width={1} height={1} /> : null}
        </Box>
      )
    }
    // The terminal draws no Svg: the same map in half-block characters, two pixels to a cell.
    if (view === 'map' && e.surface === 'terminal' && graph && graph.notes.length > 0) {
      const steps = await read($, crabAtom)
      await read($, tickAtom)
      // A terminal plays no animation: while the crab walks, the panel moves it a few times a second.
      if (!isStill && settleAt(steps) > now && !ticking) {
        ticking = true
        $.clock.after(TICK_MS, () => {
          ticking = false
          void update($, tickAtom, k => k + 1)
        })
      }
      // Rows for the map and the list under it: the tabs and the gap under them, the line above the map, and a
      // row or two the pane keeps at the bottom.
      const room = Math.max(6, rows - tabRows - 1 - 1 - 2 - (status?.problem ? 1 : 0))
      // About square: a cell is two pixels tall and one wide, so a little over twice as many columns as rows.
      const mapRows = Math.max(4, Math.min(room - 2, Math.round((columns - 3) / 2.3)))
      const mapCols = Math.max(12, Math.min(columns - 3, Math.round(mapRows * 2.3)))
      // Under the map, the notes of this turn (or the last) in the order first used, the latest at the bottom.
      const listRows = room - mapRows
      const turnNotes = trail.length ? trail : used.slice(0, listRows).map(one => one.path).reverse()
      const shown = turnNotes.slice(-Math.max(1, listRows - (turnNotes.length > listRows ? 1 : 0)))
      const earlier = turnNotes.length - shown.length
      const useOf = (path: string) => used.find(one => one.path === path)?.use ?? 'read'
      colony = (
        <Box flexDirection="column">
          <Text dimColor wrap="truncate-end">
            {status ? `${name} · ${status.notes} notes` : name}
            {ask ? ` · “${ask}”` : ''}
          </Text>
          {cells(graph, { used, steps, now, isStill, cols: mapCols, rows: mapRows }).map(row => (
            <Text wrap="truncate-end">
              {row.map(run => (
                <Text color={run.color} backgroundColor={run.backgroundColor}>
                  {run.text}
                </Text>
              ))}
            </Text>
          ))}
          {turnNotes.length === 0 ? <Text dimColor>No note used yet.</Text> : null}
          {earlier > 0 ? <Text dimColor>  … {earlier} earlier</Text> : null}
          {shown.map((path, k) => {
            const isLast = k === shown.length - 1
            return (
              <Text wrap="truncate-end">
                <Text dimColor>{String(earlier + k + 1).padStart(2)} </Text>
                <Text color={colorOfNote(graph, path)}>● </Text>
                <Text bold={isLast} dimColor={!isLast}>
                  {shortName(lay, path).split('/').pop()!.replace(/\.md$/, '')}
                </Text>
                <Text dimColor>  {useOf(path)}{isLast ? (isRunning ? ' · now' : ' · last') : ''}</Text>
              </Text>
            )
          })}
        </Box>
      )
    }
    const colorOf = (path: string) => {
      if (!graph) return undefined
      const area = graph.notes.find(note => note.path === path)?.area
      const areas = areasOf(graph)
      return (areas.find(one => one.name === area) ?? areas.find(one => one.name === 'other'))?.color ?? PALETTE[0]
    }
    const toLookAt = status?.items.length ?? 0
    const lines = view === 'look' ? warningRows(status?.items ?? []) : []
    const entries: Entry[] =
      view === 'used'
        ? used.map(one => {
            const about = graph?.notes.find(note => note.path === one.path)?.summary
            return {
              name: shortName(lay, one.path).replace(/\.md$/, ''),
              rel: one.path,
              color: colorOf(one.path) ?? PALETTE[0]!,
              pill: `${one.use === 'shell' ? 'in shell' : one.use}${one.count > 1 ? ` ×${one.count}` : ''}`,
              isEdited: one.use === 'edited',
              ask: one.why?.ask ?? '',
              why: one.why?.doing ?? about ?? '',
            }
          })
        : []
    // A page fits the pane, so a list never needs scrolling.
    const isDrawn = e.surface !== 'terminal'
    const room = Math.max(140, (rows - 5) * ROW_PX)
    // The terminal scrolls the list itself (overflowY): one page holds it all.
    const perPage = scrolls ? 100000 : Math.max(5, rows - 5)
    const inTens = <T,>(list: T[], size: number): T[][] =>
      Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))
    const usedBook = isDrawn ? usedPages(entries, room) : inTens(entries, scrolls ? perPage : Math.max(2, Math.floor(perPage / 3)))
    const lookBook = isDrawn ? lookPages(lines, room) : inTens(lines, perPage)
    const changes = (status?.commits ?? []).map(one => ({ subject: one.subject, age: ago(now - one.at) }))
    const saved = status ? freshness(status.items, status.commits, now) : undefined
    const changeWidth = Math.min(width, 720)
    // One row goes to the saved line above the list.
    const changeBook = isDrawn ? changePages(changes, changeWidth, room - ROW_PX) : inTens(changes, perPage)
    const book = view === 'used' ? usedBook : view === 'changes' ? changeBook : lookBook
    const pages = Math.max(1, book.length)
    const at = Math.min(page, pages - 1)
    const shownUsed = usedBook[at] ?? []
    const shownLook = lookBook[at] ?? []
    const shownChanges = changeBook[at] ?? []
    // A note's name is a link: a click shows the note in the app's file viewer, or the terminal's opener.
    const hrefOf = (rel: string) => `file://${encodeURI(`${lay.root}/${rel}`)}`
    const pathOf = (name: string) => graph?.notes.find(note => shortName(lay, note.path) === name || note.path === name)?.path
    // "plans/rye" with the folder faint and the note's own name bold, as the drawing writes it.
    const nameLink = (rel: string, name: string) => {
      const cutAt = name.lastIndexOf('/') + 1
      return (
        <Link href={hrefOf(rel)}>
          <Text color={SOFT}>{name.slice(0, cutAt)}</Text>
          <Text bold>{name.slice(cutAt)}</Text>
        </Link>
      )
    }
    // The desktop opens a file: link only from Markdown, and shows the raw address in place of link text that is
    // bold, so the text is plain. A long name is cut as the drawing would, keeping the name before the folder.
    const { Markdown } = $.ui.resolve(e)
    const escaped = (text: string) => text.replace(/[\\[\]]/g, ch => `\\${ch}`)
    const nameMarkdown = (rel: string, path: string, most: number) => {
      const cutAt = path.lastIndexOf('/') + 1
      let folder = path.slice(0, cutAt)
      let name = path.slice(cutAt)
      if (folder.length + name.length > most) folder = name.length >= most - 2 ? '' : cut(folder, most - name.length)
      name = cut(name, Math.max(4, most - folder.length))
      return `[${escaped(folder + name)}](${hrefOf(rel)})`
    }
    let history = null
    // How tall what a tab shows already is, in pane pixels, so the big crab only takes room that is left over.
    let taken = 0
    if (view === 'changes' && e.surface !== 'terminal' && shownChanges.length > 0) {
      const { Svg } = $.ui.resolve(e)
      const sheet = drawChanges(shownChanges, changeWidth, isStill)
      taken += sheet.height
      history = (
        <Svg
          width={changeWidth}
          height={sheet.height}
          source={sheet.source}
          alt={shownChanges.map(one => `${one.age} ${one.subject}`).join('; ')}
          isInteractive
        />
      )
    }
    let table = null
    if (e.surface !== 'terminal' && (view === 'used' ? shownUsed.length : view === 'look' ? shownLook.length : 0) > 0) {
      const { Svg } = $.ui.resolve(e)
      // A table much wider than this puts its two columns too far apart.
      const tableWidth = Math.min(width, 720)
      const sheet =
        view === 'used'
          ? drawUsed(shownUsed, tableWidth, isStill, true)
          : drawLook(shownLook, tableWidth, isStill, row => row.kind === 'item' && pathOf(row.name) !== undefined)
      taken += sheet.height
      // Each note's name is left out of the drawing and laid on it as a real link, on the drawing's own cell grid.
      const spots = (sheet.spots ?? []).map(spot => {
        const rel = view === 'used' ? shownUsed[spot.index]?.rel : pathOf(spot.name)
        return rel ? (
          <Box
            key={`name-${spot.index}`}
            position="absolute"
            top={spot.top / ROW_PX}
            left={spot.left / COLUMN_PX}
            width={Math.max(4, Math.floor(spot.width / COLUMN_PX))}
          >
            <Markdown key={`link-${spot.index}`} text={nameMarkdown(rel, spot.name, Math.floor(spot.width / 7.9))} />
          </Box>
        ) : null
      })
      table = (
        <Box key="table" flexDirection="column">
        <Svg
          width={tableWidth}
          height={sheet.height}
          source={sheet.source}
          alt={
            view === 'used'
              ? shownUsed.map(one => `${one.name} (${one.pill}) ${one.ask}`).join('; ')
              : shownLook.map(one => `${one.name} ${one.detail}`).join('; ')
          }
          isInteractive
        />
        {spots}
        </Box>
      )
    }
    // Added after anything already typed; nothing is sent.
    const offer = async (text: string) => {
      const filled = await $.prompt.fill({ text, mode: 'append' })
      if (filled.isFilled) await $.ui.toast('Added to your message box. Read it, then send.')
      else {
        await $.ui.copy({ text })
        await $.ui.toast('The message box could not be filled, so the request was copied instead.')
      }
    }
    const offerChore = async (chore: (typeof CHORES)[number]) => {
      const text = chore.request(root)
      await update($, choreAtom, one => ({ ...one, offered: chore.key, text }))
      await offer(text)
    }
    // While Claude works on a chore from Tools: a running bar (a spinner in the terminal) on every tab.
    const chore = await read($, choreAtom)
    const working = isRunning ? CHORES.find(one => one.key === chore.running) : undefined
    const { Progress } = $.ui.resolve(e)
    const spinner = working ? <Progress key="chore" label={`${working.label}: Claude is working on it`} /> : null
    if (spinner) taken += ROW_PX + 8
    let upkeep = null
    let linked = null
    if (view === 'links' && e.surface !== 'terminal') {
      const { Svg } = $.ui.resolve(e)
      const headed = (text: string) => <Svg width={200} height={14} source={drawHeading(text, 200).source} alt={text} />
      upkeep = headed('MAINTENANCE')
      linked = headed('NOTES MAP')
    }
    // The Tools tab's height besides its tiles, in pane pixels: tabs, strips, your Myco-Brawn's name (one or two lines and
    // its Edit), the headings and the map's lines, which wrap on a narrow pane.
    const palSheet = view === 'links' && canSpell(palName) ? drawPalName(palName, Math.min(width, 720)) : undefined
    const isPalStacked = !palSheet || palSheet.width + 7 * COLUMN_PX > Math.min(width, 720)
    const toolsBody = 2 * 30 + 2 * 14 + ROW_PX + (palSheet?.height ?? ROW_PX) + (isPalStacked ? 30 : 0) + ROW_PX + (mapUrl ? (width < 360 ? 6 : 4) * ROW_PX : 50)
    const toolsFixed = 40 + (status?.problem ? ROW_PX : 0) + 30 + toolsBody + (working ? ROW_PX + 8 : 0)
    const tiles = tilesFor(width, rows * ROW_PX - toolsFixed)
    // Tools on a drawing surface: picture cards, the funguy in the pose of each chore, its name and what it does.
    let cards = null
    if (view === 'links' && e.surface !== 'terminal' && isNewEngine) {
      const { Svg } = $.ui.resolve(e)
      const perRow = tiles.perRow
      // Box widths count cells, not pixels: each tile takes its share of the row as a percentage.
      const share = `${Math.floor(100 / perRow)}%`
      const rowsOf = CHORES.reduce<(typeof CHORES)[number][][]>((all, chore, k) => {
        if (k % perRow === 0) all.push([])
        all[all.length - 1]!.push(chore)
        return all
      }, [])
      // Each tile idles on its own clock, a few seconds apart, so one blinks or waves while the others rest.
      // Timed from now, so a redraw carries on where it was instead of starting over.
      const iconClock = (k: number): Clock | undefined =>
        isStill ? undefined : (seconds, offset = 0) => `begin="-${((now / 1000 + offset + k * 2.9) % seconds).toFixed(2)}s" dur="${seconds}s" repeatCount="indefinite"`
      // No wider than the sponge strip, so on a wide pane the tiles sit together under it.
      cards = (
        <Box flexDirection="column" gap={1} width={Math.floor(Math.min(width, 720) / COLUMN_PX)}>
          {rowsOf.map((row, r) => (
            <Box key={`chores-${r}`} flexDirection="row" gap={1}>
              {row.map(chore => {
                const icon = drawIcon(CHORE_POSE[chore.key] ?? 'idle', tiles.u, iconClock(CHORES.indexOf(chore)))
                return (
                  <Box key={`tile-${chore.key}`} width={share} flexGrow={1} flexShrink={1} flexDirection="column" alignItems="stretch">
                    <Button key={chore.key} label={chore.label} onPress={() => offerChore(chore)}>
                      <Box flexDirection="column" alignItems="center">
                        <Svg width={(ICON_W / 2) * tiles.u} height={icon.height} source={icon.source} alt="" />
                        <Text bold wrap="truncate-end">{chore.label}</Text>
                      </Box>
                    </Button>
                  </Box>
                )
              })}
            </Box>
          ))}
        </Box>
      )
    }
    // Your Myco-Brawn's name above the chores: drawn in the panel's pixel letters, "Edit" opens a field to rename it.
    let palCard = null
    if (view === 'links') {
      const isNaming = await read($, namingAtom)
      await read($, palAtom)
      await read($, pronounAtom)
      await palFirstOf($)
      let drawn = null
      if (palSheet && e.surface !== 'terminal' && isNewEngine) {
        const { Svg } = $.ui.resolve(e)
        drawn = <Svg width={palSheet.width} height={palSheet.height} source={palSheet.source} alt={palName} />
      }
      palCard = (
        <Box flexDirection="column" marginBottom={1}>
          <Text dimColor>Your Myco-Brawn</Text>
          {isNaming ? (
            <Box flexDirection="column" gap={1}>
              <Box width={Math.floor(Math.min(width, 720) / COLUMN_PX)}>
                <Input
                  key="pal-name"
                  placeholder={PAL}
                  value={palName === PAL ? '' : palName}
                  submitLabel="↵"
                  autoFocus
                  onInput={value => {
                    palDraft = value
                  }}
                  onSubmit={async value => {
                    await namePal($, value)
                    await update($, namingAtom, () => false)
                  }}
                />
              </Box>
              <Box gap={1} flexWrap="wrap" alignItems="center">
                <Text dimColor>Goes by</Text>
                {Object.keys(PRONOUNS).map(one => (
                  <Button key={`pal-${one}`} plain={one !== palPronoun ? true : undefined} label={one} onPress={() => pronounPal($, one)} />
                ))}
              </Box>
              <Box gap={1}>
                <Button
                  key="pal-save"
                  label="Save"
                  onPress={async () => {
                    await namePal($, palDraft)
                    await update($, namingAtom, () => false)
                  }}
                />
                <Button key="pal-cancel" plain label="Cancel" onPress={() => update($, namingAtom, () => false)} />
              </Box>
            </Box>
          ) : (
            <Box gap={isPalStacked ? 0 : 2} flexDirection={isPalStacked ? 'column' : 'row'} alignItems={isPalStacked ? 'flex-start' : 'center'}>
              {drawn ?? <Text bold>{palName}</Text>}
              <Button key="pal-edit" plain label="Edit" onPress={async () => {
                palDraft = palName === PAL ? '' : palName
                await update($, namingAtom, () => true)
              }} />
            </Box>
          )}
        </Box>
      )
    }
    // The Tools tab is the app's own controls: a strip of sponge above and below them.
    let strip = null
    if (view === 'links' && e.surface !== 'terminal') {
      const { Svg } = $.ui.resolve(e)
      const stripWidth = Math.min(width, 720)
      const sheet = drawStrip(stripWidth)
      strip = <Svg width={stripWidth} height={sheet.height} source={sheet.source} alt="" />
    }
    // In the room left under a tab: the crab, bigger, in a pose of that tab, in the colors it has soaked up from the notes.
    let buddy = null
    if (e.surface !== 'terminal' && view !== 'map') {
      const { Svg } = $.ui.resolve(e)
      // The tabs and their gap, a problem line, and a little to spare so nothing needs scrolling.
      taken += 40 + (status?.problem ? ROW_PX : 0) + 30
      if (view === 'used' && used.length === 0) taken += ROW_PX
      if (view === 'look' && lines.length === 0) taken += ROW_PX
      if (view === 'changes') taken += (saved ? ROW_PX : 0) + (changes.length === 0 ? ROW_PX : 0)
      if (view !== 'links' && (pages > 1 || (view === 'look' && toLookAt > 0))) taken += 40
      // Tools: two strips, two headings, a row per upkeep button, and the map's lines.
      if (view === 'links') {
        taken += toolsBody + (isNewEngine ? Math.ceil(CHORES.length / tiles.perRow) * tiles.rowPx : CHORES.length * 30)
      }
      const steps = await read($, crabAtom)
      await read($, settledAtom)
      const timeline = graph ? crabTimeline(graph, steps, now) : [{ t: 0, landed: [] }]
      // One more drawing once the last splotch is on: the drawing at rest, and in still mode the colors themselves.
      const last = timeline[timeline.length - 1]!.t
      if (last > 0 && now + last !== buddySettle) {
        buddySettle = now + last
        $.clock.after(last + 150, () => void update($, settledAtom, k => k + 1))
      }
      // While Claude works, the pose of what it is doing, thinking included; at rest the tab's own pose.
      const activity = isRunning ? await read($, activityAtom) : 'thinking'
      const pose = isRunning
        ? WORKING[activity]
        : view === 'changes'
          ? 'changes'
          : view
      // A scratch under the cap is done in the plain pose, its right arm free.
      const scratch = scratchAt(await read($, scratchAtom), now, isRunning)
      const Client = e.surface === 'desktop' ? $.ui.resolve(e).Client : undefined
      // Tools: your Myco-Brawn in its pocket, as on the map, as big as the room left takes; a press on the pocket's
      // button waves, a click on the pal pokes it (and in the demo, shows the next animation).
      const room = rows * ROW_PX - taken
      // The Tools estimate above is cautious (spare rows so nothing scrolls); measured in the app (2026-12-11) about
      // 140 px were left unused under the pocket, so it gets most of that back.
      const pocketRoom = room + (view === 'links' ? 110 : 0)
      const pocketWidth = Math.min(width, 720)
      if (view === 'links' && graph && pocketRoom >= 160) {
        await read($, waveAtom)
        const typing = await read($, typingAtom)
        const isReady = (await read($, readyAtom)) || now - wavedAt < WAVE_MS
        const home = drawPocket(graph, {
          steps, used: [], trail: [], isRunning, activity: isRunning ? activity : undefined,
          toolOut: isRunning ? toolOutAt(activity, now) : undefined, scratch, isStill, width: pocketWidth, height: pocketRoom, now,
          snack: snackOf(await read($, snackAtom), now, isRunning), mess: messOf(await read($, messAtom), now),
          label: path => path, title: '', notes: undefined, checkedAt: '', toLookAt: undefined, ask: '',
          typing: typing >= 0 && !isRunning ? typing / 6 : undefined, isReady, mood: await moodNow($, now, isRunning),
        })
        const spot = (b: { x: number; y: number; w: number; h: number }) => ({
          top: Math.max(0, Math.min(Math.round(b.y / ROW_PX), Math.floor(home.height / ROW_PX) - 1)), left: Math.round(b.x / COLUMN_PX),
          width: Math.max(1, Math.round(b.w / COLUMN_PX)), height: Math.max(1, Math.min(Math.round(b.h / ROW_PX), Math.floor(home.height / ROW_PX))),
        })
        const crabSpot = home.crab ? spot(home.crab) : undefined
        const buttonSpot = home.button ? spot(home.button) : undefined
        buddy = (
          <Box position="relative">
            <Svg width={pocketWidth} height={home.height} source={home.source} alt={`${palName} in its pocket`} />
            {Client && crabSpot ? (
              <Box key="pocket-pal" position="absolute" top={crabSpot.top} left={crabSpot.left}>
                <Client key="funguy" module="./poke.tsx" width={crabSpot.width} height={crabSpot.height} />
              </Box>
            ) : null}
            {Client && buttonSpot ? (
              <Box key="pocket-press" position="absolute" top={buttonSpot.top} left={buttonSpot.left}>
                <Client key="pocket-button" module="./wave.tsx" width={buttonSpot.width} height={buttonSpot.height} />
              </Box>
            ) : null}
            {Client
              ? ([['pocket-left', home.left], ['pocket-right', home.right]] as const).map(([key, at]) => {
                  const where = at ? spot(at) : undefined
                  return where ? (
                    <Box key={`${key}-press`} position="absolute" top={where.top} left={where.left}>
                      <Client key={key} module="./press.tsx" width={where.width} height={where.height} />
                    </Box>
                  ) : null
                })
              : null}
          </Box>
        )
      }
      const sheet = buddy ? undefined : drawBuddy(scratch !== undefined ? 'idle' : pose, timeline, Math.min(width, 720), Math.min(360, room), isStill, isRunning ? activity : 'calm', isRunning ? toolOutAt(activity, now) : undefined, scratch)
      if (sheet)
        buddy = (
          <Box position="relative">
            <Svg width={Math.min(width, 720)} height={sheet.height} source={sheet.source} alt="" />
            {Client ? (
              <Box position="absolute" top={0} left={0} width="100%" height="100%">
                <Client key="funguy" module="./poke.tsx" width="100%" height="100%" />
              </Box>
            ) : null}
          </Box>
        )
    }
    const show = (next: 'map' | 'used' | 'look' | 'changes' | 'links') => async () => {
      await back($)
      await update($, pageAtom, () => 0)
      await update($, viewAtom, () => next)
    }
    const tab = (key: 'map' | 'used' | 'look' | 'changes' | 'links', label: string) => (
      <Button key={key} label={label} variant={view === key ? 'primary' : 'secondary'} onPress={show(key)} />
    )

    return (
      <Box flexDirection="column">
        <Box gap={1} marginBottom={1} flexWrap="wrap">
          {tab('map', tabNames.map)}
          {tab('links', tabNames.links)}
          {tab('look', tabNames.look)}
          {tab('used', tabNames.used)}
          {tab('changes', tabNames.changes)}
          {hasRefresh ? <Button key="refresh" plain dimColor label="↻" onPress={async () => (await back($), refresh($))} /> : null}
        </Box>
        {status?.problem ? <Text color="warning">{status.problem}</Text> : null}
        {spinner}

        {view === 'map' && colony}
        {view === 'map' && colony === null && (
          <Text dimColor>{status ? `${name} · ${status.notes} notes` : 'Checking the notes…'}</Text>
        )}

        {view === 'used' && used.length === 0 && <Text dimColor>No note used yet.</Text>}
        {table}
        {view === 'used' && !isDrawn && (
          <Box {...(scrolls ? { overflowY: 'scroll' as const } : {})} flexDirection="column">
          {shownUsed.map(one => (
            <Box flexDirection="column">
              <Text wrap="truncate-end">
                <Text color={one.color}>● </Text>
                {one.rel ? nameLink(one.rel, one.name) : <Text bold>{one.name}</Text>}
                <Text dimColor>  {one.pill}</Text>
              </Text>
              {one.ask ? <Text wrap="truncate-end" dimColor>  asked: {one.ask}</Text> : null}
              {one.why ? <Text wrap="truncate-end" dimColor>  why: {one.why}</Text> : null}
            </Box>
          ))}
          </Box>
        )}

        {view === 'look' && status && lines.length === 0 && <Text color="success">All clear.</Text>}
        {view === 'look' && !isDrawn && (
          <Box {...(scrolls ? { overflowY: 'scroll' as const } : {})} flexDirection="column">
          {shownLook.map(line =>
            line.kind === 'head' ? (
              <Text bold color={COLORS[line.group]}>
                {line.name} · {line.detail}
              </Text>
            ) : (
              <Text wrap="truncate-end">
                <Text color={COLORS[line.group]}>▍ </Text>
                {pathOf(line.name) ? nameLink(pathOf(line.name)!, line.name) : line.name}
                <Text dimColor>  {line.detail}</Text>
              </Text>
            ),
          )}
          </Box>
        )}

        {view === 'changes' && saved && (
          <Text bold color={saved.isStale ? '#ffb454' : '#a6ec6c'}>
            {saved.text}
          </Text>
        )}
        {view === 'changes' && status && changes.length === 0 && <Text dimColor>No commit yet.</Text>}
        {view === 'changes' && history}
        {view === 'changes' && !isDrawn && (
          <Box {...(scrolls ? { overflowY: 'scroll' as const } : {})} flexDirection="column">
          {shownChanges.map(one => (
            <Text wrap="truncate-end">
              <Text dimColor>{one.age} </Text>
              {one.subject}
            </Text>
          ))}
          </Box>
        )}

        {strip}
        {view === 'links' && (
          <Box flexDirection="column" marginY={1}>
            {palCard}
            {upkeep ?? <Text bold>Maintenance</Text>}
            {cards ?? (
              CHORES.map(chore => (
                <Box gap={1}>
                  <Button key={chore.key} label={chore.label} onPress={() => offerChore(chore)} />
                  <Text dimColor wrap="truncate-end">
                    {chore.about}
                  </Text>
                </Box>
              ))
            )}
          </Box>
        )}
        {view === 'links' && (linked ?? <Text bold>Notes map</Text>)}
        {view === 'links' && mapUrl !== '' && (
          <Box flexDirection="column">
            <Box gap={2}>
              <Link href={mapUrl} label="Open the map" />
              {mapUrl.endsWith('index.html') && (
                <Link href={mapUrl.replace(/index\.html$/, 'graph.html')} label="Open the mycelium view" />
              )}
            </Box>
            <Text dimColor wrap="truncate-middle">
              {mapUrl}
            </Text>
            <Box gap={1}>
              <Button key="copy" label="Copy address" onPress={() => $.ui.copy({ text: mapUrl })} />
              <Button key="change" plain label="Change" onPress={() => update($, editingAtom, () => true)} />
            </Box>
            {e.surface !== 'terminal' && !mapUrl.startsWith('https:') && (
              <Text color="warning">Only an https address can be clicked here; copy this one instead.</Text>
            )}
          </Box>
        )}
        {view === 'links' && mapUrl === '' && (
          <Box flexDirection="column">
            <Text>No map address.</Text>
            <Button key="change" label="Add one" onPress={() => update($, editingAtom, () => true)} />
          </Box>
        )}
        {strip}

        {(view === 'used' || view === 'look' || view === 'changes') && (pages > 1 || (view === 'look' && toLookAt > 0)) && (
          <Box gap={1} marginTop={1}>
            {pages > 1 && (
              <Button key="prev" plain label="‹ Back" onPress={() => update($, pageAtom, () => Math.max(0, at - 1))} />
            )}
            {pages > 1 && (
              <Text dimColor>
                {at + 1} of {pages}
              </Text>
            )}
            {pages > 1 && (
              <Button key="next" plain label="More ›" onPress={() => update($, pageAtom, () => Math.min(pages - 1, at + 1))} />
            )}
            {view === 'look' && toLookAt > 0 && (
              <Button
                key="fix"
                label="Fix these…"
                onPress={async () => {
                  await offer(fixRequest(status!.items, root))
                }}
              />
            )}
          </Box>
        )}
        {buddy}
      </Box>
    )
  })
}
