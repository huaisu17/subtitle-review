// Builds the preview/screenshot harness and renders the plugin assets with headless Chrome.
// Run: node scripts/build-assets.mjs   (needs Chrome or Edge installed; set CHROME_PATH to override)
import { readFile, writeFile, mkdir, stat, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const build = path.join(root, '_build');
const assets = path.join(root, 'pro.mira', 'assets');

const theme = {
  light: `--background:#f7f6f9;--foreground:#1c1b22;--card:#ffffff;--muted-foreground:#6b6878;--border:#e7e4ee;--primary:#5b4be8;--primary-foreground:#ffffff;--accent:#efedff;--secondary:#f1eff6;--font-sans:"Segoe UI","Microsoft YaHei","PingFang SC",system-ui,sans-serif;--font-mono:"Cascadia Mono","Cascadia Code",Consolas,"SFMono-Regular",monospace;`,
  dark: `--background:#15141b;--foreground:#eceaf3;--card:#1c1b24;--muted-foreground:#9a96ab;--border:#2c2a38;--primary:#9182ff;--primary-foreground:#14121f;--accent:#282343;--secondary:#24222e;--font-sans:"Segoe UI","Microsoft YaHei","PingFang SC",system-ui,sans-serif;--font-mono:"Cascadia Mono","Cascadia Code",Consolas,"SFMono-Regular",monospace;`
};

const sample = await readFile(path.join(root, 'samples/demo-zh.srt'), 'utf8');
const viewer = await readFile(path.join(root, 'pro.mira/ui/viewer.html'), 'utf8');
const coreSrc = await readFile(path.join(root, 'pro.mira/ui/srt-core.js'), 'utf8');

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error('No Chrome/Edge found; set CHROME_PATH');
}
const chrome = findChrome();

function innerPage(themeName, scenario) {
  const mock = `<script>
window.space = {
  artifact: {
    meta: function () { return { name: 'demo-zh.srt', size: ${sample.length}, mime: 'text/plain', hash: 'demo', mode: 'view' }; },
    info: function () { return Promise.resolve({ name: 'demo-zh.srt', size: ${sample.length}, mime: 'text/plain', hash: 'demo' }); },
    text: function () { return Promise.resolve({ text: ${JSON.stringify(sample)} }); },
    setSelection: function (s) { window.__selection = s; },
    handoff: function (a, s) { window.__handoff = { action: a, selection: s }; return Promise.resolve(); },
    onChange: function (fn) { window.__onChange = fn; }
  },
  ui: {},
  storage: { get: function () { return Promise.resolve(null); }, set: function () { return Promise.resolve(); } }
};
<\/script>`;

  const scenarioJs = scenario === 'none' ? '' : `<script>
(function () {
  function ready(fn) {
    var n = 0;
    (function tick() {
      if (document.querySelector('.cue') || n > 60) fn();
      else { n += 1; setTimeout(tick, 40); }
    })();
  }
  ready(function () {
    ${scenario}
  });
})();
<\/script>`;

  let html = viewer;
  html = html.replace('</head>', '<style>:root{' + theme[themeName] + '}</style>\n</head>');
  // Mira's packer inlines local scripts, so the preview does the same before embedding.
  html = html.replace('<script src="srt-core.js"></script>', mock + '\n<script>\n' + coreSrc + '\n</script>');
  html = html.replace('</body>', scenarioJs + '\n</body>');
  return html;
}

