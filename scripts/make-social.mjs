// Renders the social preview card (public/social-preview.png, 1280x640) from
// the icon and four toy screenshots, using headless Chrome or Edge, so the card
// is reproducible from source like the icon. GitHub shows it when the repo is
// linked; the built site points its og:image at it.
//
// With --play it renders the same card at 1024x500, with words for a phone, as
// the feature graphic for the Google Play listing
// (android/store/feature-graphic.png).
//
// Usage: node scripts/make-social.mjs [--play]
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const play = process.argv.includes('--play');
const W = play ? 1024 : 1280;
const H = play ? 500 : 640;
// The card is laid out at 640 high and scaled to fit.
const K = H / 640;
const words = play
  ? 'A shelf of <b>fidget toys</b> to pick up, play with and put back.'
  : 'A desktop shelf of <b>mouse-driven fidget toys</b>, and a small SDK for building your own.';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const svg = readFileSync(path.join(root, 'assets', 'icon.svg'), 'utf8');
// Absolute file URLs, because the page is written to a temporary directory.
const shot = (name) => pathToFileURL(path.join(root, 'docs', 'media', `${name}.png`)).href;
const toys = ['sand-table', 'lava-lamp', 'newtons-cradle', 'spinner'];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
  body{background:radial-gradient(900px 600px at 20% 30%,#18202e,#0b0d12 70%);
    font-family:'Inter','Segoe UI',system-ui,sans-serif;color:#e6e9f0}
  .card{zoom:${K};width:${W / K}px;height:640px;display:flex;align-items:center}
  .left{width:590px;padding-left:84px;box-sizing:border-box}
  .mark svg{width:132px;height:132px;display:block}
  h1{margin:28px 0 0;font-size:88px;font-weight:700;letter-spacing:-0.03em;line-height:1}
  p{margin:18px 0 0;font-size:25px;line-height:1.35;color:#8b94a7}
  p b{color:#5cc4ee;font-weight:600}
  .grid{display:grid;grid-template-columns:300px 300px;gap:18px;margin-left:6px}
  .grid div{width:300px;height:220px;border-radius:16px;background-size:cover;background-position:center;
    border:1px solid #232936;box-shadow:0 18px 40px rgba(0,0,0,.45)}
</style></head><body><div class="card">
  <div class="left">
    <div class="mark">${svg}</div>
    <h1>Trinket</h1>
    <p>${words}</p>
  </div>
  <div class="grid">${toys.map((t) => `<div style="background-image:url('${shot(t)}')"></div>`).join('')}</div>
</div></body></html>`;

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
  console.error('No Chrome or Edge found for headless rendering.');
  process.exit(1);
}

const out = play
  ? path.join(root, 'android', 'store', 'feature-graphic.png')
  : path.join(root, 'public', 'social-preview.png');
// Everything is written to a directory of our own, so nothing that was already
// in the repository can be overwritten or deleted, and the previous card is
// replaced only once a new one has been rendered.
const work = mkdtempSync(path.join(os.tmpdir(), 'trinket-social-'));
let failed = false;
try {
  const htmlPath = path.join(work, 'social.html');
  const rendered = path.join(work, 'social-preview.png');
  writeFileSync(htmlPath, html);
  execFileSync(
    browser,
    [
      '--headless',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--allow-file-access-from-files',
      `--user-data-dir=${path.join(work, 'profile')}`,
      `--window-size=${W},${H}`,
      `--screenshot=${rendered}`,
      pathToFileURL(htmlPath).href,
    ],
    { timeout: 60_000, stdio: 'ignore' },
  );
  if (!existsSync(rendered) || statSync(rendered).size === 0) {
    throw new Error('the browser exited without writing a card');
  }
  // The temp directory may be on another drive, where a rename fails, so copy
  // beside the card first and rename within its own directory.
  const staged = `${out}.${process.pid}.tmp`;
  copyFileSync(rendered, staged);
  renameSync(staged, out);
} catch (error) {
  failed = true;
  const stalled = error && error.code === 'ETIMEDOUT';
  console.error(
    stalled
      ? 'The browser did not finish within 60 seconds. The previous card is unchanged.'
      : `Rendering failed: ${error.message}. The previous card is unchanged.`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
if (failed) process.exit(1);
console.log('Wrote', path.relative(root, out));
