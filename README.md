# MyCo-Panel

*My co-panel: it sits beside the chat, shows what your agent is doing with your notes, and reminds you to keep them
alive.*

A [Claude Code](https://claude.com/claude-code) mod for [Myco Notes](https://github.com/LuzianMe/myco-notes)
repositories.

![One turn beside the panel: while the person types, your Myco-Brawn watches the caret; while Claude reads, searches, runs a command and edits, your Myco-Brawn takes each pose and its mini self walks to each note on the map, the notes section and the Used count follow; the commit appears under Changes, and when the turn ends your Myco-Brawn waves: your turn](assets/demo.gif)

*A made-up chat with an invented bakery's notes. Every picture here is drawn by the panel's own code
([tools/screens](tools/screens)).*

- **A living map of your notes**, with your Myco-Brawn's mini self walking to each note Claude uses.
- **Your Myco-Brawn**, a mushroom-capped octopus that shows the work visually instead of as text: it acts out what Claude
  is doing and how the session stands.
- **Upkeep at a glance**: what needs attention in your notes, what this session used, and the latest commits.

## You need
- Claude Code 2.1.337 or later.
- The [myco-notes](https://github.com/LuzianMe/myco-notes) plugin, and a repository set up with it.
- `git` and `python3` where the session runs.

## Install
In Claude Code:

```
/plugin marketplace add LuzianMe/myco-panel
/plugin install myco-panel@myco-panel
```

Start a new session and the panel opens by itself. It asks only for what it is missing: your notes folder, if the
session does not start inside one, and (optional, **Skip** to never be asked again) the address where your notes map
is served. **Not now** on the first card stops it opening by itself outside a notes repository. If the myco-notes
plugin is missing, it says so and how to install it.

To update: `/plugin marketplace update myco-panel`, then update the plugin from `/plugin`. To remove:
`/plugin uninstall myco-panel@myco-panel`.

## The panel

![The panel's tabs: the Map, the Map in a short pane, Used, To look at, and your Myco-Brawn's pose on each tab](assets/screens.png)

- **Map**: a mycelium map of your notes, one strand per area, with the best-linked and used notes on it. Beside it:
  **Notes** (the note in use, what you asked, the counts), **Changes** (commit state and latest commits) and your
  Myco-Brawn in its pocket. Under the title, your plan's **5H** and **7D** limits and whether the prompt **cache** is
  hot, warm or cold; amber when one needs your attention.
- **Tools**: your Myco-Brawn's name (**Edit** to rename it), and buttons for the upkeep of your notes (update, review,
  audit, sort inbox, health check, wrap up). Each puts a request in your message box; nothing is sent until you send it.
- **To look at**: uncommitted notes, passed follow-up and review dates, missing references and other warnings, with
  **Fix these…** to ask Claude.
- **Used**: the notes this session read, edited or searched, grouped under the request they served.
- **Changes**: the last 40 commits.

The layout adapts to tall, short, narrow and wide panes.

![The map in a wide pane: the map at the left, the notes and changes beside it, your Myco-Brawn in its pocket](assets/wide.png)

The map is the fruiting body of the mycelium, framed in a pixel sponge. While Claude works, buds and small mushrooms
come up around it and spores go to the note in use. When the turn ends, your Myco-Brawn's mini self walks to that turn's
notes in order; each one paints a part of it in that note's colour, an arm's tip, the cap or a
patch of skin, while its body stays purple: it soaks up what it read.

## Your Myco-Brawn
Your Myco-Brawn is the octopus in the pocket. It is called *Brawn* because it is the muscle you can see: it shows the work
itself, visually and as it happens, instead of leaving it abstract or buried in text. When Claude reads, it reads; when
Claude runs a command, it gets its tools out; when you are needed, it tells you. The one on the map is its mini self,
showing where it is in your notes, as on a minimap. It is called Myco-Brawn until you give it a name of its own, on the
Tools tab or with `/myco-panel name`; then Claude's working line uses that name: "Mossy is reading AGENTS.md…", then
"They're searching notes…".

![Your Myco-Brawn in its pocket, taking out a tool from under its cap and working with it](assets/pal.gif)

### At work
While Claude works, your Myco-Brawn does the same: it thinks, reads a book, searches with a magnifying glass, writes
with a quill, and during commands takes out a watering can, a laptop or a gear from under its cap. Behind it the map
glides past, and the colours its mini self picks up seep into its arms, skin and cap. When the turn ends it waves:
your turn.

### Moods: the session at a glance
Your Myco-Brawn shows your limits and the cache without you reading a thing.

![Five moods in the pocket: tired with z's (5H nearly spent), wilting with a dull cap and spores under a pale haze (7D nearly spent), snow falling and settling on the cap and the floor (cache cooling), frost on the cap and a snow drift on the floor (cache cold), and tired in the frost](assets/moods.png)

- **Tired** when you are on pace to use up the 5-hour limit before it resets: heavy lids, a yawn, z's drifting up.
- **Wilting** when the same goes for the 7-day limit: a dull cap, limp arms, clouds of spores.
- **Snow** in the last 15 minutes before the prompt cache goes cold, settling on its cap and piling up on the floor.
  **Frost** once the cache is cold: a frosted cap, a full drift, and it keeps still.

Moods combine, and small signs of them stay on while Claude works.

### Things to find
- Press the big button under the pocket: it waves.
- During long commands, watch for a snack.
- Click the right mushroom button to give it a snack (but don't overfeed it).
- Now and then it leaves a mess behind; the left mushroom button gets it cleaned up, even while Claude works.
- Under the pocket: how long you have been together this session.
- And a few more surprises, left for you to find.

## In the terminal
The panel works in the Claude Code CLI too. The Map tab draws the same map in half-block characters, with the mini
Myco-Brawn walking it, and lists the turn's notes under it; the other tabs show as text. Your terminal needs 24-bit
colour. If one row of the frame looks shifted by a cell, set your terminal's ambiguous-width characters to narrow, or
use a font such as DejaVu Sans Mono.

<img src="assets/terminal.png" width="420" alt="The panel in a terminal: the map in half-block pixels with the mini Myco-Brawn, and the notes of the turn listed in order under it">

## Commands and options
| Command | Does |
|---|---|
| `/myco-panel` | Opens the panel and checks again. |
| `/myco-panel FOLDER` | Points it at a notes repository. |
| `/myco-panel map URL` | Saves where your notes map is served. Without a URL, forgets it. |
| `/myco-panel name NAME` | Names your Myco-Brawn. `name` alone says its name; `name -` goes back to Myco-Brawn. |
| `/myco-panel pronoun she` | How Claude's working line refers to your Myco-Brawn between its names: she, he, they (the default) or it. |
| `/myco-panel demo` | Your Myco-Brawn shows each animation in turn; click it for the next. Run again to stop. |
| `/myco-panel size` | Says the pane size last drawn, for bug reports. |

| Option | Default | Does |
|---|---|---|
| `notesRoot` | empty | The notes repository to use when the session does not start inside one. |
| `mapUrl` | empty | Where your notes map is served. An address saved in the panel wins over this. |
| `motion` | `calm` | `still` stops all movement. |
| `openAtStart` | `true` | `false`: only the command opens the panel. |

If another mod draws Claude's working line (such as a skin), list MyCo-Panel before it in `enabledPlugins` so your
Myco-Brawn's name shows.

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
- Text cut short with … shows in full when the pointer rests on it (desktop app only).
- Tried in the Claude desktop app with sessions on Linux. macOS and Windows sessions are not tried.
- "Why" under a note records what you asked and what Claude was doing. It is not Claude's reasoning.

## Develop
`claude plugin validate .` and `claude plugin test .`

To try a local copy: `claude plugin marketplace add /path/to/myco-panel`, then
`claude plugin install myco-panel@myco-panel`.

## License
Apache 2.0, see [LICENSE](LICENSE).
