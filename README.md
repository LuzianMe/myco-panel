# MyCo-Panel (prototype)

A Claude Code mod: a pane beside the chat for a [Myco Notes](https://github.com/LuzianMe/myco-notes) repository.
The name reads as "my co-panel": it sits beside you and helps keep the notes alive.
It is a separate add-on; Myco Notes itself stays agent-neutral and does not depend on it.

## What it shows
- **Colony** (desktop, not terminal): one mycelium strand per area (the folder when a note has no `area:`) growing
  from the center and forking, with hubs and used notes sitting on the strands and this turn's trail in order.
  Under it (beside it in a short pane): the note in use with what you asked, the few notes before it fading with age,
  and the counts. The `motion` option `still` stops all movement. `/myco-panel size` shows the size last drawn.
- The map is drawn to the pane: text and cards keep one size, the colony takes the room left, and a short wide pane
  puts the card beside it; in a narrow short pane the counts stand beside the card.
- **Used:** the notes under the request they served, each with the step Claude described or the search made, else
  the note's own `summary:`. The request is your first typed line, kept in the session only; this is a record of
  what happened, not a reading of Claude's reasons.
- **To look at:** a table grouped by kind: uncommitted notes, a missing sync-log line, passed follow-up and review
  dates, missing references, other lint warnings, unsorted inbox entries. Checked when a turn ends and on ↻.
- The map's header says whether the notes are saved (uncommitted notes, a missing sync line, else the age of the
  last commit); a tall pane also lists the last three commits.
- The kit's `search` run in a shell counts its first three results as used.
- **Fix these…** on To look at adds a request to your message box. It sends nothing.
- **Changes:** the last 40 commits with their age, under the saved-or-not line.
- **Links:** `/myco-panel map URL` saves where your notes map is served (kept on this computer, per repository). The
  desktop app can only click an `https` address.
- "in shell" means a shell command named the file; this is a best guess and misses reads through wildcards or `cd`
  into a folder.

## Use
`/myco-panel` opens it; `/myco-panel FOLDER` points it at a repository. It also finds one from the session's folder,
the `notesRoot` option, or the first note a file tool touches.

## What it runs
It changes nothing in the repository. It runs `git status` and `git log` there, and `notes-lint.py` from the **installed** Myco Notes
plugin (never a script from the repository), with `python3 -I`. Needs the myco-notes plugin, git and python3.
No network.

## Develop
`claude plugin validate .` and `claude plugin test .`

## Install
From a copy of this repository: `claude plugin marketplace add /path/to/myco-panel`, then
`claude plugin install myco-panel@myco-panel --config notesRoot=/path/to/your/notes`.

## License
Apache 2.0, see `LICENSE`.
