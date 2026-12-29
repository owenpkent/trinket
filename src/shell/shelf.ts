import { allToys, type ToyDefinition } from '@sdk';
import markUrl from '../../assets/icon.svg';

/**
 * The shelf: one toy held up to look at, and every toy in a row beneath it.
 *
 * Picking a toy from the row holds it up: a big picture of it, its name, what
 * it does, and Play. Nothing opens until Play is pressed, so a toy can be read
 * about first, and a finger can do that as well as a cursor can.
 */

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
  showcase.append(pictures, words);

  const strip = document.createElement('div');
  strip.className = 'shelf-strip';
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Toys');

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
    wrap.style.setProperty('--accent', next.toy.accent);

    const url = PICTURES.get(next.toy.id);
    glows[lit]?.classList.remove('is-lit');
    lit = 1 - lit;
    // Without a picture the stylesheet lights it in the toy's accent.
    glows[lit]?.style.setProperty('background-image', url ? `url(${JSON.stringify(url)})` : '');
    glows[lit]?.classList.add('is-lit');
  };

  const places = allToys().map((toy): Place => {
    const place = {
      toy,
      pick: renderPick(toy),
      picture: renderPicture(toy),
      card: renderCard(toy),
    };
    place.pick.addEventListener('click', () => {
      hold(place);
      // On a small screen the row runs on below the fold, and what was picked
      // is said above it.
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      showcase.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    });
    strip.appendChild(place.pick);
    pictures.appendChild(place.picture);
    words.appendChild(place.card);
    return place;
  });
  const first = heldAtFirst(allToys(), putBack);
  const firstPlace = places.find((place) => place.toy === first);
  if (firstPlace) hold(firstPlace);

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
  picture.href = `#/${toy.id}`;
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

/** The toy's name, what it does, who made it, and the way in. */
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

  const play = document.createElement('a');
  play.className = 'case-play';
  play.href = `#/${toy.id}`;
  play.draggable = false;
  play.textContent = 'Play';
  play.setAttribute('aria-label', `Play ${toy.name}`);

  card.append(name, blurb, by, play);
  return card;
}
