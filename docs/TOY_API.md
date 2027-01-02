# The Toy API

Everything you need to add a toy to Trinket. The whole surface is exported from
`@sdk`; if you find yourself importing from `src/shell`, something is missing
from the SDK and that is worth an issue.

---

## The shape of a toy

```ts
import { defineToy } from '@sdk';

export default defineToy({
  id: 'my-toy', // kebab-case, unique, doubles as the route (#/my-toy)
  name: 'My Toy',
  blurb: 'One sentence. The shelf says it when the toy is pointed at; so does the controls column.',
  author: 'your name or handle',
  tags: ['2d', 'calm'], // optional, for filtering later
  accent: '#9ad5c0', // the toy's glow on the shelf, and its control panel
  shelfShape: 'round', // optional, shows its shelf picture as a disc when it is held up
  surface: '2d', // or 'webgl'
  tickRate: 60, // optional, simulation ticks per second (above 0, at most 1000)
  controls: [], // optional, see below
  setup(ctx) {
    return {
      update(dt) {},
      render(alpha) {},
      resize() {},
      dispose() {},
    };
  },
});
```

`setup` runs once per activation, after the canvas has been sized. Everything the
toy needs lives in the closure. There are no globals and no shared state between
toys.

The module is `src/toys/<id>/index.ts`, and it reaches the shelf through two lines in
`src/toys/index.ts`: an import, and its place in the list there.

What stands on the shelf is a picture beside the module, `src/toys/<id>/shelf.webp`
(a `.png` or `.jpg` will do). Show the toy in play, with none of the shell's buttons
in it: Save picture in the toy's own bar makes one. Crop it to 5:3 and size it to
480x288, at most 60 KB, since the shelf loads them all at once. The same picture is
the toy's place in the row and, larger, what is held up when it is pointed at, beside its
name, its blurb and Play. With `shelfShape: 'round'` only the middle square of the
large one is seen, cut to a circle. Until there is a picture the toy stands there as a
pane lit in its accent, but the tests ask for one.

## Lifecycle

| Hook            | When                                          | Notes                                                |
| --------------- | --------------------------------------------- | ---------------------------------------------------- |
| `setup(ctx)`    | Once, on activation and after Reset           | Allocate here. The canvas is already sized.          |
| `update(dt)`    | Zero or more times per frame, at a fixed `dt` | All simulation goes here.                            |
| `render(alpha)` | Once per animation frame                      | Draw only. `alpha` is the 0..1 blend between ticks.  |
| `resize()`      | After the buffer, CSS size or `dpr` changed   | `ctx.width`, `height`, `dpr` are already updated.    |
| `picture()`     | When Save picture is pressed                  | What to save, if not the toy as it looks. See below. |
| `dispose()`     | Before the toy is swapped out                 | Free GPU resources and timers.                       |

Only `render` is required.

`resize()` also fires when browser zoom or the pixel-ratio cap changes `cssWidth`,
`cssHeight` or `dpr` while the buffer keeps its size, so a toy that lays out in
CSS pixels can rely on being told.

Reset gives a toy a fresh start: the previous instance is disposed, every action
handler registered through `ctx.params.onAction` during that setup is dropped
by the shell (unsubscribing in `dispose` is still tidy, but no longer required),
`ctx.time` counts from zero again, and controls return to their defaults.
A `tickRate` that is not a finite number above 0 and at most 1000 is rejected
when the toy is registered.

### Pictures

Every toy has a Save picture button in its bottom right corner. Keep anything to be
pressed out of there: the SDK's `SAVE_CORNER` is its size in CSS pixels. The bar along
the top lies over the canvas too, 60 CSS pixels deep, and a toy with buttons of its own
keeps them out from under it. `fitCanvas(ctx, wide, tall)` gives the middle and the scale
for something of that shape, as large as it goes clear of both. Beyond that
a toy need do nothing for it: the shell renders once more and saves the canvas as a PNG. That is one reason
`render` must only draw. If the canvas has things on it that do not belong in a
picture, return a canvas from `picture()` with what does, at any size, or null if
there is nothing to save yet. Spiro Gears leaves out its
gears and its tray. Sand Table draws itself without its dials, takes a copy with the
SDK's `copyCanvas(ctx.canvas)`, and draws the dials back at once.

