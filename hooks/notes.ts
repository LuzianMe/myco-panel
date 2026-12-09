// Pure logic: no engine calls, so it is easy to test.
import type { Commit, Group, Item, Use, Used, Why } from '../types'

export type Layout = { root: string; notes: string; skip: string[]; history: string[] }

export function normalize(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}

export function absolute(path: string, base: string, home: string): string {
  if (path === '~' || path.startsWith('~/')) return normalize(home + path.slice(1))
  return normalize(path.startsWith('/') ? path : `${base}/${path}`)
}

/** .myco-notes.conf is parsed, never executed (FORMAT 3.2). */
export function layout(root: string, conf: string): Layout {
  const values: Record<string, string> = {}
  for (const line of conf.split('\n')) {
    const hit = /^\s*([A-Z_]+)=(?:"([^"]*)"|([^\s#]*))/.exec(line)
    if (hit) values[hit[1]!] = hit[2] ?? hit[3] ?? ''
  }
  const myco = values.MYCO_DIR ?? ''
  const notes = values.NOTES_DIR || myco || 'notes'
  const skip = [
    values.TOOLS_DIR || (myco ? `${myco}/tools` : 'tools'),
    values.DOCS_DIR || (myco ? `${myco}/docs` : 'docs'),
    values.MAP_DIR || (myco ? `${myco}/map` : 'notes-map'),
  ]
  const history = [...(values.HISTORY_DIRS ?? 'logs archive').split(/\s+/), 'inbox', 'imported', 'reviews', 'sources']
  return { root, notes, skip, history: history.filter(Boolean).map(dir => `${notes}/${dir}`) }
}

/** The note's path inside the repository, or undefined when the file is not a note. */
export function noteOf(lay: Layout, file: string): string | undefined {
  if (!file.startsWith(lay.root + '/') || !file.endsWith('.md')) return undefined
  const rel = file.slice(lay.root.length + 1)
  if (rel === 'AGENTS.md') return rel
  if (!rel.startsWith(lay.notes + '/')) return undefined
  return lay.skip.some(dir => rel.startsWith(dir + '/')) ? undefined : rel
}

export function shortName(lay: Layout, rel: string): string {
  return rel.startsWith(lay.notes + '/') ? rel.slice(lay.notes.length + 1) : rel
}

/** Best effort: the .md paths a shell command names that point at notes. */
export function notesInCommand(lay: Layout, command: string, cwd: string, home: string): string[] {
  // A command run on another machine names that machine's files.
  if (/^\s*(ssh|scp)\s/.test(command)) return []
  const words = command.match(/[A-Za-z0-9_~./-]+\.md\b/g) ?? []
  const aboutRepo =
    cwd === lay.root ||
    cwd.startsWith(lay.root + '/') ||
    command.includes(lay.root) ||
    command.includes('~' + lay.root.slice(home.length)) ||
    command.includes(lay.notes + '/')
  const bases = aboutRepo ? [cwd, lay.root, `${lay.root}/${lay.notes}`] : [cwd]
  const found = new Set<string>()
  for (const word of words) {
    // Relative words are tried against each base; the first that lands in the
    // notes wins. Under the repository root only a path with a folder, or
    // AGENTS.md, counts: a bare name is taken to be in the notes folder.
    for (const base of bases) {
      if (base === lay.root && !word.includes('/') && word !== 'AGENTS.md' && !word.startsWith('~')) continue
      const rel = noteOf(lay, absolute(word, base, home))
      if (rel !== undefined) {
        found.add(rel)
        break
      }
    }
  }
  return [...found]
}

const RANK: Record<Use, number> = { edited: 3, read: 2, searched: 1, shell: 0 }

/** Newest first; a note keeps the strongest thing done to it. */
export function addUse(list: Used[], path: string, use: Use, at?: number, why?: Why): Used[] {
  const old = list.find(one => one.path === path)
  const next: Used = {
    path,
    use: old && RANK[old.use] > RANK[use] ? old.use : use,
    count: (old?.count ?? 0) + 1,
    ...(at === undefined ? {} : { at }),
  }
  // The latest reason wins; a use that gives none keeps the one from the same request.
  const kept = old?.why?.ask === why?.ask ? old?.why?.doing : undefined
  const doing = why?.doing || kept
  const reason: Why = { ...(why?.ask ? { ask: why.ask } : {}), ...(doing ? { doing } : {}) }
  if (reason.ask || reason.doing) next.why = reason
  else if (old?.why) next.why = old.why
  return [next, ...list.filter(one => one.path !== path)].slice(0, 200)
}

function groupOf(message: string): Group {
  if (message.startsWith('secret-looking')) return 'secrets'
  if (message.includes('sync-log')) return 'sync'
  if (message.startsWith('follow-up date')) return 'followups'
  if (/^(review date|valid_until|last confirmed)/.test(message)) return 'reviews'
  if (/missing (note|file|source)/.test(message)) return 'missing'
  return 'other'
}

