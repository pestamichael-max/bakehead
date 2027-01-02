# Bakehead: design

Drafted by Claude on 2026-12-29 from the finished program and its opening notes.

## Purpose

Help a home baker time bread under changing conditions. What stays the same in a kitchen (altitude, pot, usual stage times) is saved as a setup. What changes (today's temperature) is entered fresh.

## Decisions

| Decision | Reason |
|---|---|
| Only bulk fermentation and final proof follow temperature | The other stages are set by hand |
| The altitude multiplier for rising starts at 1.0 | Times taken from your own bakes already include altitude; a button sets 0.5 for sea-level recipes |
| Pull temperature is held 2 °F below the local boiling point | A moist crumb cannot get hotter than boiling water |
| Cold start is the default | Some makers warn against preheating empty enamelled iron |
| Countdowns compare against a finish time, not a tick count | A slowed-down tab still shows the right time left |
| The alarm repeats after a bake ends | A burnt loaf is the mistake it exists to prevent |

## The sums

- **Rising time** = base time × 2^((calibrated temperature − today's) ÷ degrees per doubling) × altitude multiplier. It starts at 17 °F per doubling.
- **Boiling point** = 212 °F − 1.9 °F for each 1,000 feet. At the default 5,280 feet (about a mile up) that is about 202 °F.
- **Pull temperature** = the lower of 207 °F and the local boiling point (rounded) less 2 °F. At 5,280 feet that is 200 °F.
- **Water temperature** = target × 3 − room − flour − friction. With a starter, target × 4, less the starter's temperature as well.

## Parts

`bakehead.jsx` is the whole program, in one React component. `main.jsx` and `www/index.html` show it in a web page. `tests/` checks the sums and that the first screen draws.

## Testing

The tests do not press buttons, wait for alarms or play sound. No bake timed with it is on record.

## Known limits

- Settings are kept through `window.storage`, which Claude's artifact viewer provides and ordinary browsers do not.
- A running timer is not saved, so a reload loses it.
- The screen is kept awake where the browser allows it. After you switch away and back, that is not asked for again.
- Altitude is in feet only, and some help text is in °F even when °C is chosen.
- The two fonts come from Google Fonts. Offline, the system's own fonts are used.

## Sources

As named in the program's opening notes; they were not checked again for this release.

- Rising and temperature: The Sourdough Journey, The Fresh Loaf, Weekend Bakery
- Altitude: Colorado State University Extension, New Mexico State University, USDA Food Safety and Inspection Service, King Arthur Baking
- Dutch ovens: The Perfect Loaf, King Arthur Baking, The Sourdough Journey, The Fresh Loaf
- Water temperature: King Arthur Baking
