# MyCo-Panel

*My co-panel: it sits beside the chat, shows what your agent is doing with your notes, and reminds you to keep them
alive.*

A [Claude Code](https://claude.com/claude-code) mod for [Myco Notes](https://github.com/LuzianMe/myco-notes)
repositories. It is a separate add-on: Myco Notes stays agent-neutral and does not depend on it.

![One turn beside the panel: while the person types, your Myco-Pal watches the caret; while Claude reads, searches, runs a command and edits, the small crab walks to each note on the map, the notes section and the Used count follow and your Myco-Pal takes each pose; the commit appears under Changes, and when the turn ends your Myco-Pal waves: your turn](assets/demo.gif)

*A made-up chat with the bakery's notes; each panel picture is the panel's own drawing at that moment ([tools/screens](tools/screens/demo.mts) records it again).*

![The panel: a mycelium map of the notes with the crab on the note in use, the same map in a short pane, the notes used with why, a table of what needs attention with the big crab and its magnifying glass under it, and the crab's pose on each tab](assets/screens.png)

*Drawn by the panel's own code from an invented bakery's notes ([tools/screens](tools/screens/screens.mts) makes them again). The app's fonts and sizing differ a little.*

## What it shows
| Tab | What is there |
|---|---|
| **Map** | Four sections. The **map**: one mycelium strand per area of your notes (`area:` in a note's header, else its folder), with the best-linked and used notes on it. **Notes**: the note in use, what you asked and the step behind it, earlier notes fading with age, and the counts. **Changes**: whether the notes are committed and the latest commits. Your **Myco-Pal**, the big crab, in its pocket: your co-pal while Claude works. Beside the title, your Myco-Pal's name with a tag that changes daily ("w/", "ft.", "starring"…), or "via MYCO-PANEL" when it has none. Under the title, your plan's **5H** and **7D** limits (how much is used and when each resets) and whether the prompt **cache** is hot, warm (with the time it stays warm) or cold; amber when a limit is at 80% or the cache has gone cold. |
| **Tools** | Your Myco-Pal's name in pixel letters, with **Edit** to rename it and pick how it goes by (she, he, they or it). Buttons for the upkeep of the notes (update, review, audit, sort inbox, health check, wrap up), each putting a request in your message box for you to send; links to your served notes map, if you give its address. Under them, your Myco-Pal in its pocket, as big as the room left allows. |
| **To look at** | Uncommitted notes, a missing sync-log line, passed follow-up and review dates, missing references, other lint warnings, unsorted inbox entries. **Fix these…** puts a request in your message box. Nothing is sent until you send it. |
| **Used** | The notes this session read, edited or searched, grouped under the request they served. |
| **Changes** | The last 40 commits with their age. |

The layout follows the pane: tall, short, narrow or wide. On the Map tab the map is always at the top left and your Myco-Pal at the bottom right; the map stays about square, your Myco-Pal too, and the two text sections take whatever shape is left, gaining lines as they grow. Where all four do not fit, your Myco-Pal goes first, then the changes. A narrow pane shortens two tab names to **Look** and **Log**, and a narrower one drops the Used count and then the ↻, so the tabs stay on one row.

![The map in a wide pane: the map kept square at the left, the notes at the top right, the changes and the big crab under them](assets/wide.png)

Where a tab leaves room under its list, the fungi crab stands there, bigger, painted like the crab on the map (a splotch
on each leg, patches on its body). Its pose follows the tab: reading a book under **Used**, with a magnifying glass under
**To look at** (the lens magnifies the eye under it), with a quill and scroll under **Changes**, and holding up a wrench
under **Tools**. At rest it breathes, glances, blinks and hops, and what it holds bobs a moment behind it. While Claude
works it takes the pose of what Claude is doing on any tab (thinking, reading, searching, writing, running a command);
when the turn ends it takes that turn's splotches one at a time. On the map it has a section of its own at the
bottom right. There it idles without a tool, and works with Claude like on the other tabs. Not in a
terminal.

## Your Myco-Pal
The big crab is your **Myco-Pal**: my co-pal, the one at work beside you. Name it on the Tools tab or with
`/myco-panel name`, and Claude's own working line says it: "Clawdyn is reading AGENTS.md…", then "She's searching
notes…" between, its name again every few steps, by its first name only. Left unnamed, the line stays Claude Code's own.
Another mod that draws the working line itself (such as a skin) may hide the name; list MyCo-Panel before it in
`enabledPlugins`.

While Claude runs commands it changes what it is doing every ten seconds or so (the watering can, the laptop, the
gear and more), each one got out from under its cap. Now and then, at rest, it does something else under there.

On the map your Myco-Pal lives in a **pocket**: a rounded sponge shell in the map's colors, two mushrooms sprouting from
its top, three mushroom-cap buttons under its screen. Behind it on the screen is the map around where the small crab
stands, magnified and out of focus in big soft pixels. Your Myco-Pal moves in whole pixels; everything around it moves
smoothly. When it walks it stays in the middle and the view glides past: against its steps when it searches or strolls
about at rest, along the small crab's route after a turn; the floor under its feet keeps pace while the map behind,
farther off, slides slower. The colors it picks up on the walk seep into its legs, arms
and cap from the ground up, each the moment the small crab lands on that note, and stay with it into the next turn. At the laptop its screen's light scrolls up its face. A watering wakes the mycelium: fine
pixel hyphae speed out from where the drops land, forking, past the screen and over the pocket's frame, with a few
small mushrooms coming up. While Claude runs commands, one of the buttons sometimes breaks in through the floor beside
it on a pixel stem, and your Myco-Pal picks it and eats it in three bites.
Press the big middle button and it waves. Under the pocket, how long you have been together this session. There may
be other things to find.

### Moods: the session at a glance
The labels under the title give your **5H** and **7D** limits and the **cache** in numbers; your Myco-Pal shows the
same at a glance, so you can tell how the session stands without reading a thing.

![Five moods in the pocket: tired with z's (5H nearly spent), wilting with a dull cap and spores under a pale haze (7D nearly spent), snow falling and settling on the cap and the floor (cache cooling), frost on the cap and a snow drift on the floor (cache cold), and tired in the frost](assets/moods.png)

*Drawn by the panel's own code ([tools/screens](tools/screens/moods.mts) makes it again).*

- **Tired** when the 5-hour limit is nearly spent: past 75%, and at 95% or on pace to reach it before it resets (so
  99% with half an hour left counts, 80% with twenty minutes left does not). Heavy lids, slow blinks, a yawn with a
  stretch, z's drifting up; it stays put while the view behind it sways, a little drunk.
- **Wilting** when the 7-day limit is nearly spent, by the same rule past 80%. Its cap dulls, it slumps and thins,
  twig arms and legs grown over with mycelium, sad eyes; spores drift off its cap and burst out in clouds, and the
  view fades in and out around it.
- **Snow** in the last 15 minutes before the prompt cache goes cold: flakes fall and settle on its cap, thicker in the
  last five, and pile up on the floor the closer the cache gets to cold; now and then it gives a small shiver.
  **Frost** once the cache is cold: the snow stops, frost stays on its cap and a full drift on the floor, and it keeps
  still.

They combine: the weather goes with either, and wilting wins over tired. While Claude works your Myco-Pal keeps small
signs of a mood on any animation (heavy or sad eyes, a z or a spore, the dull cap, the swaying or fading view), so it
shows even mid-turn.

## You need
- Claude Code 2.1.337 or later (picture buttons, scrolling lists, note links).
- The [myco-notes](https://github.com/LuzianMe/myco-notes) plugin, and a repository set up with it.
- `git` and `python3` where the session runs.

## Install
In Claude Code:

```
/plugin marketplace add LuzianMe/myco-panel
/plugin install myco-panel@myco-panel
```

Then start a new session. The panel opens by itself.

### First run
The panel asks only for what it is missing:
1. **Your notes folder**, if the session does not start inside one. It is checked and remembered for later sessions.
   **Not now** closes the card and stops it opening by itself outside a notes repository.
2. **Your notes map address**, once per repository and optional: **Skip** and it does not ask again. The Tools tab can
   add or change it later.

If the myco-notes plugin is missing, the first card says so and how to install it. Installing may also offer the same
two settings as plugin options; leave them empty and the panel asks instead.

To update: `/plugin marketplace update myco-panel`, then update the plugin from `/plugin`. To remove:
`/plugin uninstall myco-panel@myco-panel`.

## The look
A pixel sponge, the fruiting body of the mycelium, frames the map and, thinner, each list. At rest a pore glints and a
spore drifts now and then. While Claude works, buds and small mushrooms come up around the map and spores go to the note
in use; they draw back when the turn ends. A small Claude crab in a mushroom cap starts in the middle of the map, Claude
orange. While Claude works it stays put and bobs; when the turn ends it walks to that turn's notes in the order they
were first used, and waits on the last one. Each note it lands on paints the next place on it in that note's color,
spread around: a leg, its body's speckles, the cap's spots, the next leg, an arm, the next leg, the gills, the last leg,
the other arm, then the cap; past the last place the newest paint over the oldest. Its body stays orange: it soaks up
what it read.
`motion: still` stops all of it. A very small pane leaves the frame out. Text cut short with … shows in full when the
pointer rests on it (desktop app).

### In the terminal
The panel works in the Claude Code CLI too (`claude` in a shell). The Map tab draws the same map in half-block
characters, two pixels to a cell, about square, with a mini crab that walks and soaks up colors the same way, and lists
the notes of the turn in order under it. The other tabs show as text. Your terminal needs 24-bit color (`$COLORTERM` is
`truecolor`). If one row of the frame looks shifted by a cell, the terminal is drawing a symbol of Claude Code's (such as
`◆`) two cells wide: set its ambiguous-width characters to narrow, or use a font such as DejaVu Sans Mono.

<img src="assets/terminal.png" width="420" alt="The panel in a terminal: the map in half-block pixels with the mini crab, and the notes of the turn listed in order under it">

## Commands and options
| Command | Does |
|---|---|
| `/myco-panel` | Opens the panel and checks again. |
| `/myco-panel FOLDER` | Points it at a notes repository. |
| `/myco-panel map URL` | Saves where your notes map is served. Without a URL, forgets it. |
| `/myco-panel name NAME` | Names your Myco-Pal (it's yours: call it what you like); the Tools tab has the same name field. `name` alone says its name; `name -` goes back to Myco-Pal. |
| `/myco-panel pronoun she` | How Claude's working line calls your named Myco-Pal between its names ("Clawdyn is reading…", then "She's searching…"): she, he, they (the default) or it; also under Edit on the Tools tab. |
| `/myco-panel demo` | Your Myco-Pal shows each animation in turn, over and over, till you click it for the next: thinking, reading, searching, writing, harvest, watering, laptop, gear, then the moods (tired, wilting, first snow, snow, frost, tired in the frost) and two of them at work. Run again to stop. |
| `/myco-panel size` | Says the pane size last drawn, for bug reports. |

| Option | Default | Does |
|---|---|---|
| `notesRoot` | empty | The notes repository to use when the session does not start inside one. |
| `mapUrl` | empty | Where your notes map is served. An address saved in the panel wins over this. |
| `motion` | `calm` | `still` stops all movement. |
| `openAtStart` | `true` | `false`: only the command opens the panel. |

## What it runs, reads and keeps
- **It never changes your notes repository.**
- Runs `git status` and `git log` there, and `notes-lint.py` of the **installed** myco-notes plugin (never a script
  from the repository), with `python3 -I`.
- Reads your notes, `.myco-notes.conf`, and Claude Code's list of installed plugins (to find that lint).
- Watches the session's file tools and shell commands to see which notes were used.
- Keeps the first line of your request in the session's state. Your notes folder, map address and **Not now** are kept
  on your computer.
- Makes no network requests of its own.
- Use it with repositories you trust: running `git` in a folder follows that folder's git settings.

## Limits
- The map and tables need a graphical surface; the terminal gets text.
- Colours are chosen for a dark theme.
- "in shell" under Used is a best guess: it misses reads through wildcards or `cd` into a folder.
- The desktop app can only click an `https` map link; other addresses can be copied.
- Tried in the Claude desktop app with sessions on Linux. macOS and Windows sessions are not tried.
- "Why" under a note records what you asked and what Claude was doing. It is not Claude's reasoning.

## Develop
`claude plugin validate .` and `claude plugin test .`

To try a local copy: `claude plugin marketplace add /path/to/myco-panel`, then
`claude plugin install myco-panel@myco-panel`.

## License
Apache 2.0, see [LICENSE](LICENSE).
