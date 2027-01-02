# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Jellyfish**: a bloom of moon jellies in dark water, already swimming when
  it opens. Each bell squeezes, throws water out behind and glides, and has to
  keep doing it to hold its own depth, so the bloom bobs. Tentacles and arms are
  threads that never stretch and go where the water goes. The water is a coarse
  grid of currents: move the cursor and it drags one through the tank, which
  tips the bells, streams the threads and sets the motes in its wake alight, as
  stirred sea water does at night. Click and the touch spreads as a ring:
  whatever it reaches lights up, the light runs down the tentacles, and the
  jelly starts away. The light comes on over several frames and a fast hand
  holds it up instead of blinking it. Hold the button and they come to the
  light in the hand. The wheel adds a jelly, which swims up from below, or
  takes one away. Three looks: deep blue, a black abyss with brighter colours,
  and a lagoon in daylight. Jellies (1 to 14), size, tentacle length, glow and
  pace. It makes no sound, and it can listen: press Listen and it asks for the
  microphone, then squeezes on the beat of what it hears, the near ones a
  moment before the far ones, glows with the loudness and glints its motes
  with the high notes. A light in the corner shows what it hears, and a line
  there says when the microphone is refused or missing. Listen is a button and
  not a setting, so the toy never opens the microphone by itself. Once on, it
  stays on, even with the window hidden, until Listen is pressed again, the toy
  is reset or you leave it. The Android app cannot listen, and says so.
- **Hearing in the SDK**: `listen()` gives a toy an ear, which asks for the
  microphone and reports how loud it is, the same for the low, middle and high
  part of the sound, and each beat. Levels are measured against the last few
  seconds, so quiet music counts as much as loud. What is heard is measured in
  the page and is never kept, sent or played back. A toy may listen only when
  the user asks it to, by a button of its own. `createHearing` and `bandPower`
  are the same maths without a microphone. See Hearing in docs/TOY_API.md.
- **Hyperflake**: a snow crystal that lies in four, six or eight dimensions,
  and the shadow it casts on the screen. It has six arms in each of two, three
  or four planes that are all at right angles to one another, and an arm
  branches within its own plane and out into another. Moving the cursor turns
  the whole crystal through the dimensions the screen does not have: the
  middle of the window shows the first plane alone, further out the others
  come in one after another, and going round the middle swings their branches
  like vanes. Because every plane is turned together, the shadow is a
  six-sided flake from every view, which `tests/hyperflake.test.ts` checks.
  Each plane has a colour of its own, and what lies out of the screen is drawn
  fainter and softer. A click melts it and grows another, the wheel spins it
  (no faster than a turn in about four seconds), and left alone it drifts. A
  press that moves is not a click, so on a touch screen it can be steered and
  kept. It is the
  first toy to draw geometry of its own on the graphics chip: one strip for
  each of up to 41,000 segments, placed there for the view of the moment. It
  makes no sound.
- **Record**: a button in the bar of every toy films it. Click it, play,
  and click it again: the video is saved with your other downloads, as an
  MP4 where the browser can make one and a WebM where it cannot. It shows
  the toy alone, without the bar, the controls or the buttons, at 30 frames
  a second, with the toy's sound as it is heard: what the speaker in the bar
  silences is silent in the video too. A recording stops and saves itself after two
  minutes, when the toy changes size (the window, or Hide controls) and when
  you go back to the shelf, and it waits while the window is hidden. Reload
  or close the page while it records and the browser asks first, since that
  would lose the video. A canvas of an odd width or height is recorded
  one pixel smaller, at an even size: given an odd one, a graphics card's
  encoder drops the first frames, up to 0.8 seconds of them, and the picture
  then runs that far ahead of the sound. If the sound will not start within a second the
  video is made without it, and the toy stays quiet until it is done, so
  that the video is still what was heard. The
  Android app does not have the button yet, since it can keep a picture but
  not a video. Neither does the desktop app, whose window closes without
  asking and would take a recording with it, nor an upright phone, whose bar
  has no room.
- **`audioOut(ac)`** in the SDK: where a toy's sound goes. It is what the
  speaker in the bar silences and what a video listens to.
- **A way to the privacy page from the shelf.** The footer has a **Privacy**
  link, and on a phone, where there is no footer, the header has it. In the
  Android app it opens the copy inside the package, as Google Play asks. The
  page now says who to write to and how to erase what Trinket remembers on
  Android, on the website and in the desktop app on Windows. Its link back
  goes to the shelf, and leaves nothing extra for Back to go through.
- **Sprung ranges.** A range control marked `springs: true` goes back to its
  default when it is let go, and is never remembered between launches.
- **A dropdown beside its name.** In the side panel a select marked
  `dropdown` now sits on one line with its label, as a colour does.
- **Two switches on a line.** In the side panel two short switches that
  follow one another now share a line. On a phone the rows of the docked bar
  sit 2 pixels closer.
