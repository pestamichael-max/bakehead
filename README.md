# Bakehead

A bread-baking timer for high altitude and Dutch ovens. Set it up once for your kitchen, enter today's temperature, and it adjusts the rising times and reminds you to take the lid off before the loaf burns.

It starts out set for Denver, Colorado (5,280 feet). Change the altitude in **setup**.

## Run it

With [Node.js](https://nodejs.org) 22 or later:

```sh
npm install
npm start
```

Then open <http://127.0.0.1:8000>. You can also use `bakehead.jsx` as a component in any React project, or paste it into a Claude chat as an artifact.

## What it does

- **Bake timer:** one countdown, with an early warning, a lid-off reminder and an alarm that repeats until you stop it.
- **Bake-along:** every stage from mixing to cooling. Bulk fermentation and final proof get longer when it is cold and shorter when it is warm.
- **Water temperature calculator:** how warm the water should be to bring the dough to the temperature you want.
- **Altitude:** works out where water boils at your height, and so when the loaf is done.

## Before you rely on it

- **Keep the page open and the screen on.** Browsers slow down or silence timers in background tabs, and reloading the page loses a running timer.
- **Settings are remembered only inside Claude.** Anywhere else they go back to the defaults when you reload.
- The rising times are estimates. Watch the dough, not the clock.
- It loads two fonts from Google, so Google sees that the page was opened. Nothing you enter is sent anywhere.

Run the tests with `npm test`. See [DESIGN.md](DESIGN.md) for the sums, sources and known limits.

Free to use, change and share under Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).
