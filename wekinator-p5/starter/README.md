# Wekinator for p5.js · starter

The smallest version of the project, for a first session: one input (the mouse), one hub with two
outputs, and three short ChucK programs to choose from. Open `index.html` and everything is on one
page. Each piece also runs on its own in the p5.js web editor (see below).

```
starter/
  index.html             the one-page version: mouse | hub | one of the three ChucK outputs
  inputs/mouse/          input sketch: sends mouse x and y (each 0–1) to the hub
  hub/                   the learner: record examples, train, run
  outputs/chuck-tone/    output-1 → pitch, output-2 → volume          (8 lines of ChucK)
  outputs/chuck-beat/    output-1 → tempo, output-2 → brightness      (11 lines)
  outputs/chuck-pluck/   output-1 → note of a scale, output-2 → speed (10 lines)
```

## The practice

1. Click **Start audio** in the ChucK panel (browsers only play sound after a click).
2. Put the mouse somewhere in the mouse panel. In the hub, drag the two sliders to the sound you want
   *at that spot*. You hear it straight away: the sliders are the two outputs.
3. Press **Record** and wiggle the mouse around that spot for a second or two. Press it again to stop.
   The counter shows how many examples you have.
4. Do the same for two or three more spots, each with different slider settings.
5. **Train**, then **Run**. Move the mouse. The hub now guesses the two outputs for every position,
   including places you never recorded. Fewer examples give a looser, more surprising mapping; more
   give a tighter one.

Things to try:

* Record the same spot twice with different sliders. What does the hub do there after training?
* Switch to another ChucK output. The trained mapping stays: it is a mapping from mouse to two
  numbers, and each program just uses the numbers differently.
* Change a number in the ChucK code (the 880 in the tone, the scale in the pluck) and click
  **Run code**. The mapping still applies.
* **Delete last** removes the last recording; **Clear all** starts over; **Save** / **Load** keep a
  mapping you like.
* The keys **r**, **s**, **t** and **space** in the mouse panel record, stop, train and run, so you
  can do everything without leaving the mouse panel.

## How the outputs reach ChucK

The hub sends `/wek/outputs` with two numbers between 0 and 1. The ChucK output sketch writes them
into two ChucK globals, `wek0` and `wek1`, a hundred times a second. Any ChucK program that declares

```chuck
global float wek0; global float wek1;
```

and reads them in its loop is an output sketch. That is the whole interface; the three programs
differ only in what they do with the two numbers.

## In the p5.js web editor

Each folder is one editor sketch. Create a sketch, delete its default files, and upload the files of
the folder you want (`index.html`, `sketch.js` and `wekinator-bus.js`; the hub also needs
`wekinator.js`; a ChucK output also needs the `webchuck/` folder). Open the hub sketch in one tab,
the mouse sketch in another, a ChucK sketch in a third; they find each other through the browser.
The ChucK engine (about 5 MB) is loaded from chuck.stanford.edu the first time; the hosted version
of this repository keeps a copy next to the full ChucK composer so it works offline.