/** ERROR and WARN lines of notes-lint. Undefined when it did not finish. */
export function parseLint(lay: Layout, stdout: string): { items: Item[]; notes: number } | undefined {
  const done = /^notes-lint: (\d+) notes,/m.exec(stdout)
  if (!done) return undefined
  const items: Item[] = []
  for (const line of stdout.split('\n')) {
    const hit = /^(ERROR|WARN)\s+(.+?):(\d+) (.*)$/.exec(line)
    if (!hit) continue
    const [, , file, row, message] = hit
    const group = groupOf(message!)
    // A secret finding is shown by place alone.
    const what = group === 'secrets' ? 'secret-looking string' : message!
    items.push({ group, text: `${shortName(lay, file!)}:${row} ${what}` })
  }
  return { items, notes: Number(done[1]) }
}

/** Inbox entries without a "moved to" line (FORMAT 6.5). */
export function unsorted(text: string): string[] {
  return text
    .split(/^## /m)
    .slice(1)
    .filter(entry => !/^\s*(→|->) moved to /m.test(entry))
    .map(entry => entry.split('\n')[0]!.trim())
}

/** The first line the person typed, without the harness's tagged blocks. */
export function askOf(text: string): string {
  // Pasted text is the request when nothing was typed around it: keep what is inside its tags.
  const unwrapped = text.replace(/<\/?pasted_content\b[^>]*>/g, '\n')
  // Other tags (reminders, attachments) are not what was asked; a closing tag may repeat attributes.
  const typed = unwrapped.replace(/<([a-z_-]+)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/g, ' ').replace(/\[Image[^\]]*\]/g, ' ')
  const first = typed.split('\n').map(line => line.trim()).find(Boolean) ?? ''
  const line = first.replace(/\s+/g, ' ')
  return line.length > 160 ? `${line.slice(0, 159)}…` : line
}

/** `git status --porcelain -z`: the changed paths. */
export function changedPaths(stdout: string): string[] {
  const parts = stdout.split('\0')
  const paths: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    if (part.length < 4) continue
    paths.push(part.slice(3))
    // A rename or copy is followed by the old name.
    if (/^.?[RC]/.test(part.slice(0, 2))) i++
  }
  return paths
}

/** `git log --format=%ct%x1f%s`: when and what. */
export function commitsOf(stdout: string): Commit[] {
  return stdout.split('\n').flatMap(line => {
    const [seconds, subject] = line.split('\x1f')
    return subject && Number(seconds) > 0 ? [{ at: Number(seconds) * 1000, subject }] : []
  })
}

export function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

/** Whether the notes are saved: what is uncommitted, else how old the last commit is. */
export function freshness(items: Item[], commits: Commit[], now: number): { text: string; isStale: boolean } | undefined {
  const open = items.filter(item => item.group === 'uncommitted').length
  if (open > 0) {
    const noLine = items.some(item => item.group === 'sync')
    return { text: `${open} not committed${noLine ? ' · no sync line' : ''}`, isStale: true }
  }
  if (!commits[0]) return undefined
  const age = ago(now - commits[0].at)
  return { text: age === 'now' ? 'committed just now' : `committed ${age} ago`, isStale: false }
}

const SEARCH = /(?:tools\/search|notes_search\.py)(?![\w.-])([^|;&>\n]*)/

