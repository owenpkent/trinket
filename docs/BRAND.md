# Brand

Trinket's mark is two arms winding into the centre: something that keeps
turning. One arm is brass, one is cyan, the colours of the toys' brass dials
and of the shell's accent.

<img src="../assets/icon.svg" width="96" alt="The Trinket mark" />

## Files

| File                                | What it is                                        | Made by                |
| ----------------------------------- | ------------------------------------------------- | ---------------------- |
| `assets/icon.svg`                   | The mark. The one source for everything below.    | Hand, by editing       |
| `src-tauri/icons/*`                 | Desktop and installer icons, every size.          | `npm run icon`         |
| `android/**/ic_launcher_*`          | The Android launcher icon's foreground.           | `npm run android:icon` |
| `android/store/icon-512.png`        | The icon for the Google Play listing.             | `npm run android:icon` |
| `android/store/feature-graphic.png` | The banner for the Google Play listing.           | `npm run android:icon` |
| `public/social-preview.png`         | The 1280x640 card for link previews.              | `npm run social`       |
| `docs/media/*.png`                  | Toy screenshots, used in the README and the card. | Captured by hand       |

After changing the mark, run `npm run icon`, then `npm run social`, and commit
what they write. `npm run icon` also writes Android and iOS icons into
`src-tauri/icons/`; delete those, as the desktop window does not use them. The
Android app's icons are made by `npm run android:icon`: run that too, and
commit what it writes.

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

| Name  | Value     | Use                                                  |
| ----- | --------- | ---------------------------------------------------- |
| Cyan  | `#5cc4ee` | The shell's `--accent`, and the shelf's link.        |
| Brass | `#d9a648` | The mark's other arm, and the accent of Hourglasses. |
| Navy  | `#0b0d12` | The shell's background, `--bg`.                      |

Each toy also declares an accent of its own (Lava Lamp's is orange), which
colours its bar and its panel while it is open. On the shelf the toy being held
up lights the whole window: its glow, the ring round its place in the row and
the Play button are its accent, and the backdrop is its own picture out of
focus. The brand cyan is what is left everywhere else.

## Do not

- Put the mark on a light background without its dark tile.
- Recolour the arms. Brass and cyan, always in that pairing.
