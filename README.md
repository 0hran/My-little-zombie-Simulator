# My little zombie simulator

A zombie outbreak around Place Masséna, Nice, over one simulated day, on real building footprints.
A 3D street view sits beside a zoomed-out 2D map.

## Run it

    python3 -m http.server 8000     # then open http://localhost:8000

There is no build step. Opening `index.html` directly from disk does not work, because the page fetches its map data.

## What is real and what is made up

- **Real:** building outlines and heights, streets, parks, trees and addresses, from OpenStreetMap through Overture Maps (release 2026-12-16).
- **Estimated:** flats per building. OpenStreetMap has no list of flats, so they come from footprint × floors ÷ 62 m². Of about 8,165 flats, 5,049 are in buildings tagged as housing; the rest are in untagged buildings that look like housing.
- **Invented:** people, their routines and choices, and all infection rates.

The ground is flat.

## Rules

Nothing is scripted after patient zero turns at about 08:24. The outcome comes from the rules, so some seeds end when patient zero is killed at once.

- **Turning time** is set on the main bar, from 10 seconds to 12 hours, and applies to every new bite, even mid-run.
- **Choices:** a person who sees a zombie, is warned, or shares a building with a zombie chooses to go home, hide, barricade, leave, fight or warn others. Bitten people isolate or hide the bite. "Set up" changes how common each choice is. Click a person to choose for them.
- **Barricades** build up on street doors, keep most strangers out, and are worn down by zombies.
- **Authorities** (alert, cordon, police) are optional and off by default.

All rates are in `js/sim.js`.

## Files

| Path | Role |
|---|---|
| `js/sim.js` | the engine, no graphics |
| `js/view3d.js`, `js/map2d.js`, `js/app.js` | 3D view, 2D map, interface |
| `tools/fetch_map.py`, `tools/build_map.py` | download the map and build `data/massena.json` |
| `tests/check.js`, `tests/run.js` | consistency checks; one day in the terminal |

To move elsewhere, change the centre and boxes at the top of both scripts in `tools/`. Some names in the engine and labels on the map are specific to Masséna.

Map data © OpenStreetMap contributors, ODbL. Three.js is MIT licensed.
