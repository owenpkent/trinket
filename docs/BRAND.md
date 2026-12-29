# Brand

Trinket's mark is two arms winding into the centre: something that keeps
turning. One arm is brass, one is cyan, the colours of the toys' brass dials
and of the shell's accent.

<img src="../assets/icon.svg" width="96" alt="The Trinket mark" />

## Files

| File                        | What it is                                        | Made by          |
| --------------------------- | ------------------------------------------------- | ---------------- |
| `assets/icon.svg`           | The mark. The one source for everything below.    | Hand, by editing |
| `src-tauri/icons/*`         | Desktop and installer icons, every size.          | `npm run icon`   |
| `public/social-preview.png` | The 1280x640 card for link previews.              | `npm run social` |
| `docs/media/*.png`          | Toy screenshots, used in the README and the card. | Captured by hand |

After changing the mark, run `npm run icon`, then `npm run social`, and commit
what they write. `npm run icon` also writes Android and iOS icons into
`src-tauri/icons/`; delete those, as Trinket does not ship to phones.

## Where it shows

- The app window's taskbar and title bar icon, from the `<link rel="icon">`
  tags in `index.html`.
- The shelf header, beside the name, and the Shelf button in every toy's bar.
- The desktop installers, from `src-tauri/icons/`.
- The README header.
- Link previews of the site, from the `og:image` tag in `index.html`. GitHub's
  own repository card is set by hand: Settings, General, Social preview, and
  upload `public/social-preview.png`.

## Colours

| Name  | Value     | Use                                                                                                  |
| ----- | --------- | ---------------------------------------------------------------------------------------------------- |
| Cyan  | `#5cc4ee` | The shell's `--accent` on the shelf: its links and focus.                                            |
| Brass | `#d9a648` | The mark's other arm, and the accent of Hourglasses. The shelf's nameplates are a lit version of it. |
| Navy  | `#0b0d12` | The shell's background, `--bg`.                                                                      |

Each toy also declares an accent of its own (Lava Lamp's is orange), which
colours its glow on the shelf, its bar and its panel while it is open. The
brand cyan is what is left everywhere else: the shelf itself and its links.

## Do not

- Put the mark on a light background without its dark tile.
- Recolour the arms. Brass and cyan, always in that pairing.