- **Spin Art** lets you pour ink on a spinning plate. Hold to grow a pool,
  sweep out a thread or use Ribbon for two colours. Pick Ink and Ribbon
  ink 2 in the panel, or left- and right-click the swatches with Ribbon
  selected. Roll the wheel to change the first ink without switching
  tools, or roll it over the rim to give the plate a shove. The controls
  start along the bottom. Speed is a sprung lever: push it to drive the
  plate, and let go to let it run down like a flywheel, for about twenty
  seconds from full speed. A cyan arc shows its speed. Grab the rim to
  brake or flick it to throw paint.
  Loose chain picks up colour from the plate. Lay chain pauses the plate
  and dips up to 64 beads in the selected ink. Draw an S, release and
  move the middle beads to reshape the loop. Changing the ink dips a
  resting loop again. Pull either cyan end more than one link and let go.
  The rest of the chain slips through that point, drawing fine fans of
  colour before the plate starts up again. Rake draws seven grooves,
  Stir folds a patch and Twirl winds it up. Marble keeps the colours
  drifting while the plate spins.
  Tilt pulls ink straight towards the pointer. Hold twice as far from the
  centre for twice the pull. Set Runniness to zero to keep fine lines.
  Tap Sponge on the plate to print the selected ink. A longer press fills
  in more of the texture. Drag the sponge through wet colours to pick
  them up and leave a speckled trail that fades as the sponge empties.
  The sponge still wipes up splashes on the worktop. Use Squeegee or a
  right-drag to clear a path through the paint.
  Pass Torch over a finished pour to open cells of nearby colour. A quick
  sweep makes tiny cells. Pause to grow larger ones. They stay in the wet
  paint and move with it. Clean plate clears both surfaces at once.
  Paint chooses what the ink is made of: Gloss, Neon, Metallic or Glitter.
  Each paint keeps its own look as the colours run and fold together, so a
  neon pink can lie beside a metallic gold. Pour, Ribbon, Lay chain and a
  Sponge print lay the chosen paint. Black light turns the room lights off:
  neon glows, white shows blue, glitter still flashes and the rest goes dark.
  Cleaner sets a small mop robot on the bench: it drives round the plate to
  the nearest splash, scrubs it away and parks against the rim when the bench
  is clean. Its pads take the colour of the paint they last mopped.
  Save picture keeps the painted disc at 1600 by 1600 pixels with transparent
  corners, under whichever light is on. The fluid simulation uses WebGL2 and
  floating-point textures.
- **Splat** is a wall to throw paint at, with something standing in front
  of it. Click to throw a glob straight in, hold for a bigger one, or flick
  and let go to fling it on past the cursor, smeared the way it went. Swing
  the hand while holding and specks fly off it. Throw picks a glob, a
  balloon that bursts every way at once, a bucket that lands as a sheet, or
  a spatter of drops. The paint lands as a splat with fingers and loose
  drops, squeezed to the shape of whatever it hit, and then runs: down the
  wall, round the side of the target, and never across the flat of the
  table. Drips sets how far, and at zero it stays where it lands. Eight
  pots of paint stand down the side; click one or roll the wheel. Finish
  makes the next throw gloss, matte, metallic or glitter, and each throw
  keeps the finish it was thrown with. Move the pointer to tip the light.
  Target stands a ball, a vase, a bust, blocks or a duck on the table, or
  nothing, and Wall is canvas, brick, concrete, planks or tile: paint runs
  farthest on tile, and a change of wall keeps the paint. Landings are
  heard, with a volume that goes to zero. Save picture keeps the whole
  scene at 1680 by 1176 pixels, without the pots or the hand. It uses
  WebGL2 and floating-point textures.
- **An Android app.** The site, carried inside the package and shown in a web
  view, for Android 10 and later. It asks for no permissions and never goes to
  the network. Back goes from a toy to the shelf, **Save picture** puts the
  PNG in `Pictures/Trinket`, and turning the phone over does not start a toy
  again. It is in `android/`, and [docs/ANDROID.md](docs/ANDROID.md) says how
  it is built and signed. Run on the Android emulator, not yet on a real phone.
- **Bonsai**: a little tree to keep as the years go by, in a glazed pot
  before a round window. Time passes on its own: a year is eighty seconds,
  the seasons turn, the tree puts on a flush of growth in spring and next to
  none in winter, and a tag on the wall counts its years. The wheel winds
  time on, a season to the notch, as a time-lapse, and choosing a season
  winds on to it. **Time** sets how fast the years go, and at nothing time
  waits for the wheel. It opens as an old tree, in its thirteenth year, and
  **New tree** plants a seedling to raise from the soil. A tree looks its
  age: over ten years the bark furrows, the foot spreads into roots over the
  soil with moss between them, and a dead snag bleaches on the trunk. There
  are four kinds: a cherry that blossoms, a low wide maple with leaves like
  hands and the reddest autumn, a pine with level pads of needles that stays
  green under the snow, and a willow whose long twigs hang. No two trees are
  alike, and each stands in a tray, an oval, a bowl or a tall pot, each with
  a glaze of its own. Its tools stand on the table: a pair of shears, a coil
  of copper wire and a watering can. Click one to pick it up, click the tree
  to use it, and click the table to put it down (another tool, or the other
  button, does as well). An empty hand cuts nothing: a drag bends the limb it
  holds, a twig at once and a trunk in a long curve, and bare wood springs
  back when it is let go. It takes wire to shape a tree: a click with the
  coil winds wire along a limb, a drag with it binds the limb as it bends,
  and bound wood stays where any hand puts it. Once the tree has grown into
  its new shape, in a year or so, the wire comes off by itself. Taken off
  sooner, with another click of the coil, the wood springs back. The shears
  cut where they click: what is beyond falls in one piece, and the stub buds
  again in a hurry. Swept through the leaves, they trim those. The can is
  carried upright and pours while the button is held. A watered tree grows
  several times as fast as one in dry soil, whose leaves hang, and nothing
  dies of it. A ring, a line or a glow on the wood shows what the next press
  would take hold of, cut or bind, and the cursor shows what the hand would
  do. **Undo** takes back the last cut, wire or bend, eight deep. Left alone
  a tree does not stay as it was trained: twigs grow on and old wood buds,
  year after year. Cut at the foot, the whole tree comes down and a new one
  grows on the old stump.
