# My little zombie simulator

A zombie outbreak around Place Masséna, Nice, over up to a year, on real building footprints.
A 3D street view sits beside a zoomed-out 2D map.

## Run it

    python3 -m http.server 8000     # then open http://localhost:8000

There is no build step. Opening `index.html` directly from disk does not work, because the page fetches its map data.

## What is real and what is made up

- **Real:** building outlines and heights, streets, parks, trees and addresses, from OpenStreetMap through Overture Maps (release 2026-12-16).
- **Food shops** are located from OpenStreetMap directly (Overpass). How much each holds is a guess by type of shop.
- **Estimated:** flats per building. OpenStreetMap has no list of flats, so they come from footprint × floors ÷ 62 m². Of about 8,165 flats, 5,049 are in buildings tagged as housing; the rest are in untagged buildings that look like housing.
- **Invented:** people, their routines and choices, and all infection rates.

The ground is flat.

## Two levels of detail

- **Detailed:** what the 3D camera shows, at speeds up to ×300. One-second steps, sight lines, collisions.
- **Coarse:** everyone else, and everyone at 1 h/s and above. People hop along the street graph and encounters are settled by probability.

Nobody disappears when they leave the screen; only the level of detail changes. The coarse catch rate is fitted to the detailed level, not to any preferred outcome. `node tests/compare.js` compares the two. They match in the median, not run by run, so the same seed can go differently depending on where you look.

## Rules

Nothing is scripted after patient zero turns at about 08:24. The outcome comes from the rules, so some seeds end when patient zero is killed at once.

- **Turning time** is set on the main bar, from 10 seconds to 12 hours, and applies to every new bite, even mid-run.
- **Sight:** people see 130° ahead, up to 45 m, unless a wall blocks the view, and notice anything within 5 m. Zombies see 25 m.
- **Running:** zombies chase at 4 m/s during their first day, then at 2.5 m/s. People sprint at roughly 2 to 3.5 m/s and tire. How long and how fast zombies run is in "Set up".
- **Knowing:** a person either knows about zombies or does not. Those who don't know go closer to look, staying about 10 m away, until they understand. Those who know run (92% by default, less for fighters).
- **Food:** homes start with a few days of food. When it runs out people go to a shop, bargain, steal or scavenge, or hold out. Lorries restock shops only when no zombie is near. Tap water is assumed to keep running.
- **Energy, cardio, trust:** energy falls when awake and recovers asleep; cardio sets sprint speed and length; trust (0–100) decides how people who know treat each other, and drops after thefts or when a companion turns.
- **Cooperation:** at 65 or more, people join others in the street, look for occupied buildings, take people in, open barricades, build them together, trade food and help fight in their flat. At 35 or less they keep their distance, shut themselves in an empty flat if there is one, never open and never trade. In between, it varies.
- **Killing:** a grabbed person normally kills the zombie about 6% of the time when rested, a fighter about 16%. The slider multiplies this, from never to ×5. Police are not affected.
- **Tracking:** tracked people have a name tag, a card and a diary, on or off screen. "Follow with camera" keeps the 3D view on one person; drag to change the angle.
- **Choices:** a person who sees a zombie, is warned, or shares a building with a zombie chooses to go home, hide, barricade, leave, fight or warn others. Bitten people either hide the bite and look for company, or reveal it and hide alone, and trusting people reveal it more often. Nobody can tell a hidden bite; a revealed one gets no door opened and others keep away. Zombies attack bitten people too, and a second bite halves the time left before turning. Patient zero does not know what the bite means and lives a normal day until turning. "Set up" changes how common each choice is. Click a person to choose for them.
- **Barricades** build up on street doors, keep most strangers out, and are worn down by zombies.
- **Authorities** (alert, cordon, police) are optional and off by default.

All rates are in `js/sim.js`.

## Files

| Path | Role |
|---|---|
| `js/sim.js` | the engine, no graphics |
| `js/view3d.js`, `js/map2d.js`, `js/app.js` | 3D view, 2D map, interface |
| `tools/fetch_map.py`, `tools/fetch_shops.py`, `tools/build_map.py` | download the map and build `data/massena.json` |
| `tests/check.js`, `tests/run.js` | consistency checks; a run in the terminal |
| `tests/compare.js` | detailed level against coarse level |

To move elsewhere, change the centre and boxes at the top of both scripts in `tools/`. Some names in the engine and labels on the map are specific to Masséna.

Map data © OpenStreetMap contributors, ODbL. Three.js is MIT licensed.
