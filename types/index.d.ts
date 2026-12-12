export type Use = 'edited' | 'read' | 'searched' | 'shell'
/** What the person asked, and the step Claude described, when a note was used. */
export type Why = { ask?: string; doing?: string }
export type Used = { path: string; use: Use; count: number; at?: number; why?: Why }
export type GraphNote = { path: string; area: string; degree: number; summary?: string }
export type Graph = { notes: GraphNote[]; links: [number, number][] }
export type Group = 'secrets' | 'sync' | 'uncommitted' | 'followups' | 'reviews' | 'missing' | 'inbox' | 'other'
export type Item = { group: Group; text: string }
export type Commit = { at: number; subject: string }
export type Status = { items: Item[]; notes: number; checkedAt: string; problem: string; commits: Commit[] }

declare module 'claude-code' {
  interface PluginState {
    'myco-panel': {
      root: Shaped<string>
      used: Shaped<Used[]>
      status: Shaped<Status | null>
      graph: Shaped<Graph | null>
      trail: Shaped<string[]>
      isRunning: Shaped<boolean>
      endedAt: Shaped<number>
      /** A Tools chore put in the message box (`offered`), and the one Claude is working on now (`running`). */
      chore: Shaped<{ offered: string; text: string; running: string }>
      view: Shaped<'map' | 'used' | 'look' | 'changes' | 'links'>
      page: Shaped<number>
      ask: Shaped<string>
      mapUrl: Shaped<string>
      mapAsked: Shaped<boolean>
      isEditingMap: Shaped<boolean>
      isNamingPal: Shaped<boolean>
      palName: Shaped<string>
      palPronoun: Shaped<string>
      usageTick: Shaped<number>
      wave: Shaped<number>
      setupError: Shaped<string>
      /** Notes the crab was sent to, oldest first, when each was used, and its number in the session. */
      crab: Shaped<{ to: string; at: number; n?: number }[]>
      /** Bumped when the crab's walk has ended, to draw it at rest. */
      crabSettled: Shaped<number>
      scratch: Shaped<number>
      snack: Shaped<{ at: number; isRefused: boolean }>
      mess: Shaped<{ kind: "rot" | "bug" | "crumbs" | "cobweb" | "knot" | "puddle"; seed: number; cleanAt: number }>
      /** Bumped a few times a second while the crab walks on a terminal, which plays no animation. */
      crabTick: Shaped<number>
      /** What Claude did last in the running turn, for the big crab's working pose. */
      activity: Shaped<'thinking' | 'reading' | 'searching' | 'editing' | 'shell' | 'water' | 'typing' | 'gear'>
      /** While the person types and Claude rests: how far along its line the caret is, in sixths; -1 when not typing. */
      typing: Shaped<number>
      /** A turn has ended and the person has done nothing in the app since, for the big crab's ready pose. */
      isReady: Shaped<boolean>
    }
  }
}
