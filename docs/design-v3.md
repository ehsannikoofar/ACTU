# V3 design pass ("one red")

Applied with Anthropic's front-end design skill (github.com/anthropics/skills, `frontend-design`): plan, review, build, critique with screenshots.

**Subject and job.** A cardiac hospital's clinical tool, shown to clinical leadership in about 3 minutes after the slides. It must feel calm, obvious and trustworthy, and show the pathway from the final report.

**Palette.**

| Role | Colour | Use |
|---|---|---|
| Heart red | `#C3002B` | Primary actions and concerns only (UOHI brand) |
| Ink | `#17202A` | Text |
| Slate | `#586474` | Secondary text |
| Line | `#E2E5EA` | Borders |
| Canvas | `#F4F5F7` | Page background, so white surfaces read as paper |
| Calm teal | `#0E6B5C` | "OK" states (virtual is fine, done) |

**Type.** Headings in the system serif (New York on macOS), body in the system sans (SF). Both ship with the Mac, so the demo needs no web fonts and works offline. Numbers use tabular figures. No all-caps labels.

**Layout.**
- Presenter: a five-step story (Invitation → Maya → APN brief → Decision → Two contrasts), numbered because it is a true sequence, with one narration line and one primary button. Everything else is in "Presenter tools". Below: the patient's phone beside the APN's screen.
- APN review: the brief and the decision in one main column; what was collected (photo, answers, outreach, Epic write-back, audit) in a quieter side column, with long items folded.
- Maya in text mode: the conversation first; no empty video box.

**Changes after critique.** Removed app chrome and the demo-controls button inside the panes; sentence-case speaker and simulation labels; compact summary strip on the worklist; dev badge off for the live demo.

**Fix.** Epic's sign-in pages refuse to open inside another page ("fhir.epic.com refused to connect"). Every sign-in link now opens in the full window and returns to the presenter view; a pane that lands on Epic shows a sign-in button instead of an error.
