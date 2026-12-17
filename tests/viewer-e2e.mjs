// End-to-end DOM check for pro.mira/ui/viewer.html using headless Chrome's --dump-dom.
// No dependencies. Run: node tests/viewer-e2e.mjs   (skips cleanly when no Chrome/Edge is found)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const build = path.join(root, '_build');
const sample = await readFile(path.join(root, 'samples/demo-zh.srt'), 'utf8');
const viewer = await readFile(path.join(root, 'pro.mira/ui/viewer.html'), 'utf8');
const core = await readFile(path.join(root, 'pro.mira/ui/srt-core.js'), 'utf8');

function findChrome() {
  const list = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return list.find((p) => existsSync(p)) || null;
}
const chrome = findChrome();
if (!chrome) {
  console.log('viewer-e2e: skipped (no Chrome/Edge found)');
  process.exit(0);
}

const mock = `<script>
(function () {
  var current = ${JSON.stringify(sample)};
  window.__setText = function (t) { current = t; };
  window.space = {
    artifact: {
      meta: function () { return { name: 'demo-zh.srt', size: current.length, mime: 'text/plain', hash: 'demo', mode: 'view' }; },
      text: function () { return Promise.resolve({ text: current }); },
      setSelection: function (s) { window.__selection = s; },
      handoff: function (a, s) { window.__handoff = { action: a, selection: s }; return Promise.resolve(); },
      onChange: function (fn) { window.__onChange = fn; }
    },
    ui: {},
    storage: { get: function () { return Promise.resolve(null); }, set: function () { return Promise.resolve(); } }
  };
})();
<\/script>`;

