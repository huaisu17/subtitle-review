// Sandboxed action functions for Subtitle Review. Plain JS only: no module syntax, no network.
// The rules mirror pro.mira/ui/srt-core.js; tests/run.mjs keeps both sides in step.

const LIMITS = { maxLines: 2, maxCols: 32, wideCps: 9, latinCps: 20, minMs: 700, maxMs: 7000 };

function isWide(cp) {
  return cp >= 0x1100 && (
    cp <= 0x115f || cp === 0x2329 || cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

function isWideScript(cp) {
  return (cp >= 0x3040 && cp <= 0x30ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0x20000 && cp <= 0x2fa1f);
}

function lineCols(line) {
  let cols = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0);
    if (isWide(cp)) cols += 2;
    else if (cp >= 0x20) cols += 1;
  }
  return cols;
}

function hasWideScript(line) {
  for (const ch of line) {
    if (isWideScript(ch.codePointAt(0))) return true;
  }
  return false;
}

function spokenChars(line) {
  return Array.from(line.replace(/\s+/g, '')).length;
}

function parseTimeMs(h, m, s, frac) {
  const ms = parseInt(String(frac).padEnd(3, '0').slice(0, 3), 10);
  return ((parseInt(h, 10) * 60 + parseInt(m, 10)) * 60 + parseInt(s, 10)) * 1000 + ms;
}

const TIME_RE = /^\s*(\d{1,3}):([0-5]?\d):([0-5]?\d)[,.](\d{1,3})\s*-->\s*(\d{1,3}):([0-5]?\d):([0-5]?\d)[,.](\d{1,3})(?:\s+.*)?$/;

function parseTiming(line) {
  const m = TIME_RE.exec(line);
  if (!m) return null;
  return { start: parseTimeMs(m[1], m[2], m[3], m[4]), end: parseTimeMs(m[5], m[6], m[7], m[8]) };
}

function parseCues(raw) {
  const text = String(raw == null ? '' : raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n(?:[ \t\u3000\u00a0]*\n)+/);
  const cues = [];
  for (const block of blocks) {
    if (!block.trim()) continue;
    const lines = block.split('\n');
    const timingIdx = [];
    for (let li = 0; li < lines.length; li++) if (parseTiming(lines[li])) timingIdx.push(li);
    if (!timingIdx.length) {
      cues.push({ ordinal: cues.length + 1, declared: null, start: null, end: null, lines: lines.slice(), broken: true, missingBlank: false });
      continue;
    }
    const starts = [0];
    for (let ti = 1; ti < timingIdx.length; ti++) {
      let at = timingIdx[ti];
      if (at > 0 && /^\s*\d+\s*$/.test(lines[at - 1])) at -= 1;
      if (at <= starts[starts.length - 1]) at = timingIdx[ti];
      starts.push(at);
    }
    starts.push(lines.length);
    for (let si = 0; si < starts.length - 1; si++) {
      const seg = lines.slice(starts[si], starts[si + 1]);
      while (seg.length && !seg[seg.length - 1].trim()) seg.pop();
      let tIdx = -1;
      for (let k = 0; k < seg.length; k++) if (parseTiming(seg[k])) { tIdx = k; break; }
      if (tIdx < 0) continue;
      let declared = null;
      if (tIdx > 0 && /^\s*\d+\s*$/.test(seg[tIdx - 1])) declared = parseInt(seg[tIdx - 1], 10);
      const timing = parseTiming(seg[tIdx]);
      const body = seg.slice(tIdx + 1);
      while (body.length && !body[body.length - 1].trim()) body.pop();
      cues.push({
        ordinal: cues.length + 1, declared, start: timing.start, end: timing.end,
        lines: body, broken: false, missingBlank: si < starts.length - 2
      });
    }
  }
  return cues;
}

