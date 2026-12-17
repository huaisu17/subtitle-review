// Dependency-free checks for the SRT core, the sandboxed function and the sample files.
// Run: node tests/run.mjs
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const coreUrl = pathToFileURL(path.join(root, 'pro.mira/ui/srt-core.js')).href;
const fnUrl = pathToFileURL(path.join(root, 'pro.mira/functions.js')).href;

await import(coreUrl);
const core = globalThis.SrtCore;
const fn = await import(fnUrl);

let failed = 0;
let passed = 0;
function ok(cond, label, extra) {
  if (cond) { passed += 1; return; }
  failed += 1;
  console.log('FAIL  ' + label + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
}
function eq(actual, expected, label) {
  ok(actual === expected, label, { actual, expected });
}

const sampleZh = await readFile(path.join(root, 'samples/demo-zh.srt'), 'utf8');
const sampleBi = await readFile(path.join(root, 'samples/demo-bilingual.srt'), 'utf8');

// ---- demo-zh.srt ----
{
  const res = core.inspect(sampleZh);
  const byCode = {};
  for (const it of res.issues) byCode[it.code] = (byCode[it.code] || 0) + 1;
  eq(res.stats.cues, 26, 'demo-zh cue count');
  eq(res.stats.counts.error, 1, 'demo-zh errors');
  eq(res.stats.counts.warning, 9, 'demo-zh warnings');
  eq(res.stats.counts.info, 2, 'demo-zh infos');
  eq(res.stats.problemCues, 11, 'demo-zh problem cues');
  eq(byCode.overlap, 1, 'overlap');
  eq(byCode['line-width'], 3, 'line-width');
  eq(byCode.cps, 1, 'cps');
  eq(byCode['too-short'], 1, 'too-short');
  eq(byCode['too-long'], 1, 'too-long');
  eq(byCode.index, 1, 'index');
  eq(byCode.empty, 1, 'empty');
  eq(byCode['missing-blank'], 1, 'missing-blank');
  eq(byCode.whitespace, 1, 'whitespace');
  eq(byCode.duplicate, 1, 'duplicate');
  eq(res.stats.groupCounts.time, 3, 'group time');
  eq(res.stats.groupCounts.layout, 3, 'group layout');
  eq(res.stats.groupCounts.speed, 3, 'group speed');
  eq(res.stats.groupCounts.text, 3, 'group text');
  const c9 = res.issues.find((it) => it.code === 'overlap');
  eq(c9.cue, 9, 'overlap on cue 9');
  eq(res.cues[8].start, 18600, 'cue 9 start');
  eq(res.cues[25].ordinal, 26, 'recovered cue 26');
  eq(res.cues[25].text, '拜拜！', 'recovered cue 26 text');
  ok(res.stats.maxCps > 20 && res.stats.maxCps < 21, 'demo-zh max cps around 20.8', res.stats.maxCps);
  eq(res.stats.maxCpsCue, 4, 'max cps cue');
  ok(res.stats.avgCps > 4 && res.stats.avgCps < 8, 'demo-zh avg cps is plausible', res.stats.avgCps);
  console.log('demo-zh.srt  ' + JSON.stringify({
    cues: res.stats.cues, avgCps: +res.stats.avgCps.toFixed(2), maxCps: +res.stats.maxCps.toFixed(2),
    maxCpsCue: res.stats.maxCpsCue, counts: res.stats.counts, problemCues: res.stats.problemCues,
    span: core.formatSpan(res.stats.spanMs)
  }));
}

// ---- demo-bilingual.srt ----
{
  const res = core.inspect(sampleBi);
  eq(res.stats.cues, 6, 'bilingual cue count');
  eq(res.stats.counts.error, 0, 'bilingual errors');
  eq(res.stats.counts.warning, 0, 'bilingual warnings: ' + JSON.stringify(res.issues));
  eq(res.stats.counts.info, 0, 'bilingual infos');
  for (const cue of res.cues) {
    ok(cue.cols.every((c) => c <= core.LIMITS.maxCols), 'bilingual cue ' + cue.ordinal + ' width', cue.cols);
    ok(cue.cps.every((c, i) => c <= (core.hasWideScript(cue.cleanLines[i]) ? core.LIMITS.wideCps : core.LIMITS.latinCps)), 'bilingual cue ' + cue.ordinal + ' cps', cue.cps);
  }
  console.log('demo-bilingual.srt  ' + JSON.stringify({
    cues: res.stats.cues, avgCps: +res.stats.avgCps.toFixed(2), maxCps: +res.stats.maxCps.toFixed(2), counts: res.stats.counts
  }));
}

// ---- parser edge cases ----
{
  const bomCrlf = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\n第一行\r\n第二行\r\n\r\n2\r\n0:00:03,5 --> 0:00:05.250\r\n短\r\n';
  const parsed = core.parseSrt(bomCrlf);
  eq(parsed.cues.length, 2, 'BOM + CRLF + tolerant time');
  eq(parsed.cues[0].start, 1000, 'first start');
  eq(parsed.cues[0].end, 3000, 'first end');
  eq(parsed.cues[1].start, 3500, 'short minutes / one-digit second');
  eq(parsed.cues[1].end, 5250, 'dot milliseconds');
  eq(parsed.cues[1].declared, 2, 'declared index');

  const broken = core.inspect('这段没有时间码\n只是个段落\n\n1\n00:00:01,000 --> 00:00:02,500\n正常一条');
  eq(broken.stats.cues, 2, 'broken block still listed');
  eq(broken.cues[0].broken, true, 'broken flagged');
  eq(broken.issues.filter((i) => i.code === 'parse').length, 1, 'parse issue');
  eq(broken.issues.filter((i) => i.code === 'index').length, 1, 'index warning for cue 2');
  eq(broken.stats.counts.error, 1, 'broken counts as one error');

  const order = core.inspect('1\n00:00:05,000 --> 00:00:04,000\n倒置\n\n2\n00:00:03,000 --> 00:00:06,000\n重叠');
  const codes = order.issues.map((i) => i.code);
  ok(codes.includes('time-order'), 'time-order detected');
  ok(codes.includes('overlap'), 'overlap detected for inverted predecessor');

  const latin = core.inspect('1\n00:00:00,000 --> 00:00:01,000\nabcdefghijklmnopqrstuvwx\n\n2\n00:00:02,000 --> 00:00:03,000\n中文十个字一共十个字\n\n3\n00:00:04,000 --> 00:00:05,000\n甲\n乙\n丙');
  const latinCodes = latin.issues.map((i) => i.code + '@' + i.cue);
  ok(latinCodes.includes('cps@1'), 'latin 24 chars in 1s is over 20 cps');
  ok(latinCodes.includes('cps@2'), '10 CJK chars in 1s is over 9 cps');
  ok(latinCodes.includes('line-count@3'), 'three lines flagged');
  eq(latin.cues[0].cols[0], 24, 'latin columns');
  eq(latin.cues[1].cols[0], 20, '10 CJK chars = 20 columns');
  eq(core.lineCols('用 Python 写'), 12, 'mixed columns: 用(2) space(1) Python(6) space(1) 写(2) = 12');
}

// ---- sandboxed function parity ----
{
  const ctx = (text) => ({ artifact: { text: async () => ({ text }) } });
  for (const [label, raw] of [['demo-zh', sampleZh], ['demo-bilingual', sampleBi]]) {
    const local = core.inspect(raw);
    const out = await fn.lintSrt({ handle: 'h1' }, ctx(raw));
    eq(out.cues, local.stats.cues, label + ' fn cues');
    eq(out.issues, local.issues.length, label + ' fn issues');
    eq(out.errors, local.stats.counts.error, label + ' fn errors');
    eq(out.warnings, local.stats.counts.warning, label + ' fn warnings');
    eq(out.infos, local.stats.counts.info, label + ' fn infos');
    eq(out.problemCues, local.stats.problemCues, label + ' fn problemCues');
    ok(Math.abs(out.avgCps - local.stats.avgCps) < 0.011, label + ' fn avgCps', [out.avgCps, local.stats.avgCps]);
    ok(Math.abs(out.maxCps - local.stats.maxCps) < 0.011, label + ' fn maxCps', [out.maxCps, local.stats.maxCps]);
    ok(typeof out.message === 'string' && out.message.length > 0, label + ' fn message');
    console.log('lintSrt ' + label + ' → ' + out.message);
    if (label === 'demo-zh') console.log('top issues:', out.top.slice(0, 4));
  }
  const empty = await fn.lintSrt({ handle: 'h' }, ctx('   \n  '));
  ok(/空/.test(empty.message), 'empty file message');
  const noHandle = await fn.lintSrt({}, ctx(''));
  ok(/句柄/.test(noHandle.message), 'missing handle message');
}

// ---- sandbox constraints ----
{
  const fnSrc = await readFile(path.join(root, 'pro.mira/functions.js'), 'utf8');
  const coreSrc = await readFile(path.join(root, 'pro.mira/ui/srt-core.js'), 'utf8');
  ok(!/import/.test(fnSrc), 'functions.js never contains the word import');
  ok(!/\bexport\b/.test(coreSrc) && !/\bimport\b/.test(coreSrc), 'srt-core.js is a classic script');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