### Videos

Record, in the bar, films the canvas as it is drawn, 30 times a second, until it is
clicked again. A toy does nothing for it and cannot tell that it is happening. Unlike
a picture, a video has whatever the toy draws on its canvas in it, its own dials and
trays included: there is no hook to leave them out. The shell's bar, panel and buttons
are not on the canvas and so are never in it. What the toy plays through
`audioOut(ac)` is in it, as loud as it is heard, and silent while the speaker in the
bar is off. If the browser will not start the sound within a second of the click, the
video is made without it and `audio()` answers null until the recording is over: a
toy heard over a video that could not hear it would make the video wrong. A toy
already drops a sound when `audio()` is null, so this asks nothing new of it. A
recording ends when the canvas changes size, so a toy must not change
the size of its canvas itself (none does: the host sizes it). A canvas an odd number
of pixels wide or high is recorded at the even size below it, since an odd one sets
the picture ahead of the sound.

### Why the split matters

`update` is called with a fixed `dt`, as many times as needed to catch up, and
`render` is called once per frame. This is not stylistic. Sand piles, wave
equations and metaball fluids all go unstable when the timestep varies, and on a
144Hz display a variable step silently changes how fast the sim runs. If you find
yourself wanting the real frame time, you almost certainly want `damp()` instead.

Long stalls (a backgrounded window, a dragged title bar) are clamped rather than
replayed, so a toy never gets a 3-second `dt` or a burst of 200 catch-up ticks.
One frame runs at most a quarter of a second of ticks, and never more than 50. A
toy at 1000 ticks a second therefore slows down below 20 frames a second. A toy
below 20 ticks a second gets up to five ticks instead, which is a longer time.

### When a toy throws

An exception from `setup`, `update`, `render`, `resize`, `dispose` or an action
handler ends the toy. The shell stops the loop, disposes it, frees the canvas and
shows the message with a way back to the shelf. Throw an `Error` with a message a
person can read. Exceptions in your own timers or promises are not caught.

## The context

```ts
ctx.canvas; // the HTMLCanvasElement, already in the DOM
ctx.width; // drawing buffer size, in device pixels. Use this for sim extents.
ctx.height;
ctx.cssWidth; // layout size, in CSS pixels
ctx.cssHeight;
ctx.dpr; // the ratio the buffer was sized with
ctx.time; // seconds since setup, as a getter
ctx.pointer; // live pointer state
ctx.params; // typed reader for your declared controls
ctx.rng; // seeded, deterministic PRNG
ctx.surface; // '2d' or 'webgl', as the toy declared
ctx.c2d; // when surface is '2d'
ctx.gl; // when surface is 'webgl' (WebGL2)
```

`width` and `height` are **device pixels**, and so is everything in `pointer`.
Work in that space and you never have to think about DPI. The host caps the
buffer at roughly 2.6 megapixels by lowering the effective DPR, so a 4K monitor
does not quietly hand your cellular automaton eight million cells.

## Pointer

```ts
ctx.pointer.x; // current position, device pixels (and .y)
ctx.pointer.pressX; // where the latest left press began (and .pressY)
ctx.pointer.stroke; // what a held button did this tick, see below
ctx.pointer.px; // position at the previous tick (and .py)
ctx.pointer.dx; // movement since the previous tick (and .dy)
ctx.pointer.speed; // hypot(dx, dy)
ctx.pointer.vx; // smoothed velocity, device pixels per second (and .vy)
ctx.pointer.down; // any button held
ctx.pointer.primary; // left button
ctx.pointer.secondary; // right button
ctx.pointer.pressed; // left button went down this tick
ctx.pointer.released; // left button came up this tick
ctx.pointer.inside; // cursor is over the canvas
ctx.pointer.wheel; // wheel delta accumulated since the last tick, then cleared
ctx.pointer.notches; // whole wheel notches since the last tick, signed like wheel
```

`pressX, pressY` are latched when the pointerdown event arrives and held until
the next press. On the tick `pressed` is true, hit-test at `(pressX, pressY)`:
`x, y` may already be somewhere else, which is what you want for brushing but not
for choosing what was clicked.

