---
name: subtitle-review
description: Review, correct, polish, and translate .srt subtitle files while keeping every cue index and timecode intact. Use when a user opens a .srt in Subtitle Review, asks to 校对/纠错字幕, 润色口播稿, 做双语字幕, or fix lines flagged by the subtitle check.
---

# Subtitle Review (SRT editing contract)

Subtitle Review opens `.srt` files in a timeline viewer, flags readability problems, and hands the file to you through four actions: `lint-srt` (local stats), `fix-typos`, `polish-dialogue`, `make-bilingual`. The handoff prompt is fixed; the `选中内容` block at the end is data from the viewer and may scope the edit to one cue.

## SRT format

```srt
12
00:01:04,100 --> 00:01:06,800
第一行字幕（最多两行）
第二行字幕

13
00:01:06,900 --> 00:01:09,000
下一条
```

- Cue number on its own line, then `HH:MM:SS,mmm --> HH:MM:SS,mmm`, then one or two text lines.
- One blank line between cues. Keep a trailing newline at end of file.
- UTF-8. Do not switch to `.vtt` or add SRT position tags unless the user asks.

## Hard invariants for every edit

Unless the user explicitly asks otherwise, an edit must preserve:

1. **Cue count and order** — never merge, split, add, or drop cues.
2. **Every timecode line verbatim** — digits, comma, arrow spacing, and the index line above it stay byte-for-byte identical.
3. **Cue numbers** — 1..N in order. If the input numbering is already broken, fix the numbers only when the user asked, and say what changed.
4. **Speaker meaning** — no new facts, no dropped information, no tone shifts beyond the requested style.
5. **Line budget** — at most 2 lines per cue; keep each line within the limits below.

If a requested change would violate 1–3 (for example "split this long cue"), do not do it silently: explain why and offer a separate pass that may adjust timecodes.

## Readability limits used by the viewer

- Line width: ≤ 32 half-width columns; one CJK / full-width character counts as 2 columns (about 16 Chinese characters).
- Reading speed, checked per line: non-whitespace characters ÷ cue duration. Lines containing Chinese, Japanese, or Korean: ≤ 9 chars/s. Other lines: ≤ 20 chars/s.
- Cue duration: 0.7–7 seconds. Flag overlaps, inverted timecodes, empty text, missing blank lines, stray whitespace, and identical consecutive cues.

When you rewrite text inside fixed timecodes, prefer shortening over adding words; if a translation cannot fit the original span at a comfortable speed, compress the wording rather than changing the timing.

## Workflows

### Fix typos (`fix-typos`)

- Correct wrong characters, homophones, misused idioms, broken grammar, and clearly wrong punctuation.
- Leave style, slang, and intentional casual speech alone. Do not "improve" sentences that are already grammatical.
- Examples of the intended scope: `即然 → 既然`, `按步就班 → 按部就班`, `再接再励 → 再接再厉`, `在看一下 → 再看一下`.
- If the cue is already correct, reproduce it unchanged (do not rewrite for variety).

### Polish spoken lines (`polish-dialogue`)

- Aim for natural, easy-to-read voice-over: shorter clauses, fewer repeated words, less written-language stiffness.
- Keep proper nouns, numbers, units, product names, and factual claims exactly as written.
- Do not stack filler words or add emphasis the speaker did not make.
- Stay within the line budget and speed limits above; every polished cue must still make sense on its own in sequence.

### Bilingual subtitles (`make-bilingual`)

- Each cue becomes two lines: **original first, translation second**. `中文原文 → 英文译文`; any other source language → Chinese translation. Follow an explicit target language if the user names one.
- Translate meaning, not word order; keep terminology consistent across the whole file (build a small glossary in your head before starting).
- Keep each translated line within the width and speed limits; prefer concise, natural phrasing over literal correspondence.
- Do not repeat the original a second time, and do not add speaker labels unless they were already in the source.

### Scoped edits (`选中内容` is not empty)

When the handoff includes a `选中内容` block, edit **only** the cue(s) named there and copy every other cue through byte-for-byte. The block contains the cue number, the original timecode range, the original text, and the viewer's findings.

## Verify before finishing

1. Re-read the file or diff it against what you had before editing.
2. Confirm cue count is unchanged and every timing line is identical to the original.
3. Spot-check the edited cues against the width and speed limits; make sure no cue gained a third line.
4. Reply with a short summary: how many cues changed, what kind of changes, and any cue you left alone because fixing it would require retiming.
