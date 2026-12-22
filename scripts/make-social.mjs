// Renders the social preview card (public/social-preview.png, 1280x640) from
// the icon and four toy screenshots, using headless Chrome or Edge, so the card
// is reproducible from source like the icon. GitHub shows it when the repo is
// linked; the built site points its og:image at it.
//
// Usage: node scripts/make-social.mjs
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const W = 1280;
const H = 640;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const svg = readFileSync(path.join(root, 'assets', 'icon.svg'), 'utf8');
const shot = (name) =>
  `file:///${path.join(root, 'docs', 'media', `${name}.png`).replace(/\\/g, '/')}`;
const toys = ['sand-table', 'lava-lamp', 'newtons-cradle', 'spinner'];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
  body{background:radial-gradient(900px 600px at 20% 30%,#18202e,#0b0d12 70%);
    font-family:'Inter','Segoe UI',system-ui,sans-serif;color:#e6e9f0;display:flex;align-items:center}
  .left{width:590px;padding-left:84px;box-sizing:border-box}
  .mark svg{width:132px;height:132px;display:block}
  h1{margin:28px 0 0;font-size:88px;font-weight:700;letter-spacing:-0.03em;line-height:1}
  p{margin:18px 0 0;font-size:25px;line-height:1.35;color:#8b94a7}
  p b{color:#5cc4ee;font-weight:600}
  .grid{display:grid;grid-template-columns:300px 300px;gap:18px;margin-left:6px}
  .grid div{width:300px;height:220px;border-radius:16px;background-size:cover;background-position:center;
    border:1px solid #232936;box-shadow:0 18px 40px rgba(0,0,0,.45)}
</style></head><body>
  <div class="left">
    <div class="mark">${svg}</div>
    <h1>Trinket</h1>
    <p>A desktop shelf of <b>mouse-driven fidget toys</b>, and a small SDK for building your own.</p>
  </div>
  <div class="grid">${toys.map((t) => `<div style="background-image:url('${shot(t)}')"></div>`).join('')}</div>
</body></html>`;

const htmlPath = path.join(root, 'assets', '_social.html');
writeFileSync(htmlPath, html);

const browsers = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const browser = browsers.find((candidate) => existsSync(candidate));
if (!browser) {
  unlinkSync(htmlPath);
  console.error('No Chrome or Edge found for headless rendering.');
  process.exit(1);
}

const out = path.join(root, 'public', 'social-preview.png');
try {
  execFileSync(browser, [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--allow-file-access-from-files',
    `--window-size=${W},${H}`,
    `--screenshot=${out}`,
    `file:///${htmlPath.replace(/\\/g, '/')}`,
  ]);
} finally {
  unlinkSync(htmlPath);
}
console.log('Wrote', path.relative(root, out));
