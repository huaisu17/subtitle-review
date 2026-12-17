/* Subtitle Review core: tolerant SRT parsing, readability checks and statistics.
   This is a classic script (no module syntax) so the viewer page can load it with a plain
   script tag and the Node test runner can evaluate it. It exposes globalThis.SrtCore. */
(function (root) {
  'use strict';

  var LIMITS = {
    maxLines: 2,      // lines per cue
    maxCols: 32,      // half-width columns per line; one CJK character counts as 2
    wideCps: 9,       // characters per second for lines that contain CJK / kana / hangul
    latinCps: 20,     // characters per second for other lines
    minMs: 700,       // shortest comfortable cue
    maxMs: 7000       // longest comfortable cue
  };

  var GROUPS = [
    { id: 'time', label: '时间与结构' },
    { id: 'layout', label: '行宽与行数' },
    { id: 'speed', label: '语速与时长' },
    { id: 'text', label: '文本细节' }
  ];

  var SEVERITY_LABEL = { error: '错误', warning: '警告', info: '建议' };
  var SEVERITY_RANK = { info: 1, warning: 2, error: 3 };

  function isWide(cp) {
    return cp >= 0x1100 && (
      cp <= 0x115f ||
      cp === 0x2329 || cp === 0x232a ||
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
    var cols = 0;
    for (var ch of line) {
      var cp = ch.codePointAt(0);
      if (isWide(cp)) cols += 2;
      else if (cp >= 0x20) cols += 1;
    }
    return cols;
  }

  function hasWideScript(line) {
    for (var ch of line) {
      if (isWideScript(ch.codePointAt(0))) return true;
    }
    return false;
  }

  function spokenChars(line) {
    return Array.from(line.replace(/\s+/g, '')).length;
  }

  function parseTimeMs(h, m, s, frac) {
    var ms = parseInt(String(frac).padEnd(3, '0').slice(0, 3), 10);
    return ((parseInt(h, 10) * 60 + parseInt(m, 10)) * 60 + parseInt(s, 10)) * 1000 + ms;
  }

  // HH:MM:SS,mmm --> HH:MM:SS,mmm, with optional trailing position settings.
  // A dot is accepted instead of a comma for the millisecond separator.
  var TIME_RE = /^\s*(\d{1,3}):([0-5]?\d):([0-5]?\d)[,.](\d{1,3})\s*-->\s*(\d{1,3}):([0-5]?\d):([0-5]?\d)[,.](\d{1,3})(?:\s+.*)?$/;

  function parseTiming(line) {
    var m = TIME_RE.exec(line);
    if (!m) return null;
    return { start: parseTimeMs(m[1], m[2], m[3], m[4]), end: parseTimeMs(m[5], m[6], m[7], m[8]) };
  }

  function pad(n, len) {
    var s = String(n);
    while (s.length < len) s = '0' + s;
    return s;
  }

  // Canonical SRT timestamp: 00:00:12,500
  function formatSrtTime(ms) {
    if (ms == null || isNaN(ms)) return '--:--:--,---';
    var v = Math.max(0, Math.round(ms));
    var h = Math.floor(v / 3600000);
    var m = Math.floor((v % 3600000) / 60000);
    var s = Math.floor((v % 60000) / 1000);
    var f = v % 1000;
    return pad(h, 2) + ':' + pad(m, 2) + ':' + pad(s, 2) + ',' + pad(f, 3);
  }

  // Compact clock for the cue rail: 00:12.5 (or 1:02:03.4 past one hour)
  function formatClock(ms) {
    if (ms == null || isNaN(ms)) return '--:--';
    var tenths = Math.round(Math.max(0, ms) / 100);
    var totalSec = Math.floor(tenths / 10);
    var t = tenths % 10;
    var h = Math.floor(totalSec / 3600);
    var m = Math.floor((totalSec % 3600) / 60);
    var s = totalSec % 60;
    if (h > 0) return h + ':' + pad(m, 2) + ':' + pad(s, 2) + '.' + t;
    return pad(m, 2) + ':' + pad(s, 2) + '.' + t;
  }

  function formatSpan(ms) {
    if (ms == null || isNaN(ms) || ms < 0) ms = 0;
    var totalSec = Math.round(ms / 1000);
    var h = Math.floor(totalSec / 3600);
    var m = Math.floor((totalSec % 3600) / 60);
    var s = totalSec % 60;
    if (h > 0) return h + ':' + pad(m, 2) + ':' + pad(s, 2);
    return pad(m, 2) + ':' + pad(s, 2);
  }

  function fmtSec(ms) {
    return (Math.max(0, ms) / 1000).toFixed(1);
  }

  // Parse an .srt document leniently. Cues that lost the blank line before the next cue are
  // split back apart and flagged with missingBlank so the checker can tell the user.
  function parseSrt(raw) {
    var text = String(raw == null ? '' : raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var blocks = text.split(/\n(?:[ \t\u3000\u00a0]*\n)+/);
    var cues = [];

    for (var bi = 0; bi < blocks.length; bi++) {
      var block = blocks[bi];
      if (!block.trim()) continue;
      var lines = block.split('\n');
      var timingIdx = [];
      for (var li = 0; li < lines.length; li++) {
        if (parseTiming(lines[li])) timingIdx.push(li);
      }

      if (!timingIdx.length) {
        cues.push({
          ordinal: cues.length + 1,
          declared: null,
          start: null,
          end: null,
          lines: lines.slice(),
          text: lines.join('\n'),
          broken: true,
          missingBlank: false
        });
        continue;
      }

      var starts = [0];
      for (var ti = 1; ti < timingIdx.length; ti++) {
        var at = timingIdx[ti];
        // A numeric line right above a later timing line is that cue's index, not body text.
        if (at > 0 && /^\s*\d+\s*$/.test(lines[at - 1])) at -= 1;
        if (at <= starts[starts.length - 1]) at = timingIdx[ti];
        starts.push(at);
      }
      starts.push(lines.length);

      for (var si = 0; si < starts.length - 1; si++) {
        var seg = lines.slice(starts[si], starts[si + 1]);
        while (seg.length && !seg[seg.length - 1].trim()) seg.pop();
        var tIdx = -1;
        for (var k = 0; k < seg.length; k++) {
          if (parseTiming(seg[k])) { tIdx = k; break; }
        }
        if (tIdx < 0) continue;
        var declared = null;
        if (tIdx > 0 && /^\s*\d+\s*$/.test(seg[tIdx - 1])) declared = parseInt(seg[tIdx - 1], 10);
        var timing = parseTiming(seg[tIdx]);
        var body = seg.slice(tIdx + 1);
        while (body.length && !body[body.length - 1].trim()) body.pop();
        cues.push({
          ordinal: cues.length + 1,
          declared: declared,
          start: timing.start,
          end: timing.end,
          lines: body,
          text: body.join('\n'),
          broken: false,
          missingBlank: si < starts.length - 2
        });
      }
    }
    return { cues: cues };
  }

  function analyze(cues) {
    var issues = [];
    var byCue = {};
    var counts = { error: 0, warning: 0, info: 0 };
    var groupCues = { time: {}, layout: {}, speed: {}, text: {} };
    var worst = {};

    function add(cue, code, severity, group, title, detail) {
      var item = { cue: cue.ordinal, code: code, severity: severity, group: group, title: title, detail: detail };
      issues.push(item);
      if (!byCue[cue.ordinal]) byCue[cue.ordinal] = [];
      byCue[cue.ordinal].push(item);
      counts[severity] += 1;
      groupCues[group][cue.ordinal] = true;
      if (!worst[cue.ordinal] || SEVERITY_RANK[severity] > SEVERITY_RANK[worst[cue.ordinal]]) {
        worst[cue.ordinal] = severity;
      }
    }

    var prev = null;
    var prevText = null;
    var firstStart = null;
    var lastEnd = null;
    var totalDurMs = 0;
    var lineChars = 0;
    var lineMs = 0;
    var maxCps = 0;
    var maxCpsCue = 0;
    var maxCpsWide = false;
    var maxCpsLine = 0;
    var validCount = 0;

    for (var i = 0; i < cues.length; i++) {
      var cue = cues[i];
      cue.cols = [];
      cue.cps = [];
      cue.durMs = null;
      cue.cueCps = 0;
      cue.problem = null;

      if (cue.broken) {
        add(cue, 'parse', 'error', 'time', '无法解析', '这一块缺少合法的时间码，播放器会跳过它');
        cue.problem = worst[cue.ordinal] || null;
        continue;
      }

      validCount += 1;
      var dur = cue.end - cue.start;
      cue.durMs = dur;

      if (cue.missingBlank) {
        add(cue, 'missing-blank', 'warning', 'time', '缺少空行', '与下一条之间没有空行，已自动分开解析；建议补一个空行');
      }
      if (dur <= 0) {
        add(cue, 'time-order', 'error', 'time', '时间码倒置', '结束时间 ' + formatSrtTime(cue.end) + ' 不晚于开始时间 ' + formatSrtTime(cue.start));
      }
      if (prev && cue.start < prev.end) {
        add(cue, 'overlap', 'error', 'time', '时间重叠', '与上一条重叠 ' + fmtSec(prev.end - cue.start) + ' 秒（上一条结束于 ' + formatSrtTime(prev.end) + '）');
      }
      if (cue.declared === null) {
        add(cue, 'index', 'warning', 'time', '缺少序号', '第 ' + cue.ordinal + ' 条前没有序号行，建议补上「' + cue.ordinal + '」');
      } else if (cue.declared !== cue.ordinal) {
        add(cue, 'index', 'warning', 'time', '序号不连续', '文件中写的序号是 ' + cue.declared + '，按顺序应为 ' + cue.ordinal);
      }

      var clean = [];
      for (var l = 0; l < cue.lines.length; l++) {
        var trimmed = cue.lines[l].trim();
        if (trimmed) clean.push(trimmed);
      }
      cue.cleanLines = clean;

      var cueWorstCps = 0;
      var cueWorstLine = 0;
      var cueChars = 0;

      if (!clean.length) {
        add(cue, 'empty', 'warning', 'text', '空字幕', '这一条没有字幕文本');
      } else {
        if (clean.length > LIMITS.maxLines) {
          add(cue, 'line-count', 'warning', 'layout', '超过两行', '共 ' + clean.length + ' 行，建议最多 ' + LIMITS.maxLines + ' 行');
        }
        var lineWidthReported = false;
        var cpsReported = false;
        for (var n = 0; n < clean.length; n++) {
          var cols = lineCols(clean[n]);
          cue.cols.push(cols);
          if (cols > LIMITS.maxCols && !lineWidthReported) {
            lineWidthReported = true;
            add(cue, 'line-width', 'warning', 'layout', '行宽超限', '第 ' + (n + 1) + ' 行占 ' + cols + ' 列（上限 ' + LIMITS.maxCols + ' 列，约 ' + (LIMITS.maxCols / 2) + ' 个汉字）');
          }
          if (dur > 0) {
            var chars = spokenChars(clean[n]);
            var cps = chars / (dur / 1000);
            cue.cps.push(cps);
            cueChars += chars;
            if (cps > cueWorstCps) { cueWorstCps = cps; cueWorstLine = n + 1; }
            var wide = hasWideScript(clean[n]);
            var limit = wide ? LIMITS.wideCps : LIMITS.latinCps;
            if (cps > limit && !cpsReported) {
              cpsReported = true;
              add(cue, 'cps', 'warning', 'speed', '语速过快', '第 ' + (n + 1) + ' 行 ' + cps.toFixed(1) + ' 字/秒（' + (wide ? '中文/日文/韩文' : '拉丁') + '行上限 ' + limit + ' 字/秒）');
            }
          } else {
            cue.cps.push(null);
          }
        }
      }

      if (dur > 0) {
        if (dur < LIMITS.minMs) {
          add(cue, 'too-short', 'warning', 'speed', '停留过短', '仅停留 ' + fmtSec(dur) + ' 秒（建议至少 ' + (LIMITS.minMs / 1000) + ' 秒）');
        }
        if (dur > LIMITS.maxMs) {
          add(cue, 'too-long', 'warning', 'speed', '停留过长', '单条停留 ' + fmtSec(dur) + ' 秒（建议不超过 ' + (LIMITS.maxMs / 1000) + ' 秒，可考虑拆分）');
        }
      }

      for (var w = 0; w < cue.lines.length; w++) {
        var rawLine = cue.lines[w];
        if (rawLine && (rawLine !== rawLine.trim() || /\s{2,}/.test(rawLine.trim()))) {
          add(cue, 'whitespace', 'info', 'text', '多余空格', '第 ' + (w + 1) + ' 行行首或行尾有空格，或中间有连续空格');
          break;
        }
      }

      var norm = clean.join('\n');
      if (prevText !== null && norm && norm === prevText) {
        add(cue, 'duplicate', 'info', 'text', '与上一条重复', '文本与上一条完全相同，确认不是重复导出');
      }

      cue.cueCps = cueWorstCps;
      if (cueWorstCps > maxCps) {
        maxCps = cueWorstCps;
        maxCpsCue = cue.ordinal;
        maxCpsLine = cueWorstLine;
        maxCpsWide = cueWorstLine > 0 && cue.cleanLines.length >= cueWorstLine && hasWideScript(cue.cleanLines[cueWorstLine - 1]);
      }
      if (dur > 0) {
        totalDurMs += dur;
        if (clean.length) {
          lineChars += cueChars;
          lineMs += dur * clean.length;
        }
        if (firstStart === null || cue.start < firstStart) firstStart = cue.start;
        if (lastEnd === null || cue.end > lastEnd) lastEnd = cue.end;
      }

      cue.problem = worst[cue.ordinal] || null;
      prev = cue;
      prevText = norm;
    }

    var problemCues = 0;
    var groupCtas = {};
    for (var g = 0; g < GROUPS.length; g++) {
      var gid = GROUPS[g].id;
      groupCtas[gid] = Object.keys(groupCues[gid]).length;
    }
    for (var key in byCue) {
      if (Object.prototype.hasOwnProperty.call(byCue, key)) problemCues += 1;
    }

    var spanMs = firstStart !== null && lastEnd !== null ? Math.max(0, lastEnd - firstStart) : 0;

    return {
      issues: issues,
      byCue: byCue,
      stats: {
        cues: cues.length,
        valid: validCount,
        problemCues: problemCues,
        counts: counts,
        groupCounts: groupCtas,
        spanMs: spanMs,
        firstStart: firstStart,
        lastEnd: lastEnd,
        totalDurMs: totalDurMs,
        avgCps: lineMs > 0 ? lineChars / (lineMs / 1000) : 0,
        maxCps: maxCps,
        maxCpsCue: maxCpsCue,
        maxCpsLine: maxCpsLine,
        maxCpsWide: maxCpsWide
      }
    };
  }

  // One-call convenience: raw SRT text in, parsed cues plus analysis out.
  function inspect(raw) {
    var parsed = parseSrt(raw);
    var result = analyze(parsed.cues);
    return { cues: parsed.cues, issues: result.issues, byCue: result.byCue, stats: result.stats };
  }

  root.SrtCore = {
    LIMITS: LIMITS,
    GROUPS: GROUPS,
    SEVERITY_LABEL: SEVERITY_LABEL,
    SEVERITY_RANK: SEVERITY_RANK,
    parseSrt: parseSrt,
    analyze: analyze,
    inspect: inspect,
    parseTiming: parseTiming,
    lineCols: lineCols,
    spokenChars: spokenChars,
    hasWideScript: hasWideScript,
    formatSrtTime: formatSrtTime,
    formatClock: formatClock,
    formatSpan: formatSpan
  };
})(typeof window !== 'undefined' ? window : globalThis);