A tick carries at most one stroke, made with one set of buttons. When a hand is
quicker than that, with two clicks in a tick or a change of button in mid-drag,
the rest waits for the ticks after it. Two presses never merge into one, and a
release never comes with the next stroke, so letting go when `primary` turns false
is always in time. After a long stall, clicks past the first few are dropped.

A press counts only if it began on the canvas. A button that went down on the
panel and is dragged in is not a press.

### Drags

```ts
ctx.pointer.stroke.active; // a button was held during this tick, moving or not
ctx.pointer.stroke.primary; // it was the left one
ctx.pointer.stroke.secondary; // it was the right one
ctx.pointer.stroke.fromX; // where this tick's held movement began (and .fromY)
ctx.pointer.stroke.toX; // and ended (and .toY)
```

A drag is exactly the movement from press to release, and `stroke` is this tick's
piece of it. `x, y` and `dx, dy` are the cursor's, held or not: a hand that lets go
and moves on within one tick would drag along places nobody touched. So:

- **Draw, drag and throw from `stroke`.** Never from `x, y`, `dx, dy` or `vx, vy`.
- **Read the stroke first, let go second.** The last piece arrives on the tick the
  button is found to be up, when `primary` is already false. It is often the
  fastest part of a flick.
- **While something is held, the hand is at `toX, toY`,** even on a tick with no
  stroke, such as the one after a very quick click.
- **Decide what a press took hold of when it is `pressed`, from `pressX, pressY`.**
  Where the cursor hovers now says nothing about it.
- **Measure a free hand's speed only while `stroke.active` is false,** and from
  zero after a drag. `vx, vy` still holds the approach to a click, and would push
  the thing just let go of.

`tests/strokes.test.ts` puts every toy that drags through the awkward orders of
events. Add yours to its list.

Sampled once per tick, not per event, so a 1000Hz mouse cannot starve your
simulation. The right-click menu is suppressed on the canvas, so right-drag is
yours to use. Drags are pointer-captured, so a stroke that leaves the canvas keeps
reporting.

Two things worth doing:

- **Interpolate along the stroke** when a fast drag would otherwise leave gaps. `falling-sand` does this to paint a line rather than a row of dots.
- **Make hover do something.** Requiring a click for the primary interaction makes
  a toy tiring. `ripple-pool` ripples on movement alone and reserves the button
  for a heavier effect.

### Clicks, flicks and notches

The held flags answer "is it down", which is all a sim you stir needs. A toy with
a click in it (a button, a switch, something you throw) needs three more things.
`spinner` uses all of them, and `bubble-wrap` feeds one row of fresh wrap per
notch.

- **`pressed` and `released` are edges.** Each is true for exactly one tick, so
  one click is one pop, with no previous-state bookkeeping in the toy. A click
  shorter than a tick is not lost: it reads as pressed for one tick and released
  on the next. They follow the left button only.
- **`vx, vy` is the speed of a throw.** `dx, dy` is one tick of movement, and the
  last tick before a release is usually a short one, because the hand is already
  slowing. `vx, vy` is smoothed over about 40ms and is in pixels per second, so
  it does not depend on the tick rate. It follows the cursor, button or not, so
  it suits a toy that only hovers. For a throw, smooth the stroke's own speed the
  same way from the moment of the grab, as `newtons-cradle` does. A hand that
  stops before letting go reads as zero, which is how a toy tells a throw from a
  placement. When the flick is the whole point, keep the hand's best speed since
  the flick began instead, as `spinner` does: a hand eases off, or runs past the
  thing it is throwing, before the button comes up. Start again when it stays
  slow or turns back, and judge every flick by one lever, or a faster hand can
  come out as a weaker throw.
- **`notches` is the wheel in clicks.** `wheel` is the raw delta, and its size per
  click varies with the browser, the zoom and the display scaling. `notches` is
  a whole number: one click of a detented wheel is 1, and a trackpad's stream of
  small deltas adds up to one every 100 pixels. Map one notch to one step of
  something and the wheel's own detent becomes the toy's haptics.