/** The notes the kit's search listed first, and what was searched for. */
export function searchHits(command: string, stdout: string, most = 3): { query: string; paths: string[] } | undefined {
  const call = SEARCH.exec(command)
  if (!call || /^\s*(ssh|scp)\s/.test(command)) return undefined
  const paths = [...stdout.matchAll(/^- `([^`]+\.md)` \[/gm)].map(hit => hit[1]!).slice(0, most)
  if (paths.length === 0) return undefined
  const query = call[1]!
    .replace(/--(root|limit|lines)(\s+|=)\S+/g, ' ')
    .replace(/--[\w-]+/g, ' ')
    .replace(/\b2\s*$/, ' ')
    .replace(/["']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return { query, paths }
}

/** The request the button puts in the message box; the person reads it and sends it. */
export function fixRequest(items: Item[], root: string): string {
  const counts = LABELS.flatMap(([group, label]) => {
    const n = items.filter(item => item.group === group).length
    return n > 0 ? [`${label.toLowerCase()} ${n}`] : []
  })
  return `Go through what needs attention in my notes at ${root} (${counts.join(', ')}). Run notes-lint and git status, check each item, propose the changes as a numbered list, and wait for my yes before editing anything.`
}

export type Chore = { key: string; label: string; about: string; request: (root: string) => string }

/** The upkeep of any Myco Notes repository: each is a request for the person to read and send. */
export const CHORES: Chore[] = [
  {
    key: 'update',
    label: 'Update notes',
    about: 'record this session and commit',
    request: root => `Update my notes at ${root} with what changed this session: check the live state, update the notes concerned, add the sync-log line and commit.`,
  },
  {
    key: 'review',
    label: 'Review',
    about: 'recent changes, fixes by number',
    request: root => `Review the notes at ${root}: those changed since the last review and the notes linked to them. List the fixes by number and wait for my yes before changing any note.`,
  },
  {
    key: 'audit',
    label: 'Audit',
    about: 'everything, against the live systems',
    request: root => `Audit my notes at ${root}: read them thoroughly and check them against the live systems. Propose the changes as a numbered list and wait for my yes before editing anything.`,
  },
  {
    key: 'inbox',
    label: 'Sort inbox',
    about: 'file the quick notes',
    request: root => `Sort the inbox of my notes at ${root}: for each quick note, propose where it belongs, and wait for my yes before moving anything.`,
  },
  {
    key: 'health',
    label: 'Health check',
    about: 'the notes repository itself',
    request: root => `Run a health check of the notes repository at ${root} (doctor, notes-lint, git status) and report what you find. Change nothing without my yes.`,
  },
  {
    key: 'wrap',
    label: 'Wrap up',
    about: 'save, note what is pending, commit',
    request: root => `Wrap up this session for my notes at ${root}: save anything not yet recorded, write what is not done under pending, add the sync-log line and commit.`,
  },
]

export function gitItems(lay: Layout, changed: string[]): Item[] {
  const notes = changed.filter(path => noteOf(lay, `${lay.root}/${path}`) !== undefined)
  const items: Item[] = notes.map(path => ({ group: 'uncommitted', text: shortName(lay, path) }))
  const tracker = `${lay.notes}/sync-tracker.md`
  if (notes.length > 0 && !notes.includes(tracker)) {
    items.unshift({ group: 'sync', text: 'notes changed, no new sync-log line yet' })
  }
  return items
}

export const LABELS: [Group, string][] = [
  ['secrets', 'Possible secrets'],
  ['sync', 'Sync log'],
  ['uncommitted', 'Not committed'],
  ['followups', 'Follow-ups passed'],
  ['reviews', 'Reviews due'],
  ['missing', 'Missing references'],
  ['inbox', 'Inbox to sort'],
  ['other', 'Other warnings'],
]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? '?'} ${Number(iso.slice(8, 10))}`

export const COLORS: Record<Group, string> = {
  secrets: '#ff5d6c',
  sync: '#ffb454',
  uncommitted: '#ffb454',
  followups: '#e8a15a',
  reviews: '#e8df7a',
  missing: '#ff6f86',
  inbox: '#5ec8ff',
  other: '#c79bff',
}

/** What a warning says without the advice the lint repeats on every line. */
function gist(message: string): string {
  const due = /^(?:follow-up date|review date|valid_until) (\d{4}-\d{2}-\d{2})/.exec(message)
  if (due) return `due ${day(due[1]!)}`
  const missing = /missing (?:note|file|source|note or file) (.+)$/.exec(message)
  if (missing) return `→ ${missing[1]!.replace(/`/g, '')}`
  const summary = /^summary is (\d+) characters \(limit (\d+)\)/.exec(message)
  if (summary) return `summary too long (${summary[1]}/${summary[2]})`
  return message.split(/[:;(]/)[0]!.trim()
}

export type Row = { kind: 'head' | 'item'; group: Group; name: string; detail: string }

/** The warnings as short rows: a heading per group, then one row per note. */
export function rows(items: Item[]): Row[] {
  const out: Row[] = []
  for (const [group, label] of LABELS) {
    const mine = items.filter(item => item.group === group)
    if (mine.length === 0) continue
    out.push({ kind: 'head', group, name: label, detail: String(mine.length) })
    const byNote = new Map<string, string[]>()
    for (const item of mine) {
      const hit = /^(\S+\.md):\d+ (.*)$/.exec(item.text)
      const name = hit ? hit[1]!.replace(/\.md$/, '') : item.text
      const said = byNote.get(name) ?? []
      if (hit) said.push(gist(hit[2]!))
      byNote.set(name, said)
    }
    for (const [name, said] of byNote) {
      // The same date three times reads as "due Dec 1 ×3".
      const counts = new Map<string, number>()
      for (const one of said) counts.set(one, (counts.get(one) ?? 0) + 1)
      const detail = [...counts].map(([one, k]) => (k > 1 ? `${one} ×${k}` : one)).join(', ')
      out.push({ kind: 'item', group, name, detail })
    }
  }
  return out
}

/** True from Claude Code 2.1.337: picture buttons and a Box that scrolls. Older engines refuse them and draw nothing. */
export function isAtLeast(version: string, want: string): boolean {
  const a = version.split(/[.-]/).slice(0, 3).map(Number)
  const b = want.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i]!
  return true
}
