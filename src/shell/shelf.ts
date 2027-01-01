import { allToys, type ToyDefinition } from '@sdk';
import markUrl from '../../assets/icon.svg';

/**
 * The shelf: one toy held up to look at, and every toy in a row beneath it.
 *
 * Resting the cursor on a toy in the row holds it up: a big picture of it, its
 * name, what it does, and Play. A click does the same, as a finger must.
 * Nothing opens until Play is pressed, so a toy can be read about first.
 */

/** How often a cursor over a toy is looked at, in milliseconds. */
const LOOK = 80;

/**
 * A cursor less than this from where it came to rest is resting still. From
 * where the rest began, and not from where it was at the last look: a hand
 * creeping steadily along never seems to move from one look to the next, and
 * would be taken to be resting for as long as it kept going.
 */
const STILL = 4;

/** How many looks in a row a cursor must rest for, to be pointing at a toy. */
const PAUSE = 2;

/** And how many after a toy has been clicked, which is most of a second. */
const SURE = 10;

/** A rest that may have begun: where, and for how many looks it has lasted. */
export interface Rest {
  x: number;
  y: number;
  looks: number;
}

/**
 * Look at a cursor that is now at `x, y`, and say for how many looks in a row
 * it has been resting. One that has strayed from where its rest began is
 * resting no longer, and where it is now is where the next rest would begin.
 */
export function restedFor(rest: Rest, x: number, y: number): number {
  if (Math.hypot(x - rest.x, y - rest.y) < STILL) rest.looks += 1;
  else {
    rest.x = x;
    rest.y = y;
    rest.looks = 0;
  }
  return rest.looks;
}

/**
 * Whether a cursor that has rested for this many looks is pointing at the toy
 * under it. It takes more of them when a toy has just been chosen with a click.
 */
export function isPointing(looks: number, chosen: boolean): boolean {
  return looks >= (chosen ? SURE : PAUSE);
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

/**
 * What Trinket does with what it knows about you, which is nothing. The page
 * goes wherever the site goes, the Android app included, where Google Play
 * asks for it to be reachable from inside the app.
 */
export const PRIVACY = './privacy.html';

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
    <a class="shelf-privacy" href="${PRIVACY}">Privacy</a>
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

  // Pointing at a toy is resting the cursor on it, however briefly, and not
  // only crossing it. Play is above the row, so a cursor on its way there
  // crosses other toys, and if each of those were held up as it was crossed,
  // Play would open a toy that was never meant. Nothing is made of which way
  // the cursor is going: a heading has to be worked out from the few places
  // the browser says the cursor has been, and a different few gave a
  // different toy.
  //
  // A click on a toy says plainly which one is wanted. Until the cursor has
  // left the row after one, it takes a long rest on another toy to change it,
  // so that a slow hand, which rests wherever it is, can get to Play too.
  let chosen = false;
  let cursorX = 0;
  let cursorY = 0;
  const moveTo = (event: PointerEvent): void => {
    cursorX = event.clientX;
    cursorY = event.clientY;
  };
  wrap.addEventListener('pointermove', moveTo, { capture: true });

  let watching: number | undefined;
  const stopWatching = (): void => {
    window.clearInterval(watching);
    watching = undefined;
  };
  /** Hold the toy up once the cursor has rested on it. */
  const watch = (place: Place): void => {
    stopWatching();
    const rest: Rest = { x: cursorX, y: cursorY, looks: 0 };
    watching = window.setInterval(() => {
      const looks = restedFor(rest, cursorX, cursorY);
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
      // and the rest is measured from where it came onto the toy.
      moveTo(event);
      watch(place);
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
    <a href="${PRIVACY}">Privacy</a>
    <a class="shelf-credit" href="https://github.com/owenpkent/trinket" target="_blank" rel="noreferrer">
      Trinket by Owen P. Kent
    </a>
  `;
  wrap.appendChild(footer);

  // Back from the privacy page has to find the shelf. At an address with no
  // hash it would find whichever toy was played last, which by then may be one
  // opened in another tab.
  for (const link of wrap.querySelectorAll<HTMLAnchorElement>(`a[href="${PRIVACY}"]`)) {
    link.addEventListener('click', () => {
      if (window.location.hash === '') window.history.replaceState(null, '', '#/');
    });
  }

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
