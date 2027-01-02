// Renders assets/icon.svg into the two pictures the Android app needs, with
// headless Chrome or Edge, the way make-icon.mjs makes the desktop one:
//
//   android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png
//     The mark's two arms alone, on nothing, small enough to stay inside the
//     circle a launcher may crop an icon to. The navy behind them is a colour
//     in the app's resources.
//   android/store/icon-512.png
//     The whole mark, square to the corners, which is what Google Play asks
//     for: it rounds the corners itself.
//
// Usage: node scripts/make-android-icon.mjs
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const svg = readFileSync(path.join(root, 'assets', 'icon.svg'), 'utf8');

/** An adaptive icon is 108 units across, and only the middle 66 are sure to show. */
const ARMS = 0.8;

const open = /<svg\b[^>]*>/.exec(svg)?.[0];
if (!open) throw new Error('assets/icon.svg has no <svg> element.');
const sized = (size) =>
  open.replace(/width="\d+"/, `width="${size}"`).replace(/height="\d+"/, `height="${size}"`);
const inside = svg.slice(svg.indexOf(open) + open.length, svg.lastIndexOf('</svg>'));

// The arms are everything but the plate they lie on and its rim.
const arms = inside.replace(/<rect\b[^>]*\/>/g, '');
const foreground = `${sized(432)}<g transform="translate(512 512) scale(${ARMS}) translate(-512 -512)">${arms}</g></svg>`;

// The plate without its round corners or its rim.
const square = inside
  .replace(/<rect\b[^>]*stroke=[^>]*\/>/g, '')
  .replace(/(<rect\b[^>]*?)\s+rx="\d+"/, '$1');
const store = `${sized(512)}${square}</svg>`;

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

const render = (picture, size, out) => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0;background:transparent}svg{display:block}
</style></head><body>${picture}</body></html>`;
  const page = path.join(root, 'assets', '_android_icon.html');
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(page, html);
  try {
    execFileSync(browser, [
      '--headless',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--default-background-color=00000000',
      `--window-size=${size},${size}`,
      `--screenshot=${out}`,
      `file:///${page.replace(/\\/g, '/')}`,
    ]);
  } finally {
    unlinkSync(page);
  }
  console.log('Wrote', path.relative(root, out));
};

render(
  foreground,
  432,
  path.join(root, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png'),
);
render(store, 512, path.join(root, 'android/store/icon-512.png'));