## Controls

Declare them, and the shell renders a two-way-bound panel. You never write DOM.
A toy that declares none gets no panel and no Controls button: if it has
settings, it draws them on its own canvas, as Sand Table does with its dials.

Mark a control `onCanvas: true` when the toy draws it itself but it should still
be remembered and put back by Reset. The shell leaves it out of the panel, and a
toy whose controls are all marked gets no panel at all. Read it with `params` as
usual and write it with `params.set`. `drawing-gears` does this for its whole
bench.

```ts
controls: [
  { id: 'speed', type: 'range', label: 'Speed', min: 0, max: 10, step: 0.1, default: 3, unit: 'x' },
  { id: 'trails', type: 'toggle', label: 'Trails', default: true },
  {
    id: 'mode',
    type: 'select',
    label: 'Mode',
    default: 'calm',
    options: [
      { value: 'calm', label: 'Calm' },
      { value: 'wild', label: 'Wild' },
    ],
  },
  { id: 'ink', type: 'color', label: 'Ink', default: '#49b8ff' },
  { id: 'boom', type: 'action', label: 'Shake it' },
];
```

Read them:

```ts
ctx.params.num('speed'); // number
ctx.params.bool('trails'); // boolean
ctx.params.str('mode'); // string
ctx.params.rgb('ink'); // [r, g, b] normalized 0..1, cached until the hex changes
ctx.params.onAction('boom', () => {}); // returns an unsubscribe function
ctx.params.set('speed', 5); // write back; the slider follows
```

Reading an id you did not declare throws with a message naming the id. That is
deliberate: a typo in a param name is otherwise a silent `NaN` three frames later.
`onAction` is the one that does not check: it takes any id, so a mistyped one is a
handler that never runs.

Add a `help` string to any control and it becomes a tooltip. Use it for the one
setting whose name is not self-explanatory, not for all of them.

The shell remembers every value that is not at its default and starts the toy with
it next time, so read a control in `setup` and never assume its default. A stored
value that no longer fits is dropped, or for a range moved to the nearest step
between `min` and `max`. Renaming a control's `id` loses what people had set.
State you keep outside `controls` is not remembered.

Give a range `springs: true` to make it a lever held against a spring. It goes
back to its `default` as soon as it is let go, and the shell never remembers
it. A click, a key or a wheel notch on it is a short push that lets itself go.
Read it in `update` as how hard the toy is being pushed now, and keep what the
push has done (a speed, a position) in the toy. `spin-art` drives its plate
this way: the lever is the motor, and the plate is a flywheel that runs down.

### Where the panel goes

The panel sits beside the toy and never over it, in one of three styles: a column
at the side, or a dock along the bottom with bars or with dials. The user picks one
for each toy with the switch on the panel, and the shell remembers it. Say which to
start with by `panel: 'column'`, `'bar'` or `'dials'` in the definition. The column
is the default. It shows each option of a `select` as a button for one-click access.
Set `dropdown: true` on a long `select` to keep the other controls within reach.
In the side panel it then sits on one line with its label.
Two `toggle` controls in a row, each with a label of 11 characters or fewer,
share a line in the side panel.
Both docks always use a dropdown and suit a wide toy with few controls.

Where there is no room for the style a toy starts with, the shell starts with
another. In a window no more than 520 wide, which is a phone held upright, a column
becomes the bar. In one no more than 440 high, a phone on its side, a dock becomes
the column. A style the user picks is kept for the kind of window it was picked in:
upright, on its side, or roomier than either. So a phone has one for each way up,
and neither touches what a desktop window has.

A dial clicks from mark to mark and never rests between. A range with 11 positions or
fewer has a mark for each, and so does one that counts in ones up to 16. Any other has
about ten, spaced from its default, and the steps between are there in the bar and the
column. So a coarser `step` is the way to choose the positions yourself.

On a touch screen the controls are 44px tall, so a dock is taller there than the
same dock under a mouse. The bar at the top keeps to its 60 pixels there too.

The shell settles the panel before it gives the toy a size: when the toy opens,
when the window changes and when the controls are shown or hidden. A toy is never
told a size that is about to be replaced.