const testScript = `<pre id="e2e"></pre>
<script>
(function () {
  var results = [];
  function check(name, cond, info) { results.push({ name: name, ok: !!cond, info: info === undefined ? '' : String(info) }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rows() { return Array.prototype.map.call(document.querySelectorAll('.cue'), function (n) { return +n.dataset.o; }); }
  function txt(sel) { var n = document.querySelector(sel); return n ? (n.textContent || '').trim() : ''; }
  function finish() { document.getElementById('e2e').textContent = JSON.stringify(results); }

  (async function () {
    try {
      for (var i = 0; i < 80 && !document.querySelector('.cue'); i++) await sleep(25);
      var R;

      // 1. initial render
      R = rows();
      check('initial: 26 rows', R.length === 26, R.length);
      check('initial: health pills', /错误 1/.test(txt('.health')) && /警告 9/.test(txt('.health')) && /建议 2/.test(txt('.health')), txt('.health'));
      check('initial: 5 filter chips', document.querySelectorAll('.chip').length === 5, document.querySelectorAll('.chip').length);
      check('initial: active chip is all', txt('.chip.active').indexOf('全部条目') === 0 && /26/.test(txt('.chip.active')), txt('.chip.active'));
      check('initial: 11 timeline markers', document.querySelectorAll('.mark').length === 11, document.querySelectorAll('.mark').length);
      check('initial: footer buttons disabled', document.getElementById('fixBtn').disabled && document.getElementById('polishBtn').disabled);
      check('initial: cue 4 has cps badge + 2 issue chips', document.querySelectorAll('.cue[data-o="4"] .ci').length === 2 && /20\\.8/.test(txt('.cue[data-o="4"] .mb')), txt('.cue[data-o="4"] .meta'));
      check('initial: cue 1 has no issue chips', document.querySelectorAll('.cue[data-o="1"] .ci').length === 0);

      // 2. filter by group
      document.querySelector('.chip[data-group="speed"]').click();
      R = rows();
      check('filter speed: rows 4,6,18', R.join(',') === '4,6,18', R.join(','));
      check('filter speed: chip active', /语速与时长/.test(txt('.chip.active')), txt('.chip.active'));
      check('filter speed: problem nav enabled', !document.getElementById('nextBtn').disabled);

      // 3. jump between problems in the filtered view
      document.getElementById('nextBtn').click();
      check('next: selects first problem cue 4', !!document.querySelector('.cue[data-o="4"].selected') && /已选第 4 条/.test(txt('#selInfo')), txt('#selInfo'));
      check('next: footer buttons enabled', !document.getElementById('fixBtn').disabled && !document.getElementById('polishBtn').disabled);
      check('next: selection payload sent', /第 4 条/.test(window.__selection || '') && /原文/.test(window.__selection || ''));
      document.getElementById('nextBtn').click();
      check('next again: cue 6', !!document.querySelector('.cue[data-o="6"].selected') && /已选第 6 条/.test(txt('#selInfo')));
      document.getElementById('prevBtn').click();
      check('prev: back to cue 4', /已选第 4 条/.test(txt('#selInfo')));

      // 4. back to all + only issues
      document.querySelector('.chip[data-group="all"]').click();
      check('chip all: 26 rows', rows().length === 26, rows().length);
      var only = document.getElementById('onlyIssues');
      only.checked = true;
      only.dispatchEvent(new Event('change'));
      R = rows();
      check('only issues: 11 rows', R.join(',') === '3,4,6,9,13,17,18,22,23,24,25', R.join(','));
      only.checked = false;
      only.dispatchEvent(new Event('change'));

      // 5. search
      var search = document.getElementById('search');
      search.value = '周报';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(180);
      R = rows();
      check('search 周报: subset shown', R.length > 0 && R.length < 26, R.join(','));
      check('search 周报: every row mentions it', Array.prototype.every.call(document.querySelectorAll('.cue'), function (n) { return n.textContent.indexOf('周报') !== -1; }));
      search.value = '没有这种文本zzz';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(180);
      check('search no match: empty state', !!document.querySelector('.empty .clearfilters'));
      document.querySelector('.clearfilters').click();
      check('clear filters: 26 rows, search empty', rows().length === 26 && search.value === '');

      // 6. timeline marker click while a filter is active resets filters
      document.querySelector('.chip[data-group="layout"]').click();
      check('filter layout: 3 rows', rows().join(',') === '3,4,13', rows().join(','));
      document.querySelector('.mark[data-o="9"]').click();
      check('marker click: filter reset to all', rows().length === 26 && /全部条目/.test(txt('.chip.active')));
      check('marker click: cue 9 selected', !!document.querySelector('.cue[data-o="9"].selected') && /已选第 9 条/.test(txt('#selInfo')), txt('#selInfo'));
      check('cue 9: error chip rendered', /时间重叠/.test(txt('.cue[data-o="9"] .ci')));

      // 7. handoff from the footer
      document.getElementById('fixBtn').click();
      await sleep(40);
      check('fix handoff: action id', window.__handoff && window.__handoff.action === 'fix-typos', window.__handoff && window.__handoff.action);
      check('fix handoff: payload has cue 9 + issues', /第 9 条/.test(window.__handoff.selection) && /时间重叠/.test(window.__handoff.selection) && /原文/.test(window.__handoff.selection));
      document.getElementById('polishBtn').click();
      await sleep(40);
      check('polish handoff: action id', window.__handoff && window.__handoff.action === 'polish-dialogue', window.__handoff && window.__handoff.action);

      // 8. keyboard navigation between rows
      var row1 = document.querySelector('.cue[data-o="1"]');
      row1.focus();
      row1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      check('keyboard ArrowDown selects next row', !!document.querySelector('.cue[data-o="2"].selected') && /已选第 2 条/.test(txt('#selInfo')));
      document.querySelector('.cue[data-o="2"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      check('keyboard Enter keeps selection', /已选第 2 条/.test(txt('#selInfo')));

      // 9. rules dialog
      document.getElementById('helpBtn').click();
      check('modal opens with 8 rules', !document.getElementById('overlay').hidden && document.querySelectorAll('.rule').length === 8, document.querySelectorAll('.rule').length);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      check('Escape closes modal', document.getElementById('overlay').hidden);

      // 10. reload paths: empty file, unparseable file, then back to the sample
      window.__setText('   \\n  ');
      window.__onChange();
      await sleep(120);
      check('empty file state', txt('.empty b') === '这个字幕文件是空的', txt('.empty b'));
      window.__setText('只有文字，没有任何时间码');
      window.__onChange();
      await sleep(120);
      check('unparseable file: one parse-error row', rows().join(',') === '1' && /无法解析/.test(txt('.cue[data-o="1"] .ci')) && /错误 1/.test(txt('.health')), txt('.cue[data-o="1"]'));
      window.__setText(${JSON.stringify(sample)});
      window.__onChange();
      await sleep(150);
      check('recovered after reload', rows().length === 26, rows().length);
    } catch (err) {
      check('script completed without exception', false, (err && err.stack) || err);
    }
    finish();
  })();
})();
<\/script>`;

let html = viewer;
html = html.replace('<script src="srt-core.js"></script>', mock + '\n<script>\n' + core + '\n</script>');
html = html.replace('</body>', testScript + '\n</body>');

await mkdir(build, { recursive: true });
const page = path.join(build, 'e2e.html');
await writeFile(page, html);

const args = [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,900', '--virtual-time-budget=12000', '--dump-dom',
  `--user-data-dir=${path.join(build, 'chrome-profile-e2e')}`,
  'file:///' + page.replace(/\\/g, '/')
];
const out = execFileSync(chrome, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const m = /<pre id="e2e">([\s\S]*?)<\/pre>/.exec(out);
if (!m) {
  console.log('viewer-e2e: could not find results in DOM dump');
  process.exit(1);
}
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
let results;
try {
  results = JSON.parse(decode(m[1]));
} catch (err) {
  console.log('viewer-e2e: bad JSON', m[1].slice(0, 300));
  process.exit(1);
}
let failed = 0;
for (const r of results) {
  if (r.ok) continue;
  failed += 1;
  console.log('FAIL  ' + r.name + (r.info ? '  → ' + r.info : ''));
}
console.log('viewer-e2e: ' + (results.length - failed) + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
