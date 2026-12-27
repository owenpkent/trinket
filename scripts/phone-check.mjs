// Checks what only a browser can show about Trinket on a phone: where a finger
// lands, and what size a toy is told it is while the phone is being turned.
//
//   npm run build && node scripts/phone-check.mjs
//
// It serves dist/ itself, drives a headless Chrome of its own over the DevTools
// protocol with a phone emulated (small screen, touch, no hover), and stops
// both when it is done. Set CHROME to the browser if it is not found. It exits
// with 1 if a check failed and 2 if it could not finish.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPRIGHT = [390, 844];
const SIDEWAYS = [844, 390];
/** Longer than any one command takes, and short enough to notice a hang. */
const DEADLINE = 20_000;

const chromePath = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) {
  console.error('No Chrome found. Set CHROME to its path.');
  process.exit(2);
}
if (!existsSync(path.join(root, 'dist/index.html'))) {
  console.error('Nothing in dist/. Run npm run build first.');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Both the site and the browser are this run's own, on ports the system picks.
// A fixed port would let a preview left running in another checkout answer in
// place of this build, and the check would pass on the wrong code.
let site;
let SITE;
let chrome;
let socket;
let profile;
let nextId = 1;
const waiting = new Map();
// Why nothing more can be asked of the browser, once that is so.
let lost = null;

/** The browser is gone or deaf: everything still waiting on it fails now. */
function lose(why) {
  if (lost) return;
  lost = new Error(why);
  for (const { reject, timer } of waiting.values()) {
    clearTimeout(timer);
    reject(lost);
  }
  waiting.clear();
}

function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    if (lost) {
      reject(lost);
      return;
    }
    const id = nextId++;
    const timer = setTimeout(() => lose(`No answer to ${method} in ${DEADLINE / 1000}s`), DEADLINE);
    waiting.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
}

/** Serve dist/ and start a headless Chrome, and connect to it. */
async function start() {
  site = await preview({
    root,
    logLevel: 'silent',
    preview: { port: 0, host: '127.0.0.1', open: false },
  });
  SITE = `http://127.0.0.1:${site.httpServer.address().port}`;

  profile = mkdtempSync(path.join(os.tmpdir(), 'trinket-phone-'));
  chrome = spawn(
    chromePath,
    [
      '--headless',
      '--disable-gpu',
      '--enable-unsafe-swiftshader',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  chrome.on('exit', () => lose('Chrome exited'));

  // Chrome writes the port it was given, and the path to ask on, to its profile.
  const told = path.join(profile, 'DevToolsActivePort');
  const since = Date.now();
  while (!existsSync(told) || readFileSync(told, 'utf8').split('\n').length < 2) {
    if (lost) throw lost;
    if (Date.now() - since > DEADLINE) throw new Error('Chrome did not start');
    await sleep(100);
  }
  const [port, where] = readFileSync(told, 'utf8').split('\n');
  socket = new WebSocket(`ws://127.0.0.1:${port.trim()}${where.trim()}`);
  socket.onclose = () => lose('The connection to Chrome closed');
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const asked = waiting.get(message.id);
    if (!asked) return;
    waiting.delete(message.id);
    clearTimeout(asked.timer);
    if (message.error) asked.reject(new Error(JSON.stringify(message.error)));
    else asked.resolve(message.result);
  };
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => {
      lose('The connection to Chrome failed');
      reject(lost);
    };
  });
  socket.onerror = () => lose('The connection to Chrome broke');
}

/** Stop what was started here, and only that. */
async function stop() {
  if (socket) {
    socket.onclose = null;
    socket.close();
  }
  chrome?.kill();
  await site?.close();
  if (!profile) return;
  await sleep(500);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Chrome can keep hold of its profile a moment longer than this waits.
  }
}

/**
 * Runs in the page before anything of Trinket's. Each tab starts from empty
 * storage, and every size the canvas is ever given is written down.
 */
const beforeThePage = (storage) => `
  if (!sessionStorage.getItem('phone-check')) {
    sessionStorage.setItem('phone-check', '1');
    localStorage.clear();
  }
  ${storage === 'refuses' ? "Storage.prototype.setItem = () => { throw new Error('full'); };" : ''}
  ${storage === 'blocked' ? "Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });" : ''}
  window.sizes = [];
  let last = '';
  new MutationObserver(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    const size = canvas.width + 'x' + canvas.height;
    if (size !== last) window.sizes.push(size);
    last = size;
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['width', 'height'] });
`;