So the canvas changes size whenever the panel is shown, hidden or moved. A
`resize()` that starts the toy afresh would lose what the user has made, and so
would one that drops whatever is out of view for the moment. Test it with a size
smaller and back again, with something made at the far edge: `tests/drawings.test.ts`
does this for several of the toys that keep a drawing. In the smallest window, 420 by 320, a
dock leaves a canvas only 140 high, and the bar at the top covers 60 of that.

### Guidelines that keep the panel usable

- **Six controls is plenty.** If you want more, the toy is probably two toys.
- **Defaults must be the best version of the toy.** Someone who never opens the
  panel should still get the good experience.
- **Every range needs a sensible `step`.** The readout picks its precision from it,
  and without one it is a hundredth of the range.
- **`params.set` is for the toy talking back**, such as the wheel resizing a brush.
  Do not use it to fight the user for control of a value.

## Randomness

`ctx.rng` is a seeded mulberry32. Same seed, same sequence, every run.

```ts
ctx.rng.next(); // [0, 1)
ctx.rng.range(2, 9); // [2, 9)
ctx.rng.int(0, 4); // integer [0, 4)
ctx.rng.normal(); // roughly standard normal
ctx.rng.pick(['a', 'b']);
```

Use it rather than `Math.random()` so behaviour is reproducible and testable.

## Helpers

```ts
import { clamp, lerp, remap, smoothstep, damp, wrap, TAU } from '@sdk';
```

`damp(current, target, rate, dt)` is the one worth knowing. It is a
frame-rate-independent exponential approach, so the same `rate` behaves
identically at any tick rate. Reach for it instead of `lerp(a, b, 0.1)`.

Colour helpers:

```ts
import { hexToRgb, rgbToHex, mixRgb, buildRampLut, packRgba } from '@sdk';
```

`buildRampLut(stops)` returns a 256-entry `Uint32Array` of packed pixels in the
little-endian `0xAABBGGRR` layout that `ImageData` uses, so a CPU sim can index it
and write straight into a `Uint32Array` view of the pixel buffer. `falling-sand`
is the worked example.

`createDetent(at, clicks)` is how a knob you draw yourself should move. Give its
`update(dt, rest, hand)` the position it has clicked to and where the hand has turned
it, and draw it at `shown`: it holds, and springs over to the next position.
`clickOver(hand, rest)` says which click that is. The detent works along the scale, 0
to 1, with `clicks` the number of steps from end to end, and `clickOver` counts in
clicks, so give it both positions multiplied by `clicks`. `glint` is 1 as it lands and fades,
for lighting the mark. Call `knobClick(up)` when a hand turns it to another position,
for the sound. It needs no volume control of yours. Sand Table and Hourglasses do all
this for their brass dials.

Mazes are in the SDK too, for Growing Maze, Marble Maze and Maze Page. `squareMaze`,
`hexMaze` and `roundMaze` give a grid: cells, every wall there could be, and `at(x, y)`
for the cell at a place. A corridor is 1 wide and the middle is at 0, 0, so scale the
canvas to suit. Which walls are open is a `Uint8Array` of your own: `carveMaze` makes a
whole one, `createCarver` opens one wall a step and grows from corridors opened by hand,
and `openDeadEnds` adds loops. `mazeDistances` measures from one cell to every other, and
`mazeStepBack` walks back along that. `traceWall` and `tracePassage` add to a path, and
`alongPassage` moves something between two cells; use them, and round mazes bend as they
should.

## Sound

Toys are silent unless they have a reason not to be. A toy that makes a sound
must make it only in answer to the pointer, and must offer a control that
takes it down to nothing.

The speaker in the bar over every toy switches all sound off and on. While it is off
`audio()` returns null, so a toy that drops its sounds then has nothing more to do.

```ts
import { audio, audioOut } from '@sdk';

const ac = audio(); // the shared AudioContext, or null
if (ac) {
  /* build a few nodes, end them in audioOut(ac), and start them at ac.currentTime */
}
```

