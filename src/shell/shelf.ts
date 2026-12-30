import { allToys, type ToyDefinition } from '@sdk';
import markUrl from '../../assets/icon.svg';

/**
 * The shelf: every toy standing on a lit plank, with its name on a brass plate.
 *
 * The planks are the grid's own background, one per row, so a last row that is
 * not full still has a whole plank and any width of window gets even shelves.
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

export function renderShelf(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'shelf';

  const header = document.createElement('header');
  header.className = 'shelf-header';
  header.innerHTML = `
    <img class="shelf-mark" src="${markUrl}" alt="" width="44" height="44" />
    <h1 class="shelf-title">Trinket</h1>
  `;
  // The planks have room for a name and no more, so what a toy does is said up
  // here while it is pointed at. The header stays put as the shelf scrolls.
  const says = document.createElement('p');
  says.className = 'shelf-says';
  says.textContent = TAGLINE;
  header.appendChild(says);
  wrap.appendChild(header);

  const grid = document.createElement('div');
  grid.className = 'shelf-planks';
  const say = (toy: ToyDefinition | null): void => {
    header.classList.toggle('is-telling', toy !== null);
    if (!toy) {
      says.textContent = TAGLINE;
      return;
    }
    const by = document.createElement('span');
    by.className = 'shelf-by';
    by.textContent = `by ${toy.author}`;
    says.replaceChildren(`${toy.blurb} `, by);
  };
  // A finger cannot point at a toy without opening it, so it has a button to
  // ask with. What it asked about stays up until it asks again.
  let asked: { toy: ToyDefinition; button: HTMLElement } | null = null;
  const ask = (toy: ToyDefinition, button: HTMLElement): void => {
    const same = asked?.button === button;
    asked?.button.setAttribute('aria-pressed', 'false');
    asked = same ? null : { toy, button };
    asked?.button.setAttribute('aria-pressed', 'true');
    say(asked?.toy ?? null);
  };
  for (const toy of allToys()) {
    const link = renderLink(toy);
    const tell = (): void => say(toy);
    const hush = (): void => say(asked?.toy ?? null);
    link.addEventListener('mouseenter', tell);
    link.addEventListener('mouseleave', hush);
    link.addEventListener('focus', tell);
    link.addEventListener('blur', hush);

    const about = document.createElement('button');
    about.type = 'button';
    about.className = 'item-about';
    about.textContent = 'i';
    about.setAttribute('aria-label', `What ${toy.name} does`);
    about.setAttribute('aria-pressed', 'false');
    about.addEventListener('click', () => ask(toy, about));

    const item = document.createElement('div');
    item.className = 'item';
    item.style.setProperty('--accent', toy.accent);
    item.append(link, about);
    grid.appendChild(item);
  }
  wrap.appendChild(grid);

  const footer = document.createElement('footer');
  footer.className = 'shelf-footer';
  footer.innerHTML = `
    <span>Every toy here is one file and a control list.</span>
    <a href="https://github.com/owenpkent/trinket#adding-a-toy" target="_blank" rel="noreferrer">
      Add your own
    </a>
    <a class="shelf-credit" href="https://github.com/owenpkent/trinket" target="_blank" rel="noreferrer">
      Trinket by Owen P. Kent
    </a>
  `;
  wrap.appendChild(footer);

  return wrap;
}

function renderLink(toy: ToyDefinition): HTMLElement {
  const link = document.createElement('a');
  link.className = 'item-link';
  link.classList.toggle('item-round', toy.shelfShape === 'round');
  link.href = `#/${toy.id}`;
  // A press that slides is still a press, not the start of dragging a link.
  link.draggable = false;
  link.setAttribute('aria-description', toy.blurb);

  const frame = document.createElement('div');
  frame.className = 'item-frame';
  const url = PICTURES.get(toy.id);
  if (url) {
    const picture = document.createElement('img');
    picture.className = 'item-picture';
    picture.src = url;
    picture.alt = '';
    picture.draggable = false;
    frame.appendChild(picture);
  } else {
    // No picture yet: a pane lit in the toy's own colour, not a broken image.
    const pane = document.createElement('div');
    pane.className = 'item-picture item-blank';
    frame.appendChild(pane);
  }

  const plate = document.createElement('h2');
  plate.className = 'item-plate';
  plate.textContent = toy.name;

  link.append(frame, plate);
  return link;
}