function wrapperPage(inner, themeName) {
  const bg = themeName === 'dark'
    ? 'linear-gradient(135deg,#17151f 0%,#221d2e 55%,#11121a 100%)'
    : 'linear-gradient(135deg,#f1ecff 0%,#fbf6e9 55%,#f2eeff 100%)';
  const shadow = themeName === 'dark'
    ? '0 30px 80px rgba(0,0,0,.55), 0 6px 18px rgba(0,0,0,.35)'
    : '0 30px 70px rgba(64,45,130,.18), 0 6px 18px rgba(64,45,130,.10)';
  const chromeBg = themeName === 'dark' ? '#221f2c' : '#fbfaf7';
  const chromeFg = themeName === 'dark' ? '#b9b4cc' : '#6c677f';
  const border = themeName === 'dark' ? 'rgba(255,255,255,.08)' : 'rgba(40,30,80,.10)';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;}
  body{background:${bg};padding:26px;box-sizing:border-box;display:flex;}
  .win{flex:1;min-width:0;display:flex;flex-direction:column;border-radius:14px;overflow:hidden;border:1px solid ${border};box-shadow:${shadow};background:#fff;}
  .chrome{flex:none;height:34px;display:flex;align-items:center;gap:7px;padding:0 13px;background:${chromeBg};border-bottom:1px solid ${border};font:12px/1 "Segoe UI","Microsoft YaHei",sans-serif;color:${chromeFg};}
  .dot{width:11px;height:11px;border-radius:99px;display:inline-block;}
  .d1{background:#ff5f57}.d2{background:#febc2e}.d3{background:#28c840}
  .t{margin-left:8px;letter-spacing:.01em;}
  iframe{flex:1;border:0;width:100%;display:block;background:#fff;}
  </style></head><body>
  <div class="win">
    <div class="chrome"><i class="dot d1"></i><i class="dot d2"></i><i class="dot d3"></i><span class="t">demo-zh.srt</span></div>
    <iframe id="frame"></iframe>
  </div>
  <script>document.getElementById('frame').srcdoc = ${JSON.stringify(inner).replace(/</g, '\\u003c')};<\/script>
  </body></html>`;
}

const scenarios = {
  cover: { theme: 'light', js: '' },
  shot1: { theme: 'light', js: '' },
  shot2: {
    theme: 'light',
    js: `
      var only = document.getElementById('onlyIssues');
      only.checked = true;
      only.dispatchEvent(new Event('change'));
      var cue = document.querySelector('.cue[data-o="4"]');
      if (cue) { cue.click(); cue.scrollIntoView({ block: 'start' }); }`
  },
  shot3: {
    theme: 'dark',
    js: `
      var cue = document.querySelector('.cue[data-o="9"]');
      if (cue) { cue.click(); cue.scrollIntoView({ block: 'center' }); }`
  }
};

async function shoot(htmlPath, outPath, width, height, transparent) {
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--force-device-scale-factor=1', `--window-size=${width},${height}`, '--virtual-time-budget=6000',
    `--screenshot=${outPath}`, `--user-data-dir=${path.join(build, 'chrome-profile')}`
  ];
  if (transparent) args.push('--default-background-color=00000000');
  args.push('file:///' + htmlPath.replace(/\\/g, '/'));
  execFileSync(chrome, args, { stdio: 'ignore' });
}

await mkdir(build, { recursive: true });
await mkdir(assets, { recursive: true });

async function info(file) {
  const st = await stat(file);
  return (st.size / 1024).toFixed(1) + ' KB';
}

// 1. Screenshots composed inside a soft window frame
for (const [name, sc] of Object.entries(scenarios)) {
  const inner = innerPage(sc.theme, sc.js);
  const pagePath = path.join(build, name + '.html');
  await writeFile(pagePath, wrapperPage(inner, sc.theme));
  const out = name === 'cover' ? path.join(assets, 'cover.png') : path.join(assets, name.replace('shot', 'shot-') + '.png');
  await shoot(pagePath, out, 1280, 720, false);
  console.log(name.padEnd(6), await info(out));
}

// 2. Icon (transparent background, 256 x 256)
const iconHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:256px;height:256px;background:transparent}
svg{display:block}
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7664ff"/>
      <stop offset="1" stop-color="#4938d4"/>
    </linearGradient>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="5" stdDeviation="6" flood-color="#1d1450" flood-opacity="0.28"/>
    </filter>
  </defs>
  <rect x="10" y="10" width="236" height="236" rx="54" fill="url(#g)"/>
  <rect x="46" y="82" width="142" height="20" rx="10" fill="#ffffff" opacity="0.96"/>
  <rect x="46" y="116" width="100" height="20" rx="10" fill="#ffffff" opacity="0.72"/>
  <circle cx="180" cy="176" r="37" fill="#ffffff" filter="url(#s)"/>
  <path d="M162 176.5l12.5 12.5 23-25" fill="none" stroke="#5443e0" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
</body></html>`;
const iconPath = path.join(build, 'icon.html');
await writeFile(iconPath, iconHtml);
const iconOut = path.join(root, 'pro.mira', 'icon.png');
await shoot(iconPath, iconOut, 256, 256, true);
console.log('icon  ', await info(iconOut));

// 3. Phone-width sanity shot (dev only, kept out of pro.mira/assets)
// Chrome on Windows clamps its window width, so the 390 px page runs inside a fixed-size iframe.
const mobileInner = innerPage('light', '');
const mobilePath = path.join(build, 'mobile-frame.html');
await writeFile(mobilePath, `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#fff}
iframe{display:block;width:390px;height:844px;border:0}
</style></head><body><iframe id="f"></iframe>
<script>document.getElementById('f').srcdoc = ${JSON.stringify(mobileInner).replace(/</g, '\\u003c')};<\/script>
</body></html>`);
await shoot(mobilePath, path.join(build, 'mobile.png'), 500, 844, false);
console.log('mobile ', await info(path.join(build, 'mobile.png')));

console.log('Chrome:', chrome);

