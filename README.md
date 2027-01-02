<h1 align="center">Bakehead</h1>

<p align="center"><strong>A bread timer for high altitude and Dutch ovens, set up once for your kitchen</strong></p>

<p align="center">
  <a href="#licence"><img alt="Licence: Apache-2.0" src=".github/brand/badges/bakehead-badge-licence.svg"></a>
  <a href="ChangeLog"><img alt="Version 0.1.1" src=".github/brand/badges/bakehead-badge-version.svg"></a>
  <img alt="Language: JavaScript" src=".github/brand/badges/bakehead-badge-language.svg">
  <img alt="Status: alpha" src=".github/brand/badges/bakehead-badge-status.svg">
  <a href="https://github.com/pestamichael-max/bakehead/actions/workflows/check.yml"><img alt="Tests" src="https://github.com/pestamichael-max/bakehead/actions/workflows/check.yml/badge.svg"></a>
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="DESIGN.md">Design</a> ·
  <a href="ChangeLog">ChangeLog</a> ·
  <a href="https://github.com/pestamichael-max/bakehead/issues">Issues</a>
</p>

> [!WARNING]
> **Alpha. Keep the page open and the screen on while a timer runs.** Browsers
> slow or silence timers in background tabs, and reloading loses a running
> timer. The sums are tested; no bake timed with it is yet on record.

## What it is

Bakehead times a loaf of bread where the ordinary recipe fails: high in the
mountains, where water boils early and dough rises fast, and in a lidded Dutch
oven, where one forgotten lid means a burnt crust. What stays constant in a
kitchen (altitude, pot, your usual stage times) is kept as a setup; what
changes from day to day (the room's temperature) is entered fresh, and the
rising times are recomputed from it.

It starts out set for 5,280 feet, about a mile up. Change the altitude in
**setup**.

### Highlights

- **Bake timer.** One countdown, with an early warning, a lid-off reminder and
  an alarm that repeats until you stop it.
- **Bake-along.** Every stage from mixing to cooling. Bulk fermentation and the
  final proof lengthen in the cold and shorten in the warmth.
- **Water temperature.** How warm the water should be to bring the dough to the
  temperature you want, with or without a starter.
- **Altitude.** Where water boils at your height, and so the internal
  temperature at which the loaf is done.
- **Nothing sent.** What you enter stays on your machine.

## Quickstart

> **One-click installer:** coming. A shared Griswold & Hamilton setup wizard is
> planned; until then, run it from source as below.

Requirements: [Node.js](https://nodejs.org) 22 or later.

```sh
npm install   # fetches React and the esbuild bundler
npm start     # builds the page and serves it on this machine only
```

Then open <http://127.0.0.1:8000>. You can also use `bakehead.jsx` as a
component in any React project, or paste it into a Claude chat as an artifact.

## Using it

1. Open **setup** once: altitude, pot, whether you preheat it or start it cold,
   and the stage times your recipe gives.
2. On baking day, enter today's temperature; the rising times follow it.
3. Start the bake timer when the loaf goes in, and take the lid off when it
   tells you.

The rising times are estimates. Watch the dough, not the clock.

## Known limitations

- Settings are remembered only inside Claude's artifact viewer. In an ordinary
  browser they return to the defaults when you reload.
- A running timer is not saved, so a reload loses it.
- The screen is kept awake where the browser allows it; after you switch away
  and back, that is not asked for again.
- Altitude is in feet only, and some help text is in °F even when °C is chosen.
- It loads two fonts from Google Fonts, so Google sees that the page was
  opened. Offline, your system's own fonts are used.

## Documentation

- **[Design](DESIGN.md)**: the sums, the choices behind them, their sources and
  known limits.
- **[ChangeLog](ChangeLog)**: every change, newest first.
- **Tests:** `npm test` checks the sums and that the first screen draws. They
  do not press buttons, wait for alarms or play sound.

## Help and contributing

- **Bugs and questions:** open an [issue](https://github.com/pestamichael-max/bakehead/issues).
  Please include your browser and the version number.
- **Contributions:** we are not yet accepting outside pull requests while our
  contributor agreement is prepared. Issues and suggestions are welcome.

## Licence

Bakehead is licensed under the [Apache License 2.0](LICENSE). You may use,
modify and redistribute it, commercially or not, provided the licence and the
[NOTICE](NOTICE) travel with it. React and esbuild are separate packages with
their own licences.

---

<p align="center"><sub>Made by Griswold &amp; Hamilton</sub></p>