`audio()` returns one Web Audio context shared by every toy. It returns null
until the page is allowed to play (a browser starts audio only after the user
has clicked the page; before that it creates nothing, and after it, it asks a
stalled context to resume once at a time) and where there is no Web Audio, as
under the tests. Drop a sound when it returns null rather than queueing it, or
everything queued plays at once when the context wakes. Connect through a
`GainNode` of your own, connect that to `audioOut(ac)` and disconnect it in
`dispose`; never close the shared context. `audioOut(ac)` is where every toy's
sound comes together, and it takes the place of `ac.destination`: Record takes
a video's sound from it, so a toy that goes straight to `ac.destination` is
heard and not recorded, and a test fails for it. Call `setVolume(gain, volume, last)` from `update` every tick, so
that turning the volume down also quiets sounds already ringing; it glides
over a few milliseconds, so the change does not click. `volume` is 0 to 1, and it
returns the value to pass as `last` on the next tick.
`bubble-wrap` is the worked example: its pops are filtered noise and a short
falling tone, synthesised per pop, with no audio files. `newtons-cradle` adds
two things worth copying: one sound a tick for the hardest of many collisions,
timed to the substep it landed on, and silence through the motion a toy opens
with, until the user first touches it.

## Hearing

A toy can keep time with a sound in the room. It asks for the microphone, and a
prompt is not quiet, so the rules are stricter than for making a sound:

- **Listen only when asked.** Call `listen()` in answer to a button of the toy's
  own that says what it does, never in `setup`. Make it an `action` control and
  not a `toggle`: a toggle is remembered, and the toy would open the microphone
  by itself the next time it is opened.
- **Stop in `dispose`,** and when the user presses the button again. Until then
  the microphone stays open, even while the window is hidden and the toy is
  paused, so say so in the button's `help`.
- **Say what happened.** A refusal looks like nothing at all unless the toy says
  so, and so does a quiet room. Show that it is listening, and that it hears.

```ts
import { listen, type Ear } from '@sdk';

let ear: Ear | null = null;
ctx.params.onAction('listen', () => {
  if (ear) ear.stop();
  ear = ear ? null : listen();
});

// in update:
ear?.read(dt);
ear?.state; // 'asking', then 'on', 'refused', 'none' (nothing to hear with) or 'unavailable'
ear?.level; // how loud it is, 0 to 1 (also .bass, .mid and .treble)
ear?.beat; // a beat fell since the last read

// in dispose:
ear?.stop();
```

`listen()` returns at once, and the user's answer arrives later: watch `state`.
Until it is `on` an ear hears silence, and so it does wherever there is no
microphone or no Web Audio, as under the tests. In the Android app, which has no
microphone permission, nothing is asked and the state is `unavailable` at once.
Call `read(dt)` once a tick,
with the real `dt` and not one scaled by a speed control.

The four levels are each measured against how loud that part of the sound has
been in the last few seconds, so quiet music fills the range as well as loud,
and what is quieter than a room's hum counts as nothing. `beat` is true for the
one read in which a beat fell, at most five a second. Give a beat something slow
to drive: Jellyfish lets it start a squeeze, and its glow comes on over several
frames, so no sound however fast can make the picture flash.

What is heard is measured in the page and nowhere else. It is not recorded, not
sent anywhere, and never played back, so a microphone beside a speaker cannot
howl. The browser's own echo, noise and gain processing is asked off, since it
is tuned for a voice and takes the music out. An ear has a context of its own,
so the speaker in the bar does not stop it.

The maths is separate from the microphone, for tests: `createHearing()` takes
the power in three parts of a sound and gives the same levels and beats, and
`bandPower` reads one part out of an analyser's spectrum. `tests/fake-microphone.ts`
is a microphone that hears whatever a test plays into it.

## 2D toys

You get a `CanvasRenderingContext2D` with `alpha: false`. Clear it yourself.

The fast pattern for grid simulations, which Falling Sand and Ripple Pool use:

1. Keep the sim on a small offscreen canvas at one cell per pixel.
2. Write packed colours into a `Uint32Array` view of an `ImageData`.
3. `putImageData` onto the offscreen canvas.
4. `drawImage` it scaled up to the real canvas.

Set `imageSmoothingEnabled = false` when the pixels are the point (sand) and
`true` when they are not (water).

