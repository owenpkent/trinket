# Spirographs

The research behind [Spiro Gears](../src/toys/drawing-gears/index.ts), gathered
in December 2026. That toy draws types 1 to 5 below.
[Sand Table](../src/toys/sand-table/index.ts) already drew rosettes and petal
rings, so this one had to bring something else: visible gears, and ink that stays.

[Open the interactive sheet](spirographs/index.html) in a browser to watch any of
these draw. It works straight from disk.

![Nine kinds of spirograph curve, then the effect of the pen hole and the wheel](media/spirographs.png)

## The types

| #   | Type            | Mechanism                                         | Look                                  | As a toy                                      |
| --- | --------------- | ------------------------------------------------- | ------------------------------------- | --------------------------------------------- |
| 1   | Inside a ring   | A wheel rolls inside a fixed ring (hypotrochoid)  | The classic star or flower            | Built                                         |
| 2   | Outside a ring  | The wheel rolls round the outside (epitrochoid)   | Points turn inward, open centre       | Built: same code, a few signs changed         |
| 3   | Around a rack   | The wheel rolls round a bar or a built track      | Long ovals, fans at the ends          | Built, as the bar and oval rings              |
| 4   | Shaped wheel    | The rolling piece is a triangle, clover and so on | Star with squared-off tips            | Built, except the clover                      |
| 5   | Off-centre hoop | A gear in a hoop in a ring                        | Two sizes of petal in one line        | Built, with two hoops                         |
| 6   | Cycloid machine | A cranked arm through a pivot, over a turntable   | Woven bands, often lopsided           | A different toy: more knobs than wheels       |
| 7   | Harmonograph    | Swinging pendulums that die away                  | Lines spiralling inward, never closed | A different toy: set it swinging and watch    |
| 8   | Pintograph      | Two turning discs, with a rod from each           | Harmonograph weave without the fade   | Weaker: nothing to hold                       |
| 9   | Rose engine     | A lathe cutting many wavy rings (guilloché)       | Fine, dense, woven                    | Better as a finish than as something to drive |

The "As a toy" column is a judgement against the four design rules in the
[README](../README.md), not something a source says.

## What sets the pattern

**Points.** Divide the fixed gear's teeth by the largest number that goes into
both tooth counts. Wheel 36 in ring 96 shares 12, so it makes 96 / 12 = 8 points.

**Laps before it closes.** Divide the wheel's teeth by the same number:
36 / 12 = 3 laps.

**Pen hole.** Near the rim gives sharp points. Near the centre gives almost a
circle. It never changes the number of points.

With fixed radius `R`, wheel radius `r`, and pen distance `d` from the wheel's
centre:

```
inside    x = (R - r) cos t + d cos((R - r) t / r)
          y = (R - r) sin t - d sin((R - r) t / r)

outside   x = (R + r) cos t - d cos((R + r) t / r)
          y = (R + r) sin t - d sin((R + r) t / r)
```

Teeth on meshing gears are the same size, so tooth counts can stand in for the
radii. Whole tooth counts also guarantee that every pattern closes, which free
sliders do not.

### Points for each wheel

The two classic rings are 96 teeth inside with 144 outside, and 105 inside with
150 outside.

| Wheel | Inside 96 | Inside 105 | Outside 144 | Outside 150 |
| ----: | --------: | ---------: | ----------: | ----------: |
|    24 |         4 |         35 |           6 |          25 |
|    30 |        16 |          7 |          24 |           5 |
|    32 |         3 |        105 |           9 |          75 |
|    36 |         8 |         35 |           4 |          25 |
|    40 |        12 |         21 |          18 |          15 |
|    42 |        16 |          5 |          24 |          25 |
|    45 |        32 |          7 |          16 |          10 |
|    48 |         2 |         35 |           3 |          25 |
|    50 |        48 |         21 |          72 |           3 |
|    52 |        24 |        105 |          36 |          75 |
|    56 |        12 |         15 |          18 |          75 |
|    60 |         8 |          7 |          12 |           5 |
|    63 |        32 |          5 |          16 |          50 |
|    64 |         3 |        105 |           9 |          75 |
|    72 |         4 |         35 |           2 |          25 |
|    75 |        32 |          7 |          48 |           2 |
|    80 |         6 |         21 |           9 |          15 |
|    84 |         8 |          5 |          12 |          25 |

## What was built

