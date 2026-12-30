import { allToys, type ToyDefinition } from '@sdk';
import markUrl from '../../assets/icon.svg';

/**
 * The shelf: one toy held up to look at, and every toy in a row beneath it.
 *
 * Pointing at a toy in the row holds it up: a big picture of it, its name,
 * what it does, and Play. A click does the same, as a finger must.
 * Nothing opens until Play is pressed, so a toy can be read about first.
 */

/** How often a cursor over a toy is looked at, in milliseconds. */
const LOOK = 80;

/**
 * A cursor that has moved less than this between two looks is resting. Small,
 * so that a slow hand still on its way somewhere is not taken to have stopped:
 * this is 50 pixels a second, and a toy in the row is about that tall.
 */
const STILL = 4;

/** How many looks in a row a cursor must rest for, to be pointing at a toy. */
const PAUSE = 2;

/** And how many after a toy has been clicked, which is most of a second. */
const SURE = 10;

/**
 * For how many looks in a row the cursor has now been resting, given how many
 * it had been and how far it has moved since the last one.
 */
export function restedFor(looks: number, moved: number): number {
  return moved < STILL ? looks + 1 : 0;
}

/**
 * Whether a cursor that has rested for this many looks is pointing at the toy
 * under it. It takes more of them when a toy has just been chosen with a click.
 */
export function isPointing(looks: number, chosen: boolean): boolean {
  return looks >= (chosen ? SURE : PAUSE);
}

/** How far back along the way it came a cursor's heading is taken from. */
const STEP = 12;

/** A place on the screen. */
interface Point {
  x: number;
  y: number;
}

/**
 * Add where the cursor is now to the way it has come, oldest first. Kept short:
 * only as much of it as a heading is ever taken from.
 */
export function follow(way: Point[], x: number, y: number): void {
  const last = way.at(-1);
  // A tremor of less than a pixel is not somewhere new.
  if (last && Math.hypot(x - last.x, y - last.y) < 1) return;
  way.push({ x, y });
  if (way.length > 64) way.shift();
}

/**
 * Where a cursor now at `x, y` is coming from: of the places it has been over
 * its last STEP of travel, the one farthest from where it is now. Its heading
 * is from there, and not from its last move, which for a slow hand is a pixel
 * one way or the other.
 *
 * Travel, and not distance, because of a cursor that turns round. One that goes
 * down onto a toy and straight back up is, a few pixels after the turn, still
 * below where it was a moment before it, and by distance alone would be taken
 * to be going down. The farthest, so that the turn itself is what it is coming
 * from, and not somewhere on the way into it.
 */
export function cameFrom(way: readonly Point[], x: number, y: number): Point {
  let from = { x, y };
  let far = 0;
  let travelled = 0;
  let lastX = x;
  let lastY = y;
  for (let at = way.length - 1; at >= 0 && travelled < STEP; at--) {
    const been = way[at];
    if (!been) break;
    travelled += Math.hypot(been.x - lastX, been.y - lastY);
    lastX = been.x;
    lastY = been.y;
    const away = Math.hypot(been.x - x, been.y - y);
    if (away > far) {
      far = away;
      from = been;
    }
  }
  return from;
}

/** A box on the screen, as `getBoundingClientRect` gives one. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Whether a cursor at `x, y` and moving by `dx, dy` is heading for the box:
 * whether it would cross it if it kept straight on. This is the whole of what
 * tells a cursor going up to Play from one looking along the row, and it goes
 * by where Play is and not by how steep the way is, since from the end of a
 * wide row the way to Play is nearly level. A move too short to have a
 * heading is heading nowhere. `x, y` is where it is coming from: see `cameFrom`.
 */
export function headsFor(x: number, y: number, dx: number, dy: number, box: Box): boolean {
  if (Math.hypot(dx, dy) < STEP / 2) return false;
  // How far along the line it is inside the box, one direction at a time.
  let enters = 0;
  let leaves = Infinity;
  for (const [from, by, low, high] of [
    [x, dx, box.left, box.right],
    [y, dy, box.top, box.bottom],
  ] as const) {
    if (by === 0) {
      if (from < low || from > high) return false;
      continue;
    }
    const one = (low - from) / by;
    const other = (high - from) / by;
    enters = Math.max(enters, Math.min(one, other));
    leaves = Math.min(leaves, Math.max(one, other));
  }
  return enters <= leaves;
}

/**
 * What each toy looks like in play, by the folder it lives in, which is its id.
 * Found here and not named by the toys, so adding one is adding a file.
 */
const PICTURES = new Map(
  Object.entries(
    import.meta.glob<string>('../toys/*/shelf.{webp,png,jpg}', {
      eager: true,
      query: '?url',
      import: 'default',
    }),
  ).map(([path, url]) => [path.split('/').at(-2) ?? '', url]),
);

const TAGLINE = 'A shelf of things to fiddle with. Pick one up.';

/** The toy the shelf opens holding: the one just put back, or else the first. */
export function heldAtFirst<T extends { id: string }>(
  toys: readonly T[],
  putBack: string,
): T | undefined {
  return toys.find((toy) => toy.id === putBack) ?? toys[0];
}

