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

/** A phone with one toy open. */
async function openPhone(toy, [width, height], storage = 'works') {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const to = (method, params) => send(method, params, sessionId);
  const size = (w, h) =>
    to('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: true,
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
  await to('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await to('Emulation.setEmulatedMedia', {
    features: [
      { name: 'hover', value: 'none' },
      { name: 'pointer', value: 'coarse' },
    ],
  });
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
    async reload() {
      await to('Page.reload');
      await sleep(1500);
    },
    /** An address typed in: nothing sent the reader there. */
    async visit(address) {
      await to('Page.navigate', { url: `${SITE}/${address}` });
      await sleep(1500);
    },
    /** The page and the hash, without the site. */
    where: () => evaluate("location.pathname.split('/').pop() + location.hash"),
    /** How many pages Back has behind it in this tab. */
    behind: async () => (await to('Page.getNavigationHistory')).currentIndex,
    /** The system's Back. */
    async back() {
      const { currentIndex, entries } = await to('Page.getNavigationHistory');
      await to('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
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
  // docs/TOY_API.md). Spiro Gears has its first row right under that. A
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

  // Picking a toy on the shelf holds it up and says what it does, and nothing
  // opens until Play, so a finger can read about a toy as well as a cursor
  // can. Both a toy that is shown as a disc and one that is not.
  async 'a toy on the shelf is picked, read about, and then played'() {
    // The last is a small phone on its side with its browser's bars showing,
    // which leaves the shelf the least height it is ever given.
    for (const [width, height] of [UPRIGHT, [320, 640], SIDEWAYS, [568, 270]]) {
      for (const toy of ['aquarium', 'drawing-gears']) {
        const phone = await openPhone('', [width, height]);
        const pick = `.pick[data-toy="${toy}"]`;
        const name = `${width} wide, ${toy}`;
        await phone.evaluate(
          `document.querySelector('${pick}').scrollIntoView({ block: 'center' })`,
        );
        await phone.tapOn(pick);
        // The shelf scrolls back up to what was picked.
        await sleep(700);
        expect(`${name}: picking it leaves the shelf open`, await phone.route(), '#/');
        expect(
          `${name}: and its name, what it does and Play are all on the screen`,
          await phone.evaluate(`(() => {
            const card = document.querySelector('.case-card.is-held');
            const header = document.querySelector('.shelf-header').getBoundingClientRect();
            const onScreen = (part) => {
              const box = part.getBoundingClientRect();
              return box.height > 0 && box.top >= header.bottom && box.bottom <= innerHeight;
            };
            return [card.dataset.toy, onScreen(card.querySelector('.case-name')),
              onScreen(card.querySelector('.case-blurb')), onScreen(document.querySelector('.case-play'))];
          })()`),
          [toy, true, true, true],
        );
        await phone.tapOn('.case-play');
        expect(`${name}: Play opens it`, await phone.route(), `#/${toy}`);
        await phone.tapOn('.chrome-back');
        expect(
          `${name}: and the shelf is still holding it after`,
          await phone.evaluate("document.querySelector('.case-card.is-held').dataset.toy"),
          toy,
        );
        await phone.tapOn('.case-picture.is-held');
        expect(`${name}: its picture opens it too`, await phone.route(), `#/${toy}`);
        await phone.close();
      }
      const phone = await openPhone('', [width, height]);
      expect(
        `${width} wide: no toy moves the row as it is picked, or is too small to press`,
        await phone.evaluate(`(() => {
          const stage = document.querySelector('.stage');
          const strip = document.querySelector('.shelf-strip');
          const top = () => Math.round(strip.getBoundingClientRect().top + stage.scrollTop);
          const before = top();
          return [...document.querySelectorAll('.pick')].filter((pick) => {
            pick.click();
            return top() !== before || pick.offsetWidth < 44 || pick.offsetHeight < 44;
          }).map((pick) => pick.getAttribute('aria-label'));
        })()`),
        [],
      );
      // The toy being held and Play stay where they are while the row is
      // looked through: the page does not scroll, the row does.
      expect(
        `${width} wide: the page does not scroll, and the row scrolls where it must`,
        await phone.evaluate(`(() => {
          const stage = document.querySelector('.stage');
          const strip = document.querySelector('.shelf-strip');
          const fits = strip.scrollHeight <= strip.clientHeight;
          return [stage.scrollHeight <= stage.clientHeight, stage.scrollWidth <= stage.clientWidth,
            fits || getComputedStyle(strip).overflowY === 'auto'];
        })()`),
        [true, true, true],
      );
      expect(
        `${width} wide: Play is in the same place for every toy`,
        await phone.evaluate(`(() => {
          // Measured the moment each is picked, with the words still fading.
          const tops = [...document.querySelectorAll('.pick')].map((pick) => {
            pick.click();
            return Math.round(document.querySelector('.case-play').getBoundingClientRect().top);
          });
          return new Set(tops).size;
        })()`),
        1,
      );
      // The row fades out at its edges. The toy at its far end, picked and
      // then come back to from playing it, is clear of that both times.
      const clear = `(() => {
        const strip = document.querySelector('.shelf-strip');
        const style = getComputedStyle(strip);
        const row = strip.getBoundingClientRect();
        const pick = document.querySelector('.pick[aria-pressed="true"]');
        const box = pick.getBoundingClientRect();
        return [pick.dataset.toy, box.top >= row.top + parseFloat(style.paddingTop) - 1,
          box.bottom <= row.bottom - parseFloat(style.paddingBottom) + 1];
      })()`;
      const last = await phone.evaluate(
        "[...document.querySelectorAll('.pick')].at(-1).dataset.toy",
      );
      await phone.evaluate("document.querySelector('.shelf-strip').scrollTop = 0");
      await phone.evaluate("[...document.querySelectorAll('.pick')].at(-1).click()");
      expect(
        `${width} wide: the last toy, picked, is clear of the fade`,
        await phone.evaluate(clear),
        [last, true, true],
      );
      await phone.tapOn('.case-play');
      await phone.tapOn('.chrome-back');
      expect(`${width} wide: and still is on coming back from it`, await phone.evaluate(clear), [
        last,
        true,
        true,
      ]);
      // A press that follows a pick at once goes to the toy just picked,
      // anywhere on Play: the words fading in over it rise from over its top
      // edge, and the pictures fading out each open a toy of their own.
      expect(
        `${width} wide: all of Play is the held toy's the moment it is picked`,
        await phone.evaluate(`(() => {
          const picks = [...document.querySelectorAll('.pick')];
          const play = document.querySelector('.case-play');
          const box = play.getBoundingClientRect();
          const middle = box.left + box.width / 2;
          const places = [box.top + 2, box.top + box.height / 2, box.bottom - 2];
          picks[0].click();
          picks[1].click();
          const picture = document.querySelector('.case-picture.is-held');
          const frame = picture.getBoundingClientRect();
          return [
            ...places.map((y) => document.elementFromPoint(middle, y) === play),
            play.getAttribute('href') === '#/' + picks[1].dataset.toy,
            document.elementFromPoint(frame.left + frame.width / 2, frame.top + frame.height / 2)
              ?.closest('.case-picture') === picture,
            picture.getAttribute('href') === '#/' + picks[1].dataset.toy,
          ];
        })()`),
        [true, true, true, true, true, true],
      );
      await phone.close();
    }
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

  // Google Play asks that the privacy page can be reached from inside the app,
  // and the app is this site. On a phone Back is a button: a visit to the page
  // must not leave it anything extra to go through.
  async 'the privacy page is a tap from the shelf, and a tap back to it'() {
    for (const screen of [UPRIGHT, SIDEWAYS]) {
      const phone = await openPhone('', screen);
      const name = `${screen[0]} wide`;
      const behind = await phone.behind();
      for (const trip of ['first', 'second']) {
        await phone.tapOn('.shelf-privacy');
        await sleep(1000);
        expect(
          `${name}, ${trip} visit: Privacy opens the page`,
          await phone.where(),
          'privacy.html',
        );
        await phone.tapOn('a.back');
        await sleep(1000);
        expect(
          `${name}, ${trip} visit: Back to Trinket is the shelf`,
          [await phone.where(), await phone.evaluate("!!document.querySelector('.shelf-header')")],
          ['#/', true],
        );
      }
      expect(`${name}: and Back has no more behind it than before`, await phone.behind(), behind);
      await phone.back();
      expect(
        `${name}: so one Back leaves Trinket`,
        await phone.evaluate('location.href'),
        'about:blank',
      );
      await phone.close();
    }
  },

  // A launch with no hash opens the toy last played. Back to Trinket says the
  // shelf, and means it.
  async 'the privacy page goes back to the shelf, whatever toy is remembered'() {
    const typed = await openPhone('bubble-wrap', UPRIGHT);
    await typed.visit('privacy.html');
    await typed.tapOn('a.back');
    await sleep(1000);
    expect(
      'typed in, with a toy remembered',
      [await typed.where(), await typed.evaluate("!!document.querySelector('.shelf-header')")],
      ['index.html#/', true],
    );
    await typed.close();

    // The shelf at an address with no hash, as a first launch has it, and a
    // toy opened in another tab while the page is being read.
    const phone = await openPhone('', UPRIGHT);
    await phone.evaluate("history.replaceState(null, '', location.pathname)");
    await phone.tapOn('.shelf-privacy');
    await sleep(1000);
    await phone.evaluate("localStorage.setItem('trinket:last-toy', 'bubble-wrap')");
    await phone.tapOn('a.back');
    await sleep(1000);
    expect(
      'from a shelf with no hash, and a toy opened elsewhere since',
      [await phone.where(), await phone.evaluate("!!document.querySelector('.shelf-header')")],
      ['#/', true],
    );
    await phone.close();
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