- The toy has types 1 to 5: the rings and wheels in the table, shaped ones,
  and two hoops.
- A shaped gear is made of arcs that run smoothly into each other, so where it
  touches and which way it faces are known exactly at every tooth. One rolling
  function does every pair.
- A wheel rolls inside a ring only if no part of it is flatter than the ring's
  tightest bend. So a big shaped wheel is made rounder, and one that is still too
  big for a ring is greyed out. For the same reason there is no clover: a gear
  that curves inward would jam.
- The wheel's rotation depends only on where it touches the ring, never on where a
  line was started. That is why every line drawn with one ring lines up, whichever
  wheel or hole drew it.
- By itself, the wheel keeps its motion steady and not its pace along the ring. At a
  steady pace along it, a gear with corners all but stops on every flat side and
  whips round every corner. The whole figure takes as long either way. One lap of it
  can be quicker than the next, since there is more to see on some laps than others.
- A line has more points where it bends more, which keeps it within a fifth of a
  unit of the true curve. A wheel swings right round on the corner of a bar, so a
  line drawn on one needs many more than a line drawn on a round ring.
- A line is kept as the stretch of ring it covers and not as pixels, so it can be
  inked again, sharp, at any size, and recoloured, turned or hidden later.
- The hoops have 60 teeth outside and 40 in the hole, and 84 and 48. They were
  picked from a search of sizes for lines that close soon: half of them within 15
  laps, and all within 105. The big one does not go inside the shaped rings.
- In a hoop the points rule needs one more step. With `h` teeth on the hoop, `b` in
  its hole and `w` on the wheel, use `h * w / gcd(b, w)` in place of the wheel's
  teeth. It then gives how many times the figure repeats, and the laps, but not how
  many tips there are, because the tips are of several sizes.

The sheet draws types 1 to 5 with a single rolling function: match a point and
direction on the fixed outline with the same arc length on the wheel. Racks,
shaped wheels and hoops then need only a new outline, or a second call.

## What was checked, and what was not

Checked by running the sheet's own code:

- Types 1 and 2 match the equations above to within rounding error (for type 2,
  with the hole starting on the far side of the wheel, `d` negative).
- Counting the points on the drawn curve gives the table above, for all 72
  combinations, and every one closes.
- Types 3, 4, 5, 6 and 8 close after the laps shown on the sheet.

Not settled:

- **The wheel list is a modern one.** The sources did not show that every size was
  in the 1960s sets. One chart of a Kenner set from about 1969 has no 36 or 50.
- **The hoop maths comes from one blog.** The sheet and the toy assume that pushing the
  pen keeps the gear and the hoop touching in the same direction, which is that
  blog's simplest approximation. A real hoop will wander from it.
- **Settings for types 6 to 9 were picked by eye.** They show each family's
  character and do not copy a particular machine.

## Background

Denys Fisher, a British engineer, developed Spirograph between 1962 and 1964 and
showed it at the 1965 Nuremberg toy fair. Cycloid drawing machines and
harmonographs are older. Spirograph is a Hasbro trademark, so the toy
has a name of its own. It was first called Drawing Gears, and its id is still
`drawing-gears`.

## Sources

- [Spirograph, Wikipedia](https://en.wikipedia.org/wiki/Spirograph): history and equations
- [Chart of wheels and rings, SpiroGraphicArt](https://spirographicart.com/2014/05/02/chart-spirograph-wheels-rings/): tooth counts by set
- [Table of points, SpiroGraphicArt](https://spirographicart.com/table-spirograph-points/): the points rule
- [Beginner's guide, spirography.com](https://spirography.com/beginner-guide): the modern wheel list
- [Hypotrochoid, MathWorld](https://mathworld.wolfram.com/Hypotrochoid.html)
- [Second order roulette](https://glagolj.github.io/gg-blog/roulette/2022/03/14/second-order-roulette.html): hoops
- [Wild Gears review](https://madeinca.ca/art-toy-wild-gears/): shaped wheels and hoops
- [Cycloid drawing machine, Colossal](https://www.thisiscolossal.com/2016/03/cycloid-drawing-machine/)
- [Harmonograph](https://en.wikipedia.org/wiki/Harmonograph) and [Guilloché](https://en.wikipedia.org/wiki/Guilloche), Wikipedia

Most of these were read through search summaries. Only the Wikipedia Spirograph
page and the hoop blog were read in full.