/** One toy on the shelf: its place in the row, and what is shown when it is held. */
interface Place {
  toy: ToyDefinition;
  pick: HTMLElement;
  picture: HTMLElement;
  card: HTMLElement;
}

const route = (toy: ToyDefinition): string => `#/${toy.id}`;

/** `putBack` is the id of the toy that was open a moment ago, if one was. */
export function renderShelf(putBack = ''): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'shelf';

  // The held toy's picture, out of focus behind everything, so that the whole
  // window takes its colour. Two of them, to fade from one toy to the next.
  const glows = [document.createElement('div'), document.createElement('div')];
  for (const glow of glows) glow.className = 'shelf-glow';
  wrap.append(...glows);

  const header = document.createElement('header');
  header.className = 'shelf-header';
  header.innerHTML = `
    <img class="shelf-mark" src="${markUrl}" alt="" width="40" height="40" />
    <h1 class="shelf-title">Trinket</h1>
    <p class="shelf-says">${TAGLINE}</p>
  `;
  wrap.appendChild(header);

  // Every toy's picture and words are here at once, one over the other, and
  // only the held one is seen. So the case is as tall as the longest of them
  // needs, at any width, and the row beneath never jumps as toys are picked.
  const showcase = document.createElement('section');
  showcase.className = 'shelf-case';
  showcase.setAttribute('aria-live', 'polite');
  const pictures = document.createElement('div');
  pictures.className = 'case-pictures';
  const words = document.createElement('div');
  words.className = 'case-words';
  const cards = document.createElement('div');
  cards.className = 'case-cards';
  // The one way in, for whichever toy is held. One of them, under the words
  // and not among them, so that it is where it is whatever is fading above
  // it, and a press on it a moment after a toy is picked cannot miss.
  const play = document.createElement('a');
  play.className = 'case-play';
  play.draggable = false;
  play.textContent = 'Play';
  words.append(cards, play);
  showcase.append(pictures, words);

  const strip = document.createElement('div');
  strip.className = 'shelf-strip';
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Toys');

  // On a phone the row scrolls in a box of its own, which fades out at its
  // edges. This brings a toy clear of the fade, by moving the row and nothing
  // else: the page stays where it is.
  const reveal = (pick: HTMLElement): void => {
    const row = strip.getBoundingClientRect();
    const box = pick.getBoundingClientRect();
    const style = getComputedStyle(strip);
    const under = box.bottom - (row.bottom - parseFloat(style.paddingBottom));
    const over = row.top + parseFloat(style.paddingTop) - box.top;
    if (under > 0) strip.scrollTop += under;
    else if (over > 0) strip.scrollTop -= over;
  };

  let held: Place | undefined;
  let lit = 0;
  const hold = (next: Place): void => {
    if (next === held) return;
    held?.pick.setAttribute('aria-pressed', 'false');
    held?.picture.classList.remove('is-held');
    held?.card.classList.remove('is-held');
    held = next;
    next.pick.setAttribute('aria-pressed', 'true');
    next.picture.classList.add('is-held');
    next.card.classList.add('is-held');
    play.href = route(next.toy);
    play.setAttribute('aria-label', `Play ${next.toy.name}`);
    wrap.style.setProperty('--accent', next.toy.accent);

    const url = PICTURES.get(next.toy.id);
    glows[lit]?.classList.remove('is-lit');
    lit = 1 - lit;
    // Without a picture the stylesheet lights it in the toy's accent.
    glows[lit]?.style.setProperty('background-image', url ? `url(${JSON.stringify(url)})` : '');
    glows[lit]?.classList.add('is-lit');
  };

  // Pointing at a toy holds it up at once. But Play is above the row, so a
  // cursor on its way there crosses other toys, and if each of those were
  // held up as it was crossed, Play would open a toy that was never meant. So
  // a toy the cursor comes onto while heading for the case, where Play and
  // the big picture are, is held up only if the cursor comes to rest on it.
  //
  // A click on a toy says plainly which one is wanted. Until the cursor has
  // left the row after one, it takes a long rest on another toy to change it,
  // so that a slow hand, which rests wherever it is, can get to Play too.
  let chosen = false;
  let cursorX = 0;
  let cursorY = 0;
  /** The way the cursor has come. */
  const way: Point[] = [];
  const moveTo = (event: PointerEvent): void => {
    cursorX = event.clientX;
    cursorY = event.clientY;
    follow(way, cursorX, cursorY);
  };
  wrap.addEventListener('pointermove', moveTo, { capture: true });
  const headingForCase = (): boolean => {
    const picture = pictures.getBoundingClientRect();
    const said = words.getBoundingClientRect();
    const from = cameFrom(way, cursorX, cursorY);
    return headsFor(from.x, from.y, cursorX - from.x, cursorY - from.y, {
      left: Math.min(picture.left, said.left),
      top: Math.min(picture.top, said.top),
      right: Math.max(picture.right, said.right),
      bottom: Math.max(picture.bottom, said.bottom),
    });
  };

  let watching: number | undefined;
  const stopWatching = (): void => {
    window.clearInterval(watching);
    watching = undefined;
  };
  /** Hold the toy up once the cursor has rested on it. */
  const watch = (place: Place): void => {
    stopWatching();
    let lastX = cursorX;
    let lastY = cursorY;
    let looks = 0;
    watching = window.setInterval(() => {
      looks = restedFor(looks, Math.hypot(cursorX - lastX, cursorY - lastY));
      lastX = cursorX;
      lastY = cursorY;
      // A toy opened from the keyboard takes the shelf away with the cursor
      // still over it, and nothing would say that it had left.
      if (!wrap.isConnected) stopWatching();
      else if (isPointing(looks, chosen)) {
        stopWatching();
        hold(place);
      }
    }, LOOK);
  };
  strip.addEventListener('pointerleave', () => {
    chosen = false;
    stopWatching();
  });

  const places = allToys().map((toy): Place => {
    const place = {
      toy,
      pick: renderPick(toy),
      picture: renderPicture(toy),
      card: renderCard(toy),
    };
    place.pick.addEventListener('pointerenter', (event) => {
      // A finger does not point, it presses, and the click says so.
      if (event.pointerType === 'touch') return;
      stopWatching();
      if (place === held) return;
      // This comes before the move that brought the cursor here is heard of,
      // and that move is the newest part of the way it came.
      moveTo(event);
      if (chosen || headingForCase()) watch(place);
      else hold(place);
    });
    place.pick.addEventListener('pointerleave', stopWatching);
    place.pick.addEventListener('click', (event) => {
      stopWatching();
      // A finger that taps leaves no cursor behind to carry the choice away.
      chosen = (event as PointerEvent).pointerType !== 'touch';
      hold(place);
      reveal(place.pick);
      // Where the window is too low for all of it, what was picked is said
      // above the row, and may be off the top.
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      showcase.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    });
    strip.appendChild(place.pick);
    pictures.appendChild(place.picture);
    cards.appendChild(place.card);
    return place;
  });
  const first = heldAtFirst(allToys(), putBack);
  const firstPlace = places.find((place) => place.toy === first);
  if (firstPlace) hold(firstPlace);
  // The toy just put back may be at the far end of the row. Once the shelf is
  // on the page, that is: until then there is nothing to measure.
  requestAnimationFrame(() => {
    if (firstPlace) reveal(firstPlace.pick);
  });

  wrap.append(showcase, strip);

  const footer = document.createElement('footer');
  footer.className = 'shelf-footer';
  footer.innerHTML = `
    <span>Every toy here is one file and a control list.</span>
    <a href="https://github.com/owenpkent/trinket#adding-a-toy" target="_blank" rel="noreferrer">
      Add your own
    </a>
  `;
  wrap.appendChild(footer);

  return wrap;
}

