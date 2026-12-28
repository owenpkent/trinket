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
  for (const toy of allToys()) {
    const item = renderItem(toy);
    const tell = (): void => {
      const by = document.createElement('span');
      by.className = 'shelf-by';
      by.textContent = `by ${toy.author}`;
      says.replaceChildren(`${toy.blurb} `, by);
    };
    const hush = (): void => {
      says.textContent = TAGLINE;
    };
    item.addEventListener('mouseenter', tell);
    item.addEventListener('mouseleave', hush);
    item.addEventListener('focus', tell);
    item.addEventListener('blur', hush);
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
  `;
  wrap.appendChild(footer);

  return wrap;
}

function renderItem(toy: ToyDefinition): HTMLElement {
  const item = document.createElement('a');
  item.className = 'item';
  item.classList.toggle('item-round', toy.shelfShape === 'round');
  item.href = `#/${toy.id}`;
  // A press that slides is still a press, not the start of dragging a link.
  item.draggable = false;
  item.setAttribute('aria-description', toy.blurb);
  item.style.setProperty('--accent', toy.accent);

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

  item.append(frame, plate);
  return item;
}