- **Swirl**: a slow spiral in a porthole, drawing inward. Look into the middle,
  then click: it stops dead, and the still picture seems to swirl on. Drag
  turns it, a throw coasts back to its own pace, and the wheel winds the arms
  tighter or looser. Its colours morph slowly through four sets, or stay on
  one. A turning spiral is a moving striped pattern, which a few
  people are sensitive to, so the toy is built inside limits taken from the
  seizure guidelines: two close colours that differ in hue far more than in
  brightness, no more than 2.5 bands a second past any place, a disc of at most
  a fifth of the window, and no flashing at all. While a resize is moving it the
  bands are put away, and they fade back once it is still. `tests/swirl.test.ts`
  measures each of them from what the toy draws. docs/VISUAL_HYPNOSIS.md is the research
  behind it, including why it claims to do nothing.
- **Poi**: lights on tethers, already spinning a flower when it opens. Left
  alone it goes through four of the flowers a spinner learns first, drawn from
  the turning alone so that they come out true. Move the pointer and the
  handles are yours: the heads are weights on real tethers, a hand going round
  spins them up, and they go on turning a while after it stops. One pointer
  swings up to four, their hands set evenly round the middle of the window and,
  with more than one, a tether inside its edges, so that none is swung out of
  sight. A click throws sparks, the left button held reels the tethers in and
  the spin quickens as a skater's does, the right lets them out, and the wheel
  adds a poi or takes one away. Three looks: Prism, whose trails run through
  every colour, Ember, which is fire, and Neon, a lamp of one colour to each.
  Six seconds without moving and it takes the handles back. A click's flare
  swells and fades slowly enough that fast clicking holds it up and cannot make
  it blink.
- **Spinner**: the first toy built around a click and a throw instead of a
  simulation to stir. Click it and it spins, faster with every click. Flick it
  and a quick hand gets back more than it gave, wherever the flick ends, and a
  row of flicks winds it up. Hold it still to stop it, or brush the cursor
  across it with no button at all. The ring
  around it is a dial that moves one detent per wheel notch, or by dragging,
  and whichever colour sits under the index is the colour the spinner takes.
- **Bubble Wrap**: a sheet of bubbles that hold out for a moment and then give.
  Click one, sweep across a row with the button held, or rest the cursor on one
  with no button at all. Right-drag refills them, each wheel notch feeds one
  fresh row, and a finished sheet refills itself from the last bubble popped.
  Each pop makes a sound: a crack, a puff of air and a soft knock, made on the
  spot so no two are alike, lower for bigger bubbles. A Volume slider takes it
  down to silence. The SDK gains `audio()`, one shared Web Audio context for
  any toy that offers sound, and `setVolume()`, which glides a toy's output
  gain so turning the volume down also quiets sounds already ringing.
- **Newton's Cradle**: a row of chrome balls on strings, clacking from the
  moment it opens. Pull a ball aside and let go, or pull two; a throw strikes
  harder than a drop. Only a click takes hold of a ball: a cursor passing over
  the row leaves it alone. One ball in sends one out and two in send two, and
  each wheel notch taps an end ball. Steel, brass or glass, three to seven
  balls, and an air control that goes down to no friction at all, where the
  swing never stops. Once you have touched it, every hit clacks, as loud as it
  was hard, so a long swing fades as it runs down; each finish rings its own
  way, steel bright and short, brass warmer, glass a long high tink. A Volume
  slider takes it down to silence. The swing it opens with stays silent.
- **Zen Garden**: sand raked into crisp, lit grooves. Drag a rake through it
  and the grains pile up beside each tine; cross an old stroke and it is
  erased, as it would be. The wheel adds and removes tines, right-drag smooths
  the sand flat, and the stones can be picked up and dragged, leaving a shallow
  trench. It opens already raked in lines and rings, and "Rake it for me" and
  "Smooth it over" do what they say. Six colours of sand, up to five
  stones.