/** The toy's picture, or a pane lit in its own colour until it has one. */
function renderStill(toy: ToyDefinition, className: string): HTMLElement {
  const url = PICTURES.get(toy.id);
  if (!url) {
    const pane = document.createElement('div');
    pane.className = `${className} is-blank`;
    return pane;
  }
  const still = document.createElement('img');
  still.className = className;
  still.src = url;
  still.alt = '';
  still.draggable = false;
  return still;
}

/** The toy's place in the row. Pressing it holds the toy up, and opens nothing. */
function renderPick(toy: ToyDefinition): HTMLElement {
  const pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'pick';
  pick.dataset.toy = toy.id;
  pick.style.setProperty('--accent', toy.accent);
  pick.setAttribute('aria-label', toy.name);
  pick.setAttribute('aria-pressed', 'false');
  pick.appendChild(renderStill(toy, 'pick-picture'));
  return pick;
}

/** The big picture. It plays the toy too, being the largest thing to press. */
function renderPicture(toy: ToyDefinition): HTMLElement {
  const picture = document.createElement('a');
  picture.className = 'case-picture';
  picture.classList.toggle('case-round', toy.shelfShape === 'round');
  picture.href = route(toy);
  picture.style.setProperty('--accent', toy.accent);
  // A press that slides is still a press, not the start of dragging a link.
  picture.draggable = false;
  // Play, beside it, is the one that is tabbed to and read out.
  picture.tabIndex = -1;
  picture.setAttribute('aria-hidden', 'true');

  const frame = document.createElement('div');
  frame.className = 'case-frame';
  frame.appendChild(renderStill(toy, 'case-still'));
  picture.appendChild(frame);
  return picture;
}

/** The toy's name, what it does and who made it. */
function renderCard(toy: ToyDefinition): HTMLElement {
  const card = document.createElement('div');
  card.className = 'case-card';
  card.dataset.toy = toy.id;

  const name = document.createElement('h2');
  name.className = 'case-name';
  name.textContent = toy.name;

  const blurb = document.createElement('p');
  blurb.className = 'case-blurb';
  blurb.textContent = toy.blurb;

  const by = document.createElement('p');
  by.className = 'case-by';
  by.textContent = `by ${toy.author}`;

  card.append(name, blurb, by);
  return card;
}