## WebGL toys

You get a `WebGL2RenderingContext`. For the common "CPU does the physics, GPU does
the look" shape there is a helper:

```ts
import { createFullscreenShader } from '@sdk';
import source from './my.frag?raw';

const shader = createFullscreenShader(gl, source);

// in render:
shader.use(ctx.width, ctx.height);
gl.uniform2f(shader.uniform('uRes'), ctx.width, ctx.height);
shader.draw();

// in dispose:
shader.dispose();
```

It covers the viewport with one oversized triangle generated from `gl_VertexID`,
so there are no buffers or attributes to manage, and it caches uniform locations.
Shader compile errors throw with the driver's log attached, and the shell shows
that message instead of a blank canvas. If you need your own vertex shader,
`createProgram(gl, vertexSource, fragmentSource)` compiles and links with the same
error reporting. `hyperflake` is the worked example: it keeps its segments in one
buffer, draws them all with a single `drawArraysInstanced`, and frees the buffer,
the vertex array and the program in `dispose`.

### Simulating on the graphics chip

A pass that draws into a texture, and reads it back in the next one, can simulate far
more than JavaScript can. `createRenderPair` makes the two textures it takes:

```ts
import { createRenderPair } from '@sdk';

const field = createRenderPair(gl, { width: 512, height: 288, formats: ['rg16f'] });

// in update, for these are the simulation:
field.to.bind();
step.use(field.to.width, field.to.height);
gl.bindTexture(gl.TEXTURE_2D, field.from.textures[0]);
step.draw();
field.swap();

// in render:
gl.bindFramebuffer(gl.FRAMEBUFFER, null);
shader.use(ctx.width, ctx.height);

// in dispose:
field.dispose();
```

- `createRenderTarget` makes one, for what is drawn and read within a tick. Both throw a
  clear message when the driver cannot do it.
- More than one format gives as many textures, drawn to at once with
  `layout(location = 1) out vec4`. Every driver can do four, and asking for more than this
  one can do throws. `mipmaps: true` leaves room for `gl.generateMipmap`.
- `rgba32f` needs `filter: 'nearest'`, and throws without it.
- `pair.resize(width, height)` keeps what is in it, stretched to fit. If the driver refuses
  the new size it throws, and the pair is still the old one. A grid that does not depend
  on the window needs no resize at all: Liquid Light shows as much of its dish as covers
  the canvas.
- **Half floats lose a little every time.** Some graphics chips round down when they
  store one, and a value that is copied sixty times a second fades to nothing in a few
  minutes. Round it in the shader, up or down by chance, as `keep` does in
  `liquid-light/passes.ts`.

Two notes:

- `gl_FragCoord` is y-up; the pointer and everything on the CPU side is y-down.
  Flip once at the top of `main`: `vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);`
- **You must free GPU resources in `dispose`.** The host loses the context when a
  toy is swapped out, but leaking programs while a toy is running is still on you.

## Performance budget

A toy should hold 60fps on integrated graphics at 1080p. Concretely:

- CPU grid sims: keep it under about 300k cells per tick. Expose the cell size
  as a control and default it to a comfortable value rather than the prettiest
  one, as Falling Sand's grain size does.
- Fragment-shader metaballs: the per-pixel loop is the cost. 64 elements is the
  practical ceiling for a full-screen pass. Ferrofluid caps there, Lava Lamp at 48.
- Allocate in `setup` and `resize`, never in `update` or `render`. A `new
Float32Array` per frame will show up as jitter.

If your toy genuinely needs more, expose the cost as a control and default it low.

## Testing

Tests go in `tests/`, which runs under Node with no DOM. Keep the interesting
maths in functions that take numbers and return numbers, and it becomes testable
for free.

How a whole toy behaves can be tested too. `runToy` in `tests/toy-harness.ts` runs
a real toy in the real host with the browser faked: you send it pointer events,
move time on tick by tick, and compare what it draws. `tests/strokes.test.ts` and
`tests/drawings.test.ts` are the worked examples. What it cannot tell you is
whether the toy looks right, so open it and look.

```bash
npm run verify   # types, lint, tests
```