- **Sand Table**: a steel ball that never stops, ploughing a round tray of
  sand. Slow, unrelated drifts make the figure breathe and wander, and every
  change glides from where the ball is now, so it morphs between rosettes,
  petal rings and spirals forever, with no wiping and no waiting. Drag in the
  sand to steer the ball (let go and it carries on from where you left it), click
  for a new figure, roll the wheel for one more or one fewer petal, and
  right-drag to smooth. It moves slowly, like a real sand table. It has no
  panel: nine brass dials in a column each side of the tray set the speed, the
  petals, which figures it draws, how much it drifts, how long a morph takes,
  how often it picks a new figure, how fast old grooves settle away, the size
  of the ball and the sand, in six colours. A brass push button lowers an arm
  that sweeps once round, heaping sand ahead of it and combing the tray fresh
  behind.
  Drag a dial up or down to turn it, or click it round with the wheel.
- **Ant Farm**: a colony between two panes of glass, digging from the moment it
  opens. Ants bite sand out of a tunnel a mouthful at a time, carry it up and
  tip it past the crest of a hill as loose grains, so the hills show the colours
  of the layers it came from. Drag a finger through the sand and it leaves a
  furrow at once, which the ants put before their own digging: they tunnel to
  it, widen it and keep looking in on it afterwards. Click to drop food, which
  they carry down a crumb at a time to a larder; right-drag to pour sand, a
  different colour each pour, and they dig out what it buried. Once a seventh
  of the ground is hollow they carry the hills back down into the oldest
  tunnels, yours too once they are dug and its own are used up, and dig new
  ones in their place; when there is no tunnel they can fill in, they dig on
  regardless. (Known fault: in a very small farm a colony can still come to a
  stop, with every ant idle or only the hills changing.) One ant in four keeps
  house and wanders the rooms. Ants, speed (also on the wheel), four kinds of
  sand, digging off, and Shake it, which caves the tunnels in and leaves the
  layers sagging where they fell.
- **Aquarium**: a planted tank of tropical fish that fills the window, swimming
  from the moment it opens. Neon tetras and tiger barbs in shoals, two
  angelfish, gouramis under the surface, guppies, and catfish working the
  gravel, among tape grass, sword plants and a piece of driftwood, with an air
  stone bubbling in the corner. A fish cannot slide sideways: it turns round and
  swims, and its tail beats faster the faster it goes. Click to drop a pinch of
  food, or drag to sprinkle a trail of it, and they race for it; what reaches
  the gravel is cleared up by those that live there. Right-click taps the glass
  and they scatter, and a finger held there keeps them off. The wheel turns the
  lamp down from day to moonlight, and they slow as it goes. Fish, lamp,
  bubbles, and Feed them.
