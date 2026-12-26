# Liquid light

The research behind [Liquid Light](../src/toys/liquid-light/index.ts), gathered in
December 2026, and what building it taught.

![The backlit dish](media/liquid-light.png)

A liquid light show is the 1960s concert backdrop: coloured oil and coloured water
in a glass dish on an overhead projector, moved by hand while a band plays. The
oil and the water never mix, so the screen fills with bright cells that swell,
split and slide past each other.

Statements with a number come from the [sources](#sources). The parts headed "for
the toy" are our own judgement.

## The techniques

| #   | Technique       | What was done                                                              | On screen                                | As a toy                                       |
| --- | --------------- | -------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------- |
| 1   | The dish        | Dyed water, then dyed oil, in a large clock glass on a projector [1, 2, 3] | Moving blobs and cells of flat colour    | **Build this**: every movement is a hand's     |
| 2   | Second glass    | Another glass pressed on top, and rocked [4]                               | Colour pushed outward, then flowing back | **Build this**: it is the pulse                |
| 3   | Dropped colour  | Ink from a pipette, sometimes with the hand in view [5]                    | A colour opening like a flower           | **Build this**: it is the painting             |
| 4   | Alcohol         | Isopropyl alcohol dropped in; it mixes with water and not with oil [4]     | Sudden darting and clearing              | Good as a special bottle                       |
| 5   | Boiling slides  | Inks and solvents between small glasses, heated by the projector lamp [6]  | Pulsing bubbles, "a slow bubble train"   | As slow warmth, for when nobody is touching it |
| 6   | Oil wheel       | Oil and dye sealed between two round glasses that turn [7]                 | Slow, endless, always the same colours   | Weaker: nothing to hold                        |
| 7   | Layered dishes  | Several projectors on one screen, with colour wheels in front [8]          | Depth, and colours that add up           | A second dish behind, out of focus             |
| 8   | Chemical slides | Acid on zinc, and other reactions, projected live [8]                      | Eating edges and exploding bubbles       | A different toy                                |

## What makes it look right

- **It is not smoke.** Most digital versions use one fluid with colours smeared
  through it, which gives soft wisps. Here two liquids refuse to mix, so the edges
  stay crisp and rounded. This is the difference that matters most.
- **Colour in a dish is taken away from white light.** Dyes on top of each other
  get darker: "red and green ink give you near black" [6]. The light parts are
  where the liquid is thin or clear.
- **Colour between projectors is added.** Two dishes on one screen get brighter
  where they overlap. So: multiply inside a dish, add between dishes.
- **Mud is the usual failure.** Mixed inks "always ended up as a muddy purple" [6].
  Oil was a barrier that kept them apart. Few colours, well apart, do better.
- **Slow.** One show's rule was "less is more", against "too soupy or too speedy" [3].
- **People saw living things in it**: "Petri dishes and cell division" [5], "pulsing
  blobs ... like chromosomes imploding" [8].

### Music

Performers disagree. Some gave each projectionist a part of the band to follow [7]
and blocked the lens by hand to the beat [6]. Mark Boyle said his was "not
synchronised with the music, though your brain forced the two things together" [8].

For the toy: no music and no microphone. It should not need one, and a permission
prompt is not quiet.

## For the toy

| Hand                  | What happens                                                           |
| --------------------- | ---------------------------------------------------------------------- |
| Move                  | Nothing: the ring shows where it would pour                            |
| Hold the left button  | Pours from the chosen bottle, in one place or along the way            |
| Hold the right button | Presses the top glass: the liquid spreads outward, and flows back      |
| Either button, moving | Stirs the liquid; with Stir turned on, the left one does only that     |
| Wheel                 | Next bottle: four oils and four waters, one clear of each              |
| Nothing               | The lamp warms it: slow eddies, and a drop now and then. Never a flash |

Alcohol was left out. It would need a third liquid.

It differs from what is on the shelf. Lava Lamp has round blobs that only rise and
fall, and nothing can be added. Ferrofluid is one dark mass. This one is painting
with liquids that push each other about.

## Ways to build it

| Way                                 | Look                                 | Cost and risk                                                     |
| ----------------------------------- | ------------------------------------ | ----------------------------------------------------------------- |
| **A. Two liquids, on the GPU**      | Right: cells, crisp edges, real flow | The most work. Needed render targets in the SDK                   |
| **B. One fluid with colours in it** | Smoke or ink. Common, and not this   | Well known, MIT-licensed example to learn from [9]. Same SDK need |
| **C. Marbling formulas**            | Very crisp drops and combed lines    | Cheap, no solver. No pulse and no flow: paper, and not a liquid   |
| **D. Metaballs**, as in Lava Lamp   | Round blobs                          | Cheap. Too close to two toys we have                              |

**A is the one that was built.** The plan, each tick:

1. Add the hand: the tilt, the drips, and the press, which pushes outward from the
   cursor and pulls back on release.
2. Move the liquid with a standard solver: carry the flow along, then solve the
   pressure. The well-known browser example does this on a grid 128 high with 20
   pressure steps, and carries colour on a finer one, 1024 high [9].
3. Carry two things on the finer grid: how much is oil or water, and the dye.
4. Pull the oil and water apart again, so the edge stays sharp and drops round
   off. The Cahn-Hilliard equation describes this. VisualPDE runs it in a
   browser [10]. A cheaper sharpening step may look as good.
5. Draw: white light through the dye, a thin dark rim where oil bends the light, and
   the second dish added, out of focus.

Useful with it: a drop of radius `r` at `C` pushes everything already there outward
without squeezing it, by a formula from paper marbling [11]:

```
P  goes to  C + (P - C) sqrt(1 + r^2 / |P - C|^2)
```

That gives a clean opening flower of colour on each drip, with no waiting for the
solver.

When two plates holding a thick liquid are pulled apart, the thinner fluid breaks in
as branching fingers [12]. If letting go of the press does that on its own, keep it.

The marbling formula and the fingers were not needed: a pour that pushes outward in the
flow already opens like that.

## What building it taught

- **Each liquid has its own dye everywhere**, also where the other one is. A third
  texture says which of the two is there. The edge can then be redrawn sharp at any
  size, and no colour ever leaks across it.
- **Colour bled away at first.** After five minutes the dish was almost white. The
  graphics chip was rounding every stored number down, sixty times a second. Rounding
  up or down by chance in the shader cured it.
- **Then came the mud**, as in the real ones: three minutes of stirring made one flat
  green. Now fresh colour seeps in. Where the dish has gone flat, most of it is
  new within fifteen seconds. Everywhere else, also in what was just poured, it is a
  fifth of a percent a second: too slow to see, but half of it is new after six minutes.
- **Oil that is nearly pure breaks into speckle** when it is only squeezed apart. It
  also needs a small push to become wholly oil or wholly water.
- **The dish does not follow the window.** It is always 16 by 9, and the window shows as
  much as covers it. A resize touches nothing.
- **Dye with no depth looks like paint.** Light and shade on its folds, and a shadow
  beside the oil, make it look thick and wet. On the same small graphics part as below, in
  a window a little under 1080p, that takes about a millisecond more of each frame.
- **Speed.** At 1080p on the small graphics part inside a Ryzen 9 9950X, all three
  dishes hold 60 fps at about 70 percent load, and with fine detail at about 80. No
  laptop has been tried.

### Still open

- Edges can go ragged for a moment where two sheets of oil nearly touch. The pull that
  rounds them is worked out on the coarse flow grid.
- Pressing by hand is thinly sourced. Only a summary of a video describes it. The
  interviews say "swished" and leave out the details.

## Background

Shows appeared in the early to mid 1960s on both sides of the Atlantic [1]. Names
that come up: Bill Ham's Light Sound Dimension in San Francisco, at the Red Dog
Saloon in 1965 [1]; Mark Boyle and Joan Hills in Britain, who projected oils, dyes
and washing-up liquid from 1962 by Boyle's account [8]; and the Joshua Light Show in
New York, whose "wet show" was the oil and water part.

## Sources

1. [Liquid light show, Wikipedia](https://en.wikipedia.org/wiki/Liquid_light_show). Its accuracy is marked as disputed.
2. [Old School Psychedelic Light Show, Instructables](https://www.instructables.com/Old-School-Psychedelic-Light-Show): order of pouring, focus. Search summary only.
3. [Joshua Light Show studio visit, Cool Hunting](https://coolhunting.com/culture/the-joshua-light-show/)
4. [Summary of a DIY video, gist.ly](https://gist.ly/youtube-summarizer/liquid-light-shows-diy-guide-to-psychedelic-visuals): made by a machine, so treat it with care
5. [Joshua Light Show interviewed, The Quietus](https://thequietus.com/interviews/joshua-light-show-interview/)
6. [Pat Myhill on his slides of 1968 to 1970, Pooterland](https://www.pooterland.com/lightshows_impact_lights.html)
7. [Nova Express, Oxford University Press blog](https://blog.oup.com/2018/12/nova-express-psychedelic-light-show/)
8. [Tune in, turn on, light up, Tate Etc.](https://www.tate.org.uk/tate-etc/issue-4-summer-2005/tune-turn-on-light): Boyle, White and others remember
9. [WebGL Fluid Simulation, Pavel Dobryakov](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation), MIT. [Oilwheel](https://arcade.pirillo.com/oilwheel.html) is an oil show made with it.
10. [VisualPDE, described by Comphy Lab](https://blogs.comphy-lab.org/Blog/2025-visual-pdes). Search summary only.
11. [Mathematical marbling, Aubrey Jaffer](https://people.csail.mit.edu/jaffer/Marbling/Dropping-Paint)
12. [Fingering in a lifting Hele-Shaw cell, arXiv](https://arxiv.org/abs/cond-mat/0212544). Abstract only.

Unless marked, these were read by a research agent that reported back. The quotes
were not checked a second time. Three more pages refused to load.