function analyzeCues(cues) {
  const issues = [];
  const counts = { error: 0, warning: 0, info: 0 };
  let problemCues = 0;
  let prev = null;
  let prevText = null;
  let totalDurMs = 0;
  let lineChars = 0;
  let lineMs = 0;
  let maxCps = 0;
  let maxCpsCue = 0;

  for (const cue of cues) {
    const before = issues.length;
    const add = (severity, title, detail) => {
      issues.push({ cue: cue.ordinal, severity, title, detail });
      counts[severity] += 1;
    };
    if (cue.broken) {
      add('error', '无法解析', '这一块缺少合法的时间码，播放器会跳过它');
      problemCues += 1;
      continue;
    }
    const dur = cue.end - cue.start;
    if (cue.missingBlank) add('warning', '缺少空行', '与下一条之间没有空行');
    if (dur <= 0) add('error', '时间码倒置', '结束时间不晚于开始时间');
    if (prev && cue.start < prev.end) add('error', '时间重叠', '与上一条重叠 ' + ((prev.end - cue.start) / 1000).toFixed(1) + ' 秒');
    if (cue.declared === null) add('warning', '缺少序号', '第 ' + cue.ordinal + ' 条前没有序号行');
    else if (cue.declared !== cue.ordinal) add('warning', '序号不连续', '写的是 ' + cue.declared + '，应为 ' + cue.ordinal);

    const clean = [];
    for (const l of cue.lines) {
      const trimmed = l.trim();
      if (trimmed) clean.push(trimmed);
    }
    let cueWorstCps = 0;
    if (!clean.length) {
      add('warning', '空字幕', '这一条没有字幕文本');
    } else {
      if (clean.length > LIMITS.maxLines) add('warning', '超过两行', '共 ' + clean.length + ' 行');
      let widthFlag = false;
      let cpsFlag = false;
      for (let n = 0; n < clean.length; n++) {
        const cols = lineCols(clean[n]);
        if (cols > LIMITS.maxCols && !widthFlag) {
          widthFlag = true;
          add('warning', '行宽超限', '第 ' + (n + 1) + ' 行占 ' + cols + ' 列（上限 ' + LIMITS.maxCols + ' 列）');
        }
        if (dur > 0) {
          const cps = spokenChars(clean[n]) / (dur / 1000);
          if (cps > cueWorstCps) cueWorstCps = cps;
          const wide = hasWideScript(clean[n]);
          const limit = wide ? LIMITS.wideCps : LIMITS.latinCps;
          if (cps > limit && !cpsFlag) {
            cpsFlag = true;
            add('warning', '语速过快', '第 ' + (n + 1) + ' 行 ' + cps.toFixed(1) + ' 字/秒（上限 ' + limit + ' 字/秒）');
          }
        }
      }
    }
    if (dur > 0) {
      if (dur < LIMITS.minMs) add('warning', '停留过短', '仅 ' + (dur / 1000).toFixed(1) + ' 秒');
      if (dur > LIMITS.maxMs) add('warning', '停留过长', '单条 ' + (dur / 1000).toFixed(1) + ' 秒');
    }
    for (const rawLine of cue.lines) {
      if (rawLine && (rawLine !== rawLine.trim() || /\s{2,}/.test(rawLine.trim()))) {
        add('info', '多余空格', '行首、行尾或行中有多余空格');
        break;
      }
    }
    const norm = clean.join('\n');
    if (prevText !== null && norm && norm === prevText) add('info', '与上一条重复', '文本与上一条完全相同');
    prevText = norm;

    if (cueWorstCps > maxCps) {
      maxCps = cueWorstCps;
      maxCpsCue = cue.ordinal;
    }
    if (dur > 0) {
      totalDurMs += dur;
      if (clean.length) {
        lineChars += clean.reduce((sum, l) => sum + spokenChars(l), 0);
        lineMs += dur * clean.length;
      }
    }
    if (issues.length > before) problemCues += 1;
    prev = cue;
  }

  return {
    cues: cues.length,
    issues: issues.length,
    errors: counts.error,
    warnings: counts.warning,
    infos: counts.info,
    problemCues,
    totalDurMs,
    avgCps: lineMs > 0 ? lineChars / (lineMs / 1000) : 0,
    maxCps,
    maxCpsCue,
    top: issues.slice(0, 6).map((it) => '第 ' + it.cue + ' 条 · ' + it.title + '：' + it.detail)
  };
}

export async function lintSrt(args, ctx) {
  if (!args || !args.handle) return { message: '未收到字幕文件句柄' };
  const file = await ctx.artifact.text(args.handle);
  const text = String((file && file.text) || '');
  if (!text.trim()) return { message: '文件是空的，没有可检查的字幕', cues: 0, issues: 0 };

  const result = analyzeCues(parseCues(text));
  if (!result.cues) return { message: '没有解析到字幕条目，请确认这是 .srt 文件', cues: 0, issues: 0 };

  const head = result.issues
    ? '共 ' + result.cues + ' 条 · ' + result.problemCues + ' 条需关注：' + result.errors + ' 错误 / ' + result.warnings + ' 警告 / ' + result.infos + ' 建议'
    : '共 ' + result.cues + ' 条 · 体检通过，没有发现问题';
  const speed = result.maxCps > 0
    ? ' · 平均 ' + result.avgCps.toFixed(1) + ' 字/秒，最高 ' + result.maxCps.toFixed(1) + ' 字/秒（第 ' + result.maxCpsCue + ' 条）'
    : '';
  return {
    cues: result.cues,
    issues: result.issues,
    errors: result.errors,
    warnings: result.warnings,
    infos: result.infos,
    problemCues: result.problemCues,
    avgCps: Number(result.avgCps.toFixed(2)),
    maxCps: Number(result.maxCps.toFixed(2)),
    top: result.top,
    message: head + speed
  };
}
