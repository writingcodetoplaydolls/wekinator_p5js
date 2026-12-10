# Wekinator for p5.js · starter 2

The second practice version. Still the mouse as the only input, but the hub now has three continuous
outputs and one class output, and two output sketches run at the same time from the same outputs:
something to look at and something to hear.

```
starter-2/
  index.html                one page: mouse | hub | visual output + ChucK output
  inputs/mouse/             input sketch: mouse x and y
  hub/                      the learner: hue, spin, twist (0–1) and shape (4 classes)
  outputs/torus/            three.js torus knot: hue, spin, twist
  outputs/shapes/           the class picks a shape
  outputs/chuck-chords/     chord pad: class → chord, hue → brightness, spin → swell, twist → shimmer
  outputs/chuck-arpeggio/   electric-piano arpeggio of the chord: hue → tempo, spin → range, twist → touch
  outputs/chuck-bells/      FM bell chord on every class change: hue → register, spin → ring, twist → clang
```

## The practice

1. Click **Start audio** in the ChucK panel.
2. Put the mouse somewhere in the mouse panel. In the hub set the three sliders and pick a shape
   (which is also the chord). You see the torus and hear the chord change straight away.
3. **Record** while wiggling the mouse around that spot, then stop. Repeat for three or four spots,
   each with its own sliders and shape.
4. **Train**, **Run**, move the mouse. The torus changes continuously; the shape and the chord snap
   from one class to another at the borders the hub has learned between your spots.

Things to notice:

* The three sliders are regression (smooth guesses in between), the shape is classification (one of
  four, nothing in between). The same examples train both.
* Switch the visual output from torus to shapes, or the ChucK sound from chords to bells, without
  retraining: a mapping from the mouse to four numbers, and each sketch uses the numbers in its own way.
* In the ChucK code the chords are lists of semitones above C. Change one (try `[0, 3, 7, 10]` for a
  minor seventh), click **Run code**, and play it with the mapping you already have.

## In the p5.js web editor

Each folder is one editor sketch (`index.html`, `sketch.js`, `wekinator-bus.js`; the hub also needs
`wekinator.js`; a ChucK output also needs its `webchuck/` folder). Open the hub in one tab, the
mouse in another, and as many output sketches as you like in more tabs: they all hear the hub.