- **Clouds**: a sky over low hills, with clouds already drifting in it when it
  opens (unless Clouds was left at 0, which keeps the sky for yours alone).
  Hold the left button to puff up a cloud and draw with it; a slow hand leaves
  the air still, so the cloud stays where it was put, and a fast one drags the
  air along and curls it. Keep holding in one place and the cloud grows heavy,
  darkens underneath and rains itself light again. Right-hold wipes cloud
  away. What kind of cloud it is goes by how high it is, as in any sky: mist over the hills, heaped cumulus above that, a flock of small puffs
  higher up, and at the top wisps of ice that the wind combs into fibres. A
  great mass stays a heap at any height, so only what is thin up there turns
  into a flock or a wisp. The sky makes its own of five kinds (heaps, towers
  that stand into the wisps with an anvil and rain from a dark base, flocks,
  mares' tails, and layers, now and then as a bank of fog), a bit of each or
  the one that Sky asks for, swelling up a puff at a time and thinning away
  again. The vapour is a small texture on the graphics chip that slides with
  the wind, so a cloud keeps its shape for minutes; the picture is made from
  it every frame and lit by counting the cloud between each pixel and the sun.
  Hour turns the sun from sunrise over noon to sunset, and on to a moon and
  stars. Hour, wind (either way), the width of a puff (also on the wheel), how
  many clouds the sky makes, which kind, and Clear sky. It makes no sound.
- **Murmuration**: thousands of starlings over their roost, already turning when
  it opens. The flock is strung along the line its head has just flown, and
  each bird keeps loosely to its own place on it while it minds its nearest
  neighbours, so a turn runs down the flock and folds it over itself. A bird
  that banks shows all of its wings, which makes the dark bands. Move and they
  follow, circling the cursor; rest the hand for a while and they go their own
  way again. Click or hold the left button to be the hawk: a hole opens round
  the cursor, the fright crosses the flock from bird to bird, and they pour
  back once it is gone. Right-hold calls them in close. Three looks: dusk over
  a reed bed, ink on paper, and a night where they glow. Birds (1000 to 7000),
  spread (also on the wheel) and pace. It makes no sound.
- **Hourglasses**: three brass-capped hourglasses of different heights on a
  dark wooden table, each already pouring at a different stage. A glass that
  runs out waits a moment and turns itself over, so the sand never stops
  ("Flip when empty" turns that off). A brass dial on the table sets how long a
  full glass takes, from 30 seconds to an hour, and every glass keeps that time
  whatever its size; drag it up or down, or click it round with the wheel. A
  brass lever beside it runs the glasses together or one at a time, each
  starting the next as it empties. The grains are a falling-sand automaton in
  each glass's own frame, so the neck meters a thin stream, a cone builds below
  and a crater drains above, and the sand tumbles as a glass is turned. Click one
  to flip it with an eased spin and a small overshoot, drag it round by hand (let
  go and it springs to the nearest upright; held on its side the flow stops), or
  roll the wheel to tip it 15 degrees a notch. One to five glasses, six colours
  of sand and "Flip them all".
- **Spiro Gears**: a toothed wheel rolls round a ring with a pen through one of
  its holes, and draws loops and stars. It opens on a clean sheet and keeps
  still: it rolls when Play is pressed, one line at a time, or when the wheel is
  dragged round or thrown. Wheels are round, oval, triangular, square or
  five-sided, in eighteen sizes, and rings are round, oval, square, triangular or
  a bar. The wheel can also roll in an off-centre hoop that rolls on the ring,
  which puts petals of several sizes in one line. Drag a wheel or a hoop in from
  the tray and drop it inside the ring or outside, and it starts from the tooth it
  was dropped at; right-drag picks up the wheel that is there. Click a hole to
  move the pen. It has no panel: a bench on the canvas has the tray, twelve inks,
  four widths and a pen that lifts; play, direction, single teeth, speed and
  "Finish this line"; "Hide gears", which leaves only the drawing; and a list of
  the lines on the sheet. Click a line there or in the drawing to change its ink
  or width, turn it round, hide it or delete it, or drop an ink on it. Every
  change can be undone, a clean sheet too. The tooth counts are real, so every
  figure closes and everything drawn with one ring lines up. The wheel moves as
  steadily with corners as without, and its lines are as smooth on a bar as on a
  round ring. The sheet holds 24
  lines, and the next one drawn after that replaces the first. A small window
  shows one side of the bench at a time, at a size that can be read and pressed.
  The research behind it is in `docs/SPIROGRAPHS.md`.
- **Kaleidoscope**: ribbons of colour woven between mirrors. Move to draw, with no
  button at all, or hold the left button for a line that is bolder and lasts
  longer. A line thins to a hair as it goes, and a quick flick leaves a thinner
  mark that is gone sooner. The mirrors stand still while what is inside turns,
  so the pattern opens and folds; right-drag turns it by hand. The wheel sets how
  many points there are, from 3 to 16. Six sets of colours. It opens with a figure
  and draws on by itself while nobody does, which "Draw by itself" turns off.
- **Growing Maze**: a maze that carves itself out of dark stone while you watch,
  round, square or hexagonal. Drag to carve corridors of your own, which it grows
  into the rest. Click to pour water: it floods every corridor it can reach, its
  colour drifting as it goes, and runs on when a wall in its way is opened.
  Right-drag puts walls back. A thread of light shows the way from the cursor to
  the last drop, and the wheel sets how wide the corridors are. A finished maze
  rests a while, then dissolves and another grows.
- **Marble Maze**: a wooden labyrinth box seen from above, with no holes in it.
  It tilts toward the cursor with no button held, and steel marbles roll through
  it. Pick one up, right-click for one more (up to twelve, also on the wheel), or
  click the board and its walls sink and others rise. It sways by itself, in
  silence, until it is touched. After that the marbles knock on the wood, click on
  each other and rumble as they roll, with a Volume slider down to silence.
  Walnut, oak or slate.
- **Maze Page**: a maze printed on dark paper, to trace with a line of light. Click
  once and the line follows the cursor with no button held, until the next click;
  or hold and drag. It keeps to the corridors, forgives a shaky hand and draws back
  when you do. Right-click takes back a line, and the wheel picks one of six inks. The page holds
  60 lines, and the next one after that replaces the first.
  "Show the way" dots the way through, and Save picture gives the page alone.
- **Tessellation**: tiles that cover the plane with no gap, four ways, picked
  under Tiling. Bend: every side of the tile is a wire, and the same wire is a
  side of the tile next door, so drag any handle and every tile changes with it
  and they still fit. There are five tiles to start from, slid or turned about
  their corners: squares, pinwheels, triangles, hexagons and trefoils. The right
  button irons a wire flat. Flip: Truchet tiles that turn a quarter as the
  pointer sweeps over them, back with the right button, by the notch on the
  wheel, and in a ring that runs out from a click. Melt: squares that kink into
  pinwheels where the pointer warms them, further with the button held, and set
  again behind it. Penrose: kites and darts or rhombs, on a plane that slides
  and glides with a drag, where each notch of the wheel splits every tile into
  smaller ones or joins them back. A window with too many tiles to draw shows
  bigger ones, and a split that did not fit appears in a smaller window. Every
  tiling moves by itself until it is touched, and is kept as it was left while
  another is looked at. Six sets of colours, and New pattern for another start.
- **Mazes** in the SDK: square, hexagonal and round grids, a carver that can work
  one wall at a time, and the way from any cell to any other. `fitCanvas()` puts
  something of any shape in the middle of the canvas, clear of the bar and the Save
  picture button.
- **Liquid Light**: dyed oil and dyed water in a dish on a lamp, as projected
  behind bands in the 1960s. The two never mix: the oil keeps its round, dark
  edges while the dyes marble into raised, lit folds. Hold the left button to
  pour and stir, and hold the right one to press the glass, which spreads the
  liquid until you let go. A cursor passing over with no button held leaves it
  alone. With Stir turned on, the left button stirs without pouring. The wheel
  picks one of eight bottles. Three dishes: backlit, a warm projector full of
  round drops, and two dishes shining on one wall. Left alone, the lamp keeps
  it moving, a drop falls in now and then, and colour seeps in where the dish
  has been stirred flat.
- **Render targets** in the SDK: `createRenderTarget()` and `createRenderPair()`,
  textures of floating-point numbers to draw into and read back, for toys that
  simulate on the graphics chip.
- **Three panel styles**: a toy's controls are a column at the side, a bar
  along the bottom, or a row of dials, and a switch on the panel picks one for
  each toy, which is remembered. The panel used to lie over the toy; now the
  toy makes room for it. In the column every choice is a button in view, and
  every slider has minus and plus buttons, so nothing needs a drag. A dial
  turns by dragging, by the wheel, or by a click on either half. It clicks from
  mark to mark, holding against the hand and then springing over, and lights
  the mark it lands on. There is one for every position where there are few,
  and about ten where there are many. The brass dials of Sand Table and
  Hourglasses do the same. Each position clicks softly. The SDK gains
  `createDetent()` and `knobClick()` for a knob that a toy draws itself. A toy
  names the style it starts with in `panel`.
- **A sound switch**: the speaker in the bar over every toy turns all sound off and
  on with one click, of the toys and of the knobs, and stays as it was left.
- Zen Garden comes raked, and Falling Sand's floor carries on, where hiding the
  controls or widening the window uncovers more of them. Bubble Wrap keeps what
  is popped in the part that a smaller window or the controls leave out of view.
- Hourglasses puts its dial and lever beside the glasses when there is no room
  for them underneath, clear of the bar at the top.
- **Save picture**: a button at the bottom right of every toy saves it as a PNG, to
  wherever downloads go. A toy is saved as it looks, less the brass dials of Sand
  Table and Hourglasses. Spiro Gears saves the drawing alone, without the gears
  or the tray, 2400 pixels square, on its dark background or see-through. A toy
  can choose what to save with the new `picture()` hook and `copyCanvas()`.
- **`onCanvas` controls** in the SDK: a control the toy draws itself, which the
  shell leaves out of the panel but remembers and resets like any other.
- **Pointer edges, flick velocity and wheel notches** in the SDK:
  `pointer.pressed` and `pointer.released` are true for one tick each,
  `pointer.vx, vy` is a smoothed velocity in pixels per second, and
  `pointer.notches` counts whole wheel clicks. See the pointer section of
  `docs/TOY_API.md`.
- **`pointer.stroke`** in the SDK: the movement a tick made with a button held,
  for either button, from exactly where it went down to exactly where it came
  up. Every toy draws, drags and throws with it.
- Trinket opens where you left it: the last toy, or the shelf if you closed it
  there. With several tabs open, that is the one you last looked at. Each toy's
  controls come back as you set them, and Reset puts them back to their defaults
  and forgets yours. A toy that breaks is not reopened at the next launch, and
  its settings are forgotten in case one of them did it. The dials on Sand
  Table's and Hourglasses' own canvas are not remembered yet, and the window that
  `run.py` opens starts afresh each time, because its browser profile is
  temporary.

### Changed

- A toy connects its sound to `audioOut(ac)` and no longer to
  `ac.destination`, which a video cannot hear. Bubble Wrap, Newton's Cradle,
  Marble Maze and the click of a knob have been moved over, and a test fails
  if a toy goes straight to the speakers.
- **License**: Trinket is now under the Apache License 2.0 instead of MIT. It is
  as free to use as before. The new `NOTICE` file carries the credit, and anyone
  passing on Trinket or something built from it has to keep that credit with it.
  Copies published before this change stay under MIT. The foot of the shelf now
  says who made it, with a link to the source. The production build carries both
  files, as `LICENSE.txt` and `NOTICE.txt`, so they are published with the site.
- **The shelf shows the toys, and holds one up.** It was a grid of cards with
  nothing on them but words. Now every toy is a picture of itself in play, in a
  row along the bottom of the window. Rest the cursor on one, or click it, and
  the shelf holds it up: a large picture of it, its name, what it does and who
  made it, with the window lit in its colours. Nothing opens until you press
  Play, or the large picture, so a toy can be read about first, with a finger
  as well as with a cursor. Play is in the same place for every toy, so it
  does not move as they are looked through. A toy the cursor only passes over
  is not picked up, so the way up to Play is clear, and after a click on a toy
  it takes a long rest on another to change it, until the cursor has left the
  row. Coming back from a toy, the shelf is still holding it. A toy brings its picture as `shelf.webp` in its own folder, and
  `shelfShape: 'round'` shows it as a disc.
- **The site fits a phone.** A toy whose controls start in a column at the
  side now starts with the bar along the bottom on a phone held upright, where
  the column left the toy 170 pixels of a 390 pixel screen, and a toy that
  starts with a dock gets the column when the phone is on its side. A style you
  pick is kept for the way up it was picked in, so each has its own. On a touch
  screen the buttons, sliders and colour wells are
  44 pixels tall, the bar above a toy no longer stays faded for want of a
  cursor to bring it back, two quick taps on a button no longer zoom the page,
  and nothing sits under a notch or a home bar. On a phone the shelf puts a
  toy's words under its picture and keeps it, and Play, where they are while
  the row of toys scrolls beneath them, and with the phone on its side the row
  goes down the right, where it all still fits with the browser's own bars
  on the screen. With a mouse, a window wider than 640 pixels and
  taller than 440 looks as it did. The toys are still made for a mouse:
  right-drag, the wheel and hovering have no finger equivalent yet.

- A press counts only if it began on the canvas. A button that went down on the
  panel and was dragged in used to repeat the last click.
- A click shorter than one simulation tick is no longer dropped. The press is
  held until the next tick, so `pointer.down` and `pointer.primary` are true
  for at least one tick per click.
- `python run.py doctor` returns a failing exit code when Node.js or npm is
  missing or does not run, or Node.js is a version Trinket does not support, and
  says which.
- `PointerTracker.commit` and the loop's `beforeTick` hook now take the fixed
  step in seconds. Only the shell calls them; toys are unaffected.
- A toy that declares no controls gets no panel and no Controls button, where
  it used to get an empty panel that said there was nothing to set.
- The page now declares the Trinket icon, so the app window that
  `python run.py` opens shows it in the taskbar and title bar, where it showed
  a blank page icon.
- A new app icon: two arms, brass and cyan, winding into the centre, in place
  of the lava lamp. It is simpler, so it stays legible at taskbar size.
- The brand is applied across the repo: the mark sits beside the name on the
  shelf and on every toy's Shelf button, the shell's accent is the mark's
  cyan, and the site has a social preview card for link previews, rendered by
  `npm run social`. docs/BRAND.md sets out the mark, its colours and how to
  regenerate everything from `assets/icon.svg`.

### Fixed

- Hourglasses no longer look as if they are always running. Each frame had a
  third pillar at the back, dead centre, and seen through an empty glass it ran
  down the neck like a thread of sand. The frame now has its two side pillars
  only, so nothing but sand shows in the neck.

- A fingertip on the top edge of a toy no longer presses Shelf. A browser sends
  a touch to the nearest thing that answers a click, and the canvas was not one,
  so a tap on Spiro Gears' own Gears button could leave the toy and lose the
  drawing. The canvas answers now, and a tap stays with what is under the
  middle of the finger.
- A toy whose controls start along the bottom was built at one size and resized
  a frame later, once the dock had been measured. The controls are now made and
  measured first, and the same is done when the window changes size and when
  the controls are shown again, so a toy is only told a size it will keep.
  Lava Lamp, squeezed for one frame, used to come back with every blob the
  same size.

- An interrupted install or update is noticed and repeated at the next launch.
  `run.py` used to take any `node_modules` folder as installed; it now records
  each install that finishes, and what it was for. It also installs again when
  the lockfile changes, once if you ran `npm install` yourself, and when a
  package the project names is missing, is the wrong version, or lacks the
  launcher or script of one of its commands. If npm does not repair that, it
  installs everything afresh.
- `python run.py` installs the development tools it needs even where `NODE_ENV`
  is set to `production`.
- `python run.py desktop` no longer logs "file watcher error" lines while Cargo
  builds: Vite now ignores `src-tauri/`.
- Browser zoom no longer pushes controls out of view: the canvas follows the
  window even when the drawing buffer keeps its size, and toys are told.
- Reset no longer stacks old toys' actions (a Ripple Pool action cleared one
  more grid per Reset) and restarts the toy clock, so Bubble Wrap shows its
  bubbles straight after Reset.
