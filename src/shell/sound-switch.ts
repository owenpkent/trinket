import { knobClick, setSound } from '@sdk';
import { recallSound, rememberSound } from './memory';

/** Milliseconds a browser is given to start its audio again. */
const WAKES = 150;

/**
 * Whether the sound is on now. Storage only carries it between launches: it can
 * refuse a write, or hold what another tab chose, and a speaker drawn from it
 * would then disagree with what can be heard.
 */
let on = true;

/** Put the sound back to how it was left. */
export function startSound(): void {
  on = recallSound();
  setSound(on);
}

/**
 * The speaker in the bar: one click for all sound off, of the toys and of the
 * knobs, and one for on again. It is in the bar and not in the panel because a
 * toy that draws its own knobs may have no panel.
 */
export function renderSoundButton(): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chrome-button sound-switch';
  button.setAttribute('aria-label', 'Sound');
  button.innerHTML = `
    <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true">
      <path d="M2.5 6.2v3.6h2.4L8.2 12.6V3.4L4.9 6.2z" />
      <path class="sound-waves" d="M10.4 6a2.8 2.8 0 0 1 0 4M12.2 4.2a5.4 5.4 0 0 1 0 7.6" />
      <path class="sound-cross" d="M10.8 6.3l3.4 3.4M14.2 6.3l-3.4 3.4" />
    </svg>
  `;
  const show = (): void => {
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Sound is on. Click for silence' : 'Sound is off. Click to turn it on';
  };
  show();
  button.addEventListener('click', () => {
    on = !on;
    setSound(on);
    rememberSound(on);
    show();
    // So that on can be heard to be on, once the browser has woken up to it.
    if (on) setTimeout(() => knobClick(true), WAKES);
  });
  return button;
}
