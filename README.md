# Subtitle Review

English | [Chinese](README.zh-CN.md)

A Mira plugin for reviewing `.srt` subtitles: open any subtitle file on a visual timeline, see reading-speed and line-width problems cue by cue, then hand the file (or a single selected cue) to your agent to fix typos, polish spoken lines, or build bilingual subtitles. No external API keys, no network requests, works offline.

![Subtitle Review timeline](pro.mira/assets/shot-1.png)

## What it does

- **Timeline viewer for `.srt`** — takes over `.srt` files and renders every cue with its number, start/end clock, duration, per-line reading speed, and issue chips. A compact overview strip marks problem cues across the whole runtime; click a mark to jump.
- **Local readability check** — flags timecode errors, overlaps, broken cue numbering, missing blank lines (and recovers the split automatically), more than two lines, over-wide lines, fast reading speed, too-short / too-long cues, empty text, stray whitespace, and identical consecutive cues. Works fully offline with a deterministic function (the **Check Subtitles** action).
- **One-click agent actions** — the action bar above the file adds: Check Subtitles, Fix Typos with Agent, Polish Spoken Lines, Make Bilingual Subtitles. The three writing actions use a fixed prompt that freezes cue numbers and timecodes; the agent edits only text. When you select a cue in the viewer, a handoff button can scope the edit to just that cue.
- **Light / dark theme, desktop / web / phone** — all colors come from Mira's CSS variables, so the page follows the app theme; the layout collapses cleanly to phone width.
- **Skill included** — `skills/subtitle-review/SKILL.md` teaches the agent the SRT editing contract (invariants, line budget, speed limits, bilingual layout, verification) so results are consistent even when it edits the file outside the plugin buttons.

![Issue filter and cue selection](pro.mira/assets/shot-2.png)

![Dark theme](pro.mira/assets/shot-3.png)

## Install

1. In Mira, open **Settings → Plugins → Add your own → Add from local folder** and choose this `subtitle-review` folder (or install it from the Mira Plugins source after it is listed on the marketplace).
2. Open any `.srt` file. Mira shows the Subtitle Review timeline instead of raw text.
3. Click a cue to inspect it, then use the action bar above the file — **Check Subtitles** for a local report, or **Fix Typos with Agent / Polish Spoken Lines / Make Bilingual Subtitles** to hand the job to your agent. Selecting a cue enables the two footer buttons that hand only that cue to the agent for a fix or a polish pass.

## Permissions

| Permission | Why it is needed |
|---|---|
| `artifact:read` | Read the `.srt` you open so the viewer and the local check can parse it. |
| `artifact:handoff` | The three agent actions and the two per-cue buttons hand the file to your agent using the fixed prompt templates in `plugin.json`. |

No network domains, no folder access, no write access for the page itself, no external API keys. Only the agent actions modify the file, after the confirmation Mira shows.

## Checks and thresholds

Thresholds are heuristics based on common subtitle guidelines; they inform, not block. Run the **Check Subtitles** action for a one-line summary.

| Check | Rule | Severity |
|---|---|---|
| Unparseable block | A block without a valid timecode line | Error |
| Inverted timing | End time is not later than start time | Error |
| Overlap | A cue starts before the previous cue ends | Error |
| Missing blank line | Two cues run together; the parser splits them back apart and flags the first | Warning |
| Cue number | Missing number line, or number differs from the 1-based position | Warning |
| Line count | More than 2 lines in one cue | Warning |
| Line width | Any line over 32 half-width columns (one CJK / full-width character = 2 columns, about 16 Chinese characters) | Warning |
| Reading speed | Per line: non-whitespace characters ÷ cue duration. Lines containing CJK / kana / hangul: over 9 chars/s; other lines: over 20 chars/s | Warning |
| Too short / too long | Cue duration under 0.7 s or over 7 s | Warning |
| Empty cue | A cue without text | Warning |
| Whitespace | Leading/trailing spaces, or repeated spaces inside a line | Info |
| Duplicate | Text identical to the previous cue | Info |

Statistics: average speed is weighted by cue duration and counts each displayed line separately; peak speed is the fastest single line and names its cue. The overview strip colors markers red for errors, amber for warnings, blue for info.

## Agent actions

| Action | What the agent is asked to do |
|---|---|
| Fix Typos with Agent | Fix wrong characters, homophones, misused idioms, broken grammar, and clearly wrong punctuation. Freeze indices, timecodes, cue count, and order. |
| Polish Spoken Lines | Make each cue read like natural voice-over: shorter clauses, no stacked filler, at most two lines per cue. Keep facts, names, and numbers. |
| Make Bilingual Subtitles | Translate each cue into the other language (Chinese → English, other → Chinese), writing original on line 1 and translation on line 2, with consistent terminology that fits the original duration. |

Every writing action writes back to the same `.srt` after Mira's confirmation. If the viewer handed over a selection block, only that cue is edited and every other cue is copied through unchanged.

## Samples

- `samples/demo-zh.srt` — 26 Chinese cues with deliberate problems (3 over-wide lines, 1 fast line at 20.8 chars/s, 1 very short cue, 1 very long cue, an overlap, a wrong cue number, an empty cue, stray spaces, a duplicate line, a missing blank line, and one deliberately wrong homophone character in cue 5 for the typo action to fix). Expected result: 1 error, 9 warnings, 2 info across 11 cues.
- `samples/demo-bilingual.srt` — 6 clean English/Chinese bilingual cues; passes with zero findings.

## Development

```sh
node tests/run.mjs                              # core + sandboxed function checks (no dependencies)
node tests/viewer-e2e.mjs                       # headless Chrome DOM interaction checks
node scripts/build-assets.mjs                    # re-render screenshots, cover, and icon with headless Chrome
mirasim-publish plugin check .                   # official manifest check + dry-run page pack
mirasim-publish plugin dev .                     # hot-mount in a running Mira host (plugin dev --off to unmount)
```

Layout:

```
plugin.json                 manifest: viewer, actions, screenshots
pro.mira/ui/viewer.html     timeline page (inline CSS, no external assets)
pro.mira/ui/srt-core.js     tolerant parser + checks + stats (classic script, tested in Node)
pro.mira/functions.js       sandboxed lintSrt action (plain JS, no imports)
pro.mira/assets/            cover + screenshots
skills/subtitle-review/     agent skill for SRT editing
samples/                    demo subtitle files
tests/run.mjs               dependency-free test runner
tests/viewer-e2e.mjs        headless Chrome interaction test (36 checks)
scripts/build-assets.mjs    screenshot / icon build script
```

## Publishing

1. Create a public GitHub repository and push this folder so `plugin.json` sits at the repository root.
2. Add the topic `mira-plugin` and push a version tag that matches `plugin.json` (for example `v1.0.0`).
3. The marketplace picks up the newest tag automatically (about every 10 minutes); `mirasim-publish plugin status <owner>/<repo>` shows review state and findings. Bump `version` and push a new tag for every change.

## Limits

- `.srt` only; `.vtt`, `.ass`, and embedded subtitle tracks are not handled.
- Thresholds are fixed in v1.0 (no settings UI yet).
- The viewer is read-only; edits go through the agent actions or your agent directly.
- Very large subtitle files render every visible cue; files of a few thousand cues stay responsive, tens of thousands may feel slow.

## License

MIT