- Falling Sand and Zen Garden keep the part of a drawing that a smaller window
  cuts off, and show it again when there is room. Changing Falling Sand's grain
  and back no longer crops the picture either, and Zen Garden's stones return to
  where they were put.
- Zen Garden keeps a stroke made in its first half second through a resize, and
  resizing during "Smooth it over" finishes it at once.
- A cursor resting where a toy opens no longer pops a bubble in the corner.
- Moving the mouse just before or after a click no longer counts as part of it,
  in any toy. A right-click in Falling Sand could erase along the hover that led
  to it, letting go of the Spinner and moving away could throw it, and
  Hourglasses could miss a flip.
- The last movement before a release is no longer lost, so a quick flick in
  Newton's Cradle throws as hard as it was made.
- Two clicks, or a change of button, inside one tick no longer run together. The
  second waits a tick, so a quick left stroke after a right-click no longer
  erases, and a quick second stroke of the rake no longer joins the first.
- Letting go of the left button with the right one still down no longer drags
  what the left had hold of a little further, in any toy, and dragging across the
  Spinner with the right button no longer turns it.
- Clicking a ball in Newton's Cradle no longer throws it with the speed the hand
  arrived at, and a hover that ends on a dial no longer undoes a drag in Sand
  Table's tray.
- A toy that throws while running, resizing or resetting is stopped and cleaned
  up, and the shell shows what went wrong. It used to throw again every frame
  behind a frozen picture.