/** A phone with one toy open, or with `mouse`, a small window on a desk. */
async function openPhone(toy, [width, height], storage = 'works', mouse = false) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const to = (method, params) => send(method, params, sessionId);
  const size = (w, h) =>
    to('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: !mouse,
    });
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await to('Runtime.evaluate', {
      expression,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`${expression}: ${exceptionDetails.text}`);
    return result.value;
  };

  await to('Page.enable');
  await size(width, height);
  if (!mouse) {
    await to('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await to('Emulation.setEmulatedMedia', {
      features: [
        { name: 'hover', value: 'none' },
        { name: 'pointer', value: 'coarse' },
      ],
    });
  }
  await to('Page.addScriptToEvaluateOnNewDocument', { source: beforeThePage(storage) });
  await to('Page.navigate', { url: `${SITE}/#/${toy}` });
  await sleep(1500);

  return {
    evaluate,
    panel: () => evaluate("document.querySelector('.stage').dataset.panel"),
    route: () => evaluate('location.hash'),
    /** The sizes the canvas has been given since this was last asked. */
    sizes: () => evaluate('window.sizes.splice(0)'),
    async turn([w, h]) {
      await size(w, h);
      await sleep(700);
    },
    async pick(label) {
      await evaluate(
        `[...document.querySelectorAll('.panel-switch button')].find((b) => b.textContent === '${label}').click()`,
      );
      await sleep(300);
    },
    /** A fingertip, which is wider than a point and lands on what is nearest. */
    async tap(x, y, radius = 12) {
      const finger = { x, y, radiusX: radius, radiusY: radius, force: 1 };
      await to('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
      await to('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(500);
    },
    /** Tap the middle of whatever the selector finds. */
    async tapOn(selector) {
      const [x, y] = await evaluate(
        `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`,
      );
      await this.tap(x, y);
    },
    /**
     * Fingers moved in step from where each starts to where each ends. One
     * list of [fromX, fromY, toX, toY] for each finger, down in that order.
     */
    async fingers(...paths) {
      return this.fingersIn(12, 30, ...paths);
    },
    /** The same in a given number of steps, with a wait between them. */
    async fingersIn(steps, wait, ...paths) {
      return this.fingersAfter(0, steps, wait, ...paths);
    },
    /**
     * The same after a first move of only so many pixels: a slow start, which
     * was once enough to have a drag taken for the wheel.
     */
    async fingersAfter(lead, steps, wait, ...paths) {
      const [fromX, fromY, toX, toY] = paths[0];
      const slow = lead / Math.hypot(toX - fromX, toY - fromY);
      const at = (t) =>
        paths.map(([fromX, fromY, toX, toY], id) => ({
          id,
          x: fromX + (toX - fromX) * t,
          y: fromY + (toY - fromY) * t,
          radiusX: 12,
          radiusY: 12,
          force: 1,
        }));
      for (let down = 1; down <= paths.length; down++) {
        await to('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: at(0).slice(0, down),
        });
        await sleep(40);
      }
      if (lead > 0) {
        await to('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(slow) });
        await sleep(wait);
      }
      for (let step = 1; step <= steps; step++) {
        await to('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: at(slow + ((1 - slow) * step) / steps),
        });
        await sleep(wait);
      }
      await to('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(300);
    },
    /** A finger held on whatever the selector finds, for so long. */
    async hold(selector, ms) {
      const [x, y] = await evaluate(
        `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`,
      );
      const finger = { x, y, radiusX: 12, radiusY: 12, force: 1 };
      await to('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
      await sleep(ms);
      await to('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(200);
    },
    /** Enter, pressed with whatever the selector finds in focus. */
    async enterOn(selector) {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
      await to('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
      await to('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      await sleep(200);
    },
    /** What the panel shows for a control, as a number. */
    reading: (label) =>
      evaluate(
        `(() => { const row = [...document.querySelectorAll('.panel-row, .panel-dial, .panel *')].find((e) => e.children.length < 4 && e.textContent.trim().startsWith(${JSON.stringify(label)})); return row ? Number(row.textContent.replace(/[^0-9.]/g, '')) : null; })()`,
      ),
    /**
     * How rough the picture is in a small square, as the spread of its
     * brightness: raked sand is ridged, and smoothed sand is nearly flat.
     */
    rough: (x, y) =>
      evaluate(
        `(() => { const c = document.querySelector('canvas'); const k = c.width / c.getBoundingClientRect().width; const d = c.getContext('2d').getImageData((${x} - 15) * k, (${y} - 15) * k, 30 * k, 30 * k).data; let n = 0, sum = 0, squares = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; n++; sum += v; squares += v * v; } return Math.round(Math.sqrt(squares / n - (sum / n) ** 2)); })()`,
      ),
    async reload() {
      await to('Page.reload');
      await sleep(1500);
    },
    close: () => send('Target.closeTarget', { targetId }),
  };
}

const failures = [];
function expect(what, got, wanted) {
  const ok = JSON.stringify(got) === JSON.stringify(wanted);
  console.log(
    `${ok ? '  ok  ' : '  FAIL'} ${what}${ok ? '' : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(wanted)}`}`,
  );
  if (!ok) failures.push(what);
}

const checks = {
  // Toys with buttons of their own keep the top 60px clear for the bar (see
  // docs/TOY_API.md). Drawing Gears has its first row right under that. A
  // browser sends a fingertip to the nearest thing that answers a click, so a
  // tap there went to Shelf, and the drawing was lost. The bar keeps to its
  // 60px, and the canvas answers a click, so a tap stays with what is under
  // the middle of the finger, however wide the finger.
  async 'a tap on a toy button under the bar stays with the toy'() {
    for (const [name, screen] of [
      ['upright', UPRIGHT],
      ['sideways', SIDEWAYS],
    ]) {
      const bar = await openPhone('drawing-gears', screen);
      const bottom = await bar.evaluate(
        "Math.round(document.querySelector('.chrome-bar').getBoundingClientRect().bottom)",
      );
      expect(`${name}: the bar ends inside the 60px the toys leave it`, bottom <= 60, true);
      await bar.close();
      // The middle of Gears, its top edge, and a wider finger a little lower.
      for (const [y, radius] of [
        [72, 12],
        [61, 12],
        [65, 16],
      ]) {
        const phone = await openPhone('drawing-gears', screen);
        await phone.tap(32, y, radius);
        expect(
          `${name}: tapping Gears at 32, ${y} with a ${radius}px finger leaves the toy open`,
          await phone.route(),
          '#/drawing-gears',
        );
        await phone.close();
      }
      const phone = await openPhone('drawing-gears', screen);
      await phone.tapOn('.chrome-back');
      expect(`${name}: and a tap on Shelf still goes to the shelf`, await phone.route(), '#/');
      await phone.close();
    }
  },

  // A finger has no right button and no wheel. A toy says what it does with
  // them, and then the shell's buttons and two fingers on the toy both stand in.
  async 'a finger has the wheel and the right button'() {
    const phone = await openPhone('zen-garden', UPRIGHT);
    const shown = "getComputedStyle(document.querySelector('.finger-keys')).display";
    expect('the keys are shown on a touch screen', await phone.evaluate(shown), 'flex');

    const width = await phone.reading('Rake width');
    await phone.tapOn('.finger-wheel .finger-key:first-child');
    expect('the top key is a notch of the wheel', await phone.reading('Rake width'), width + 1);
    await phone.tapOn('.finger-wheel .finger-key:last-child');
    await phone.tapOn('.finger-wheel .finger-key:last-child');
    expect('and the bottom one a notch back', await phone.reading('Rake width'), width - 1);
    // What a keyboard, a switch or a voice sends: a click with no press before it.
    const up = '.finger-wheel .finger-key:first-child';
    const down = '.finger-wheel .finger-key:last-child';
    await phone.evaluate(`document.querySelector('${up}').click()`);
    await sleep(200);
    expect('a click with no press is a notch too', await phone.reading('Rake width'), width);
    await phone.enterOn(up);
    expect('and so is Enter', await phone.reading('Rake width'), width + 1);
    // Held, it repeats, and letting go adds nothing.
    await phone.hold(down, 800);
    const held = await phone.reading('Rake width');
    expect('a held key repeats', held <= width - 2, true);
    await sleep(700);
    expect('and stops when it is let go', await phone.reading('Rake width'), held);

    await phone.fingers([170, 150, 120, 150], [230, 150, 320, 150]);
    expect(
      'two fingers moved apart roll the wheel',
      (await phone.reading('Rake width')) > held,
      true,
    );

    // The garden starts raked in lines. Each of these goes through a square of
    // it that is clear of the stones and that nothing else has touched.
    const ridged = await phone.rough(90, 100);
    await phone.fingers([30, 100, 150, 100]);
    expect(
      'one finger rakes, and leaves the sand ridged',
      (await phone.rough(90, 100)) > ridged / 2,
      true,
    );
    await phone.tapOn('.finger-swap');
    await phone.fingers([30, 170, 150, 170]);
    expect(
      'with the switch on, one finger smooths',
      (await phone.rough(90, 170)) < ridged / 2,
      true,
    );
    await phone.tapOn('.finger-swap');
    const before = await phone.reading('Rake width');
    await phone.fingers([130, 500, 360, 500], [130, 540, 360, 540]);
    expect(
      'with it off, two fingers together smooth',
      (await phone.rough(250, 500)) < ridged / 2,
      true,
    );
    expect('and roll no wheel doing it', await phone.reading('Rake width'), before);
    // Fast, so that each finger has gone a long way before the other is heard from.
    const untouched = await phone.rough(250, 455);
    await phone.fingersIn(6, 40, [130, 455, 322, 455], [130, 415, 322, 415]);
    expect(
      'a brisk two-finger drag smooths as a slow one does',
      (await phone.rough(250, 455)) < untouched / 2,
      true,
    );
    expect('and rolls no wheel either', await phone.reading('Rake width'), before);
    await phone.close();

    // Four pixels and then 32 at a step: the start that was read as the wheel
    // while each report was judged as it came.
    const slow = await openPhone('zen-garden', UPRIGHT);
    const rake = await slow.reading('Rake width');
    const plain = await slow.rough(250, 500);
    await slow.fingersAfter(4, 6, 40, [130, 500, 326, 500], [130, 540, 326, 540]);
    expect(
      'a two-finger drag that starts slowly smooths too',
      (await slow.rough(250, 500)) < plain / 2,
      true,
    );
    expect('and rolls no wheel', await slow.reading('Rake width'), rake);
    await slow.close();

    const desk = await openPhone('zen-garden', [900, 700], 'works', true);
    expect('with a mouse there are no keys', await desk.evaluate(shown), 'none');
    await desk.close();
  },

  // A toy told a size it will not keep can be changed by it for good: Lava
  // Lamp squeezed into a strip comes back with every blob the same size.
  async 'a toy is given one new size for a turn, and no size in between'() {
    for (const [toy, upright, sideways] of [
      ['lava-lamp', '390x498', '588x390'],
      ['spinner', '390x596', '588x390'],
    ]) {
      const phone = await openPhone(toy, UPRIGHT);
      expect(`${toy}: opens upright`, await phone.sizes(), [upright]);
      await phone.turn(SIDEWAYS);
      expect(`${toy}: turned over`, await phone.sizes(), [sideways]);
      await phone.turn(UPRIGHT);
      expect(`${toy}: and back`, await phone.sizes(), [upright]);
      await phone.close();
    }
    // A dock both ways up, which is as tall as its controls need at each width.
    const phone = await openPhone('zen-garden', UPRIGHT);
    await phone.turn(SIDEWAYS);
    await phone.pick('Bar');
    await phone.sizes();
    await phone.turn(UPRIGHT);
    expect('zen-garden: a dock to a dock, upright', (await phone.sizes()).length, 1);
    await phone.turn(SIDEWAYS);
    expect('zen-garden: a dock to a dock, sideways', (await phone.sizes()).length, 1);
    await phone.close();
  },

  async 'a style picked one way up is kept for that way up'() {
    const phone = await openPhone('lava-lamp', UPRIGHT);
    await phone.pick('Dials');
    await phone.pick('Bar');
    expect('upright, Dials then Bar', await phone.panel(), 'bar');
    await phone.turn(SIDEWAYS);
    expect('sideways, with nothing picked there', await phone.panel(), 'column');
    await phone.pick('Dials');
    await phone.turn(UPRIGHT);
    expect('upright again: Bar, as picked', await phone.panel(), 'bar');
    await phone.turn(SIDEWAYS);
    expect('sideways again: Dials, as picked', await phone.panel(), 'dials');
    await phone.reload();
    expect('sideways after a reload', await phone.panel(), 'dials');
    await phone.turn(UPRIGHT);
    await phone.reload();
    expect('upright after a reload', await phone.panel(), 'bar');
    await phone.close();
  },

  async 'a pick holds while the toy is open, whatever storage does'() {
    for (const storage of ['refuses', 'blocked']) {
      const phone = await openPhone('spinner', UPRIGHT, storage);
      await phone.pick('Bar');
      await phone.turn([390, 843]);
      expect(`storage ${storage}: a resize the same way up`, await phone.panel(), 'bar');
      await phone.turn(SIDEWAYS);
      await phone.turn(UPRIGHT);
      expect(`storage ${storage}: turned over and back`, await phone.panel(), 'bar');
      await phone.close();
    }
  },
};

let broke = null;
try {
  await start();
  for (const [name, check] of Object.entries(checks)) {
    console.log(name);
    await check();
  }
} catch (error) {
  broke = error;
} finally {
  await stop();
}

if (broke) {
  console.error(`\nStopped: ${broke.message}`);
  process.exit(2);
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll passed');
process.exit(failures.length ? 1 : 0);