- One slow frame never runs more than 50 ticks. A toy at the highest tick rate
  could run 250.
- A toy declaring an invalid `tickRate` is rejected instead of freezing the app.

### Security

- A `security` workflow (from the security-tooling bootstrap): gitleaks,
  semgrep, zizmor, npm and cargo audits on every push and pull request, plus a
  daily run with OpenSSF Scorecard that files issues for high findings. A
  pre-commit config runs gitleaks and pins Action SHAs locally.
- Scan reports never carry matched text: gitleaks runs with `--redact`,
  Semgrep writes SARIF to a file only (not stdout), and only sanitized copies
  are uploaded or posted, each result rebuilt from its rule's static
  description and location. cargo audit reads `src-tauri/Cargo.lock`. The
  daily run requires the scan's reports, and files one issue per vulnerable
  package from the npm and cargo audits as well as the SARIF scanners.
- The pre-push hook scans every commit the destination remote does not have
  yet, merge commits included, rather than the index.
- The security bootstrap is updated to the reviewed template (security-tooling
  #31). A failed Semgrep scan now fails CI instead of passing as clean. Each
  scanner's report and PR comments survive another scanner failing. The
  pre-push hook blocks when git rejects its options, covers merges with any
  number of parents, and prints only fingerprints. A SARIF finding whose issue
  was closed as completed reopens if a scan of the current default branch
  reports it again; closing it as not planned keeps it closed. pip-audit runs in
  its own read-only job, and the whitespace hooks leave fuzz seeds alone.
- `npm audit` is clean. The last affected package, `tar` 7 under Jazzer.js's
  `cmake-js` 8, is cleared by overriding `cmake-js` to 9, which uses `tar` 8.
- The minimum Node version is now 22.22.2, 24.15 or 26, up from 20, because
  `cmake-js` 9 requires it and is part of the standard development install.
- Tauri is updated to 2.13, which moves the Linux GTK stack to `glib` 0.22 and
  clears the `VariantStrIter` unsoundness advisory. The desktop build now needs
  Rust 1.92.
- `cargo audit` is clean: `serde_json` 1.0.157 and `url` 2.5.9 fix four
  advisories, and `tokio`, `serde` and `pin-project-lite` move off unsound or
  withdrawn releases.
- Every GitHub Action in CI and Pages is pinned to a commit SHA, and checkouts
  no longer keep the token on disk.
- `hexToRgb` rejects strings `parseInt` would only partly read, such as `12zzzz`
  or `0x1234`, and falls back to white instead of an unrelated colour.
- Nightly coverage-guided fuzzing (Jazzer.js) of the URL hash routing and color
  parsing. Crashes open a `Fuzz crash: <target>` issue; it is not a PR gate.
- Vite is now 8.4 and Vitest 5.1. An earlier step to Vite 7.3.8 fixed a remote
  code execution flaw in the dev server (GHSA-p4f5-76q4-ffq7) and a Windows
  command injection in its editor integration (GHSA-587h-7wmj-h5pm). Only
  `run.py` and `npm run dev` were affected; the Pages site and desktop builds
  serve static files.
- `run.py` opens the app window only after Vite reports that it is listening,
  binds it to `127.0.0.1` and opens exactly that address, so another program on
  port 5173 can no longer stand in for Trinket. A failed start now exits non-zero.
- `run.py` deletes its temporary browser profile on every exit, Ctrl+C included.
- The Pages workflow grants `pages: write` and `id-token: write` only to the
  deploy job; the build job, which runs npm install scripts, is read-only.
- The desktop webview's capability is cut from `core:default` to the single
  always-on-top permission, and pinning now uses Tauri's window API rather than
  a custom command.

## [0.1.0] - 2026-08-18

First cut. The platform and four toys.

### Added

- **Toy SDK** (`src/sdk/`): the contract toys are written against. Fixed-timestep
  loop, per-tick sampled pointer, declarative controls with a generated panel,
  seeded PRNG, colour and maths helpers, and a full-screen WebGL2 shader helper.
- **Shell** (`src/shell/`): a shelf of toys with hash routing, a toy host that
  owns canvas sizing and lifecycle, and a control panel generated from each toy's
  declared controls.
- **Lava Lamp**: buoyancy-driven wax blobs rendered as GPU metaballs, with heat
  exchange between touching blobs. Drag to stir, right-drag to chill.
- **Falling Sand**: a cellular-automata sandbox with sand, water, oil, wood,
  stone, fire and smoke. Left-drag to draw, right-drag to erase, wheel to resize
  the brush.
- **Ripple Pool**: a two-buffer wave equation, refracted and lit per pixel over
  three selectable bottoms. Ripples on hover, heavier drops on click.
- **Ferrofluid**: anisotropic metaballs stretched along the field lines to the
  cursor, which is what produces the spikes.
- **Desktop build**: Tauri v2 window with an always-on-top pin, offline by
  design, sharing the exact bundle the web build uses.
- `run.py`: a stdlib-only launcher matching the convention used across the
  other repos here. Opens the shelf or a single toy in a dedicated app window,
  stops the dev server when that window closes, and carries subcommands for the
  desktop build, the installers, verification, icons and a prerequisite check.
- Documentation: `docs/TOY_API.md` and `CONTRIBUTING.md`.

[Unreleased]: https://github.com/owenpkent/trinket/compare/805742b4feba90039a420cc3a6d9111c2ba78ae4...main
[0.1.0]: https://github.com/owenpkent/trinket/tree/805742b4feba90039a420cc3a6d9111c2ba78ae4
