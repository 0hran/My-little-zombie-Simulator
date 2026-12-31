# My little zombie simulator

A zombie outbreak on the French Riviera, over up to a year, on real streets and buildings.
Four regions: Nice, Cannes with the Lérins Islands, Grasse and its hinterland, Monaco with Menton. One is simulated person by person; the others only as numbers.
A 2D map shows the city; a 3D street view shows one square kilometre of it. Click the map (or use "Switch to…") to move the 3D view, for example from Masséna to Garibaldi or Gambetta. Before it starts you choose the region and the place, for example Place Masséna or Monaco station, or one person you pick.

"Find a place" searches landmarks, areas, streets, addresses, shops, stations, hospitals and people by name.

The 3D view starts light: simple figures and vehicles in the colours of the map, without shadows. "3D pictures" in "Set up" changes to the detailed view, or to automatic: detailed until the computer struggles. A run starts in real time; the buttons below the map make it faster.

In the detailed view, people look like people: ordinary clothes for civilians, the real French uniforms for police, soldiers and firefighters, and the undead are the same people covered in blood. A bite shows as blood on one arm. On the 2D map, dots keep colours: civilians white, bitten pink, zombies purple, police blue, soldiers green, firefighters red.

One person in ten is simulated by default; "Set up" goes up to everyone.

## Run it

    python3 -m http.server 8000     # then open http://localhost:8000

There is no build step. Opening `index.html` directly from disk does not work, because the page fetches its map data.

## What is real and what is made up

- **Real:** building outlines and heights, streets, parks, trees and addresses, from OpenStreetMap through Overture Maps (release 2026-12-16).
- **Real:** the relief, from EU-DEM (25 m), kept on a 40 m grid. Small steep features come out lower: the Castle hill reaches about 75 m instead of 92 m.
- **Food shops** are located from OpenStreetMap directly (Overpass). How much each holds is a guess by type of shop.
- **Estimated:** flats per building. OpenStreetMap has no list of flats, so they come from footprint × floors ÷ 62 m². Of about 267,000 flats, 110,000 are in buildings tagged as housing; the rest are in untagged buildings that look like housing. With 72% of them lived in, that gives about 373,000 residents, slightly more than the real city has.
- **Estimates:** berths in the ports, boats that can leave, places and timetables of the ferries, the rescue itself. Ports and beaches are real places; sea routes only avoid the land and are not charts.
- **Hospitals and fire stations** are real places (OpenStreetMap). Estimates: three fire engines a station, 40 km/h with the siren, three minutes at the patient, 400 staff in each hospital by day.
- **Typical values, not counts:** lanes, road capacity and speed by type of road, car ownership, trains per hour and places per train.
- **Invented:** people, their routines and choices, and all infection rates.

- **Bridges and tunnels:** which roads and tracks are bridges or tunnels, and which passes over which, comes from the map. Heights do not: each level is assumed to be 6 m, with ramps. A few crossings, mostly where ramps run side by side, still sit too close.

Buses are not drawn. The airport and the port are not ways out.

## Two levels of detail

- **Detailed:** what the 3D camera shows, at speeds up to ×300. One-second steps, sight lines, collisions.
- **Coarse:** everyone else, and everyone at 1 h/s and above. People hop along the street graph and encounters are settled by probability.

Nobody disappears when they leave the screen; only the level of detail changes. The coarse catch rate is fitted to the detailed level, not to any preferred outcome. `node tests/compare.js` compares the two. They match in the median, not run by run, so the same seed can go differently depending on where you look.

Everyone in the city is an individual, about 420,000 people in all. By default 1 in 10 is simulated; "Set up" offers 1 in 4, 1 in 2 or everyone. Roads, trains and shops shrink along.

Speed, measured in Node: at 1 in 4, a simulated minute in the first hours takes 100 to 150 ms, and up to twice that with a 3D view. At 1 in 10, a day with many zombies and many survivors takes about 10 seconds. Once no zombie is left, or nobody but zombies, a day takes under a second; if the first zombie dies before anyone notices, ordinary city life goes on and a day takes a few seconds. A whole year with many survivors is still a long wait.

What is skipped to save time: roads where no car can move, zombies more than about 200 m from any living person in the street (they take a turn every 5 or 10 minutes, once the outbreak has slowed), and sounds that have not changed. With no zombie or bitten person left, the clock moves in steps of 5 minutes; with nobody else left, in steps of an hour.

## Rules

Nothing is scripted after the first person gets the virus. The outcome comes from the rules, so some seeds end when patient zero is killed at once.

- **Giving the virus:** at any moment you can give it to someone, from the bar or from their card.
- **The virus page** opens before the outbreak and holds every setting about zombies; "The virus" in the bar opens it again and changes the run without starting over. How they move: run on the first day then walk (default), walker, runner, or decomposing (runs, walks slower every day, then stays on the ground and bites who comes too close). How they die: any serious wound, or only when the brain is destroyed (about 1 hit in 3). They can also starve, fall apart, or attack each other when there is nobody to hunt. All these rates are guesses, and all three are off by default.
- **Turning time** is set there too, from 10 seconds to 3 days, and applies to every new bite, even mid-run.
- **Sight:** people see 130° ahead, up to 45 m by day and 16 m at night, unless a wall blocks the view, and notice anything within 5 m. Zombies that can see have 25 m by day and 9 m at night.
- **Blind zombies:** by default every zombie is blind and hunts by sound alone. The other settings are: some are blind, some are blind and the rest go blind after a number of days, or all can see.
- **Noise:** walking is heard at about 10 m, running at 28 m, building a barricade at 45 m, a bite indoors at 45 m, a car at 80 m, a scream in the street at 110 m, a gunshot at 130 m, a busy road or a jam with horns at up to 140 m and a crash at 150 m (for two minutes). A loud road covers quieter sounds near it. "Sound map" shows the loudness everywhere. A building is louder the more people are awake in it (6 × the square root of their number, in metres). Zombies walk to the loudest sound, and try the doors of loud buildings more often.
- **Light:** people awake at night light their windows; those who hide or barricade switch them off. Only zombies that can see are drawn to light.
- **What people know:** first only that some people are violent. Then, in any order the evidence allows, that the bitten become zombies (which costs 15 points of trust), that zombies hunt by sound (they then keep quiet and sneak), and that crowded buildings attract them (they then prefer small groups). They learn by seeing it, or from family and people they trust.
- **Street barricades:** someone who feels that there are many zombies on one side of a street and few on the other can block it from wall to wall. Neighbours who trust them help. One person needs about 15 minutes. Cars, single zombies and hordes cannot cross. Zombies leave a barricade alone unless they notice someone right behind it or follow someone across; then all of them near it push, until two minutes after the last sign. It holds while at least as many militia or police man it as zombies push; with fewer it loses strength in proportion to the difference (one zombie too many: about 8 minutes, ten: under one) and cannot be repaired meanwhile.
- **Getting over a barricade:** people climb over in about eight seconds. If those manning it have an average trust below 40, nobody gets in, healthy or bitten; otherwise only a revealed bite is refused. Whoever is inside may leave. People turned away look for a way round, or for shelter on their side.
- **Neighbourhoods:** the militia blocks the streets 90 to 260 m around the middle of its neighbourhood, one after the other, and helps where a barricade is giving way. Streets too wide to block stay open.
- **Hordes:** seven or more zombies in one 24 m square (7 m around one of them in 3D). For a crowd of n, about 3.5√n − 3 are on the outside and decide for themselves. The core inside has one mind, and follows when one of the outer ones finds somebody.
- **Running:** zombies chase at 4 m/s during their first day, then at 2.5 m/s. People sprint at roughly 2 to 3.5 m/s and tire. How long and how fast zombies run is in "Set up".
- **Knowing:** a person either knows about zombies or does not. Those who don't know go closer to look, staying about 10 m away, until they understand. Those who know run (92% by default, less for fighters).
- **Homes:** every resident and hotel guest has a home in the city; commuters and visitors live outside it. Hiding at home is by far the most common reaction.
- **Alarm:** after a set number of bites (300 by default) the whole city hears within about 45 minutes. A share of households (20% by default) then decides to leave; most others go home and stay there. People from outside try to get out.
- **Leaving:** people pack, collect the family and go by car, by train, by boat or on foot. The bitten do the same, and some get out.
- **Cars:** each stretch of road holds a limited number of cars and lets a limited number through, so queues grow and spread backwards. Drivers avoid jams they know of, updated every five minutes. After half an hour without moving some walk on, and the car left behind narrows the road. Zombies break into cars that are stuck.
- **Crashes:** a car driving among zombies can crash. Its occupants get out and the car stays across the road, blocking other cars (both ways on a narrow road). Drivers behind turn round, take another road or walk.
- **Trains** leave the real stations with a fixed number of free places. Crowds on the platform are loud. Trains stop calling when zombies reach the station.
- **Food:** homes start with a few days of food. When it runs out people go to a shop, bargain, steal or scavenge, or hold out. Lorries restock shops only when no zombie is near. Tap water is assumed to keep running.
- **Energy, cardio, trust:** energy falls when awake and recovers asleep; cardio sets sprint speed and length; trust (0–100) decides how people who know treat each other, and drops after thefts or when a companion turns.
- **Cooperation:** at 65 or more, people join others in the street, look for occupied buildings, take people in, open barricades, build them together, trade food and help fight in their flat. At 35 or less they keep their distance, shut themselves in an empty flat if there is one, never open and never trade. In between, it varies.
- **Killing:** a grabbed person normally kills the zombie about 6% of the time when rested, a fighter about 16%. The slider multiplies this, from never to ×5. Police are not affected.
- **Tracking:** tracked people have a name tag, a card and a diary, on or off screen. "Follow with camera" keeps the 3D view on one person; drag to change the angle.
- **Choices:** a person who sees a zombie, is warned, or shares a building with a zombie chooses to hide at home, hide nearby, barricade, block a street, flee the city, fight or warn others. Bitten people either hide the bite and look for company, or reveal it and hide alone, and trusting people reveal it more often. Nobody can tell a hidden bite; a revealed one gets no door opened and others keep away. Zombies attack bitten people too, and a second bite halves the time left before turning. Patient zero does not know what the bite means and lives a normal day until turning. "Set up" changes how common each choice is. Click a person to choose for them.
- **Door barricades:** furniture pushed against the street door, about 25 minutes for one person, faster with up to six. They keep most strangers out. One zombie needs about 3½ minutes to break a full one.
- **Day one:** people who know go home and stay there. Nobody chooses to fight, block a street or join the militia before 06:00 on the second day; police can still put up barricades.
- **Staying home:** once hidden at home, people go out only for food, to leave the city, or to join the militia. The exceptions are zombies breaking in and a choice you make for them.
- **Relief:** walking speed follows Tobler's hiking function (10 % up: 30 % slower; 20 % up: half speed) for people and zombies, also over bridges and through tunnels, which run evenly from end to end. Climbing 100 m costs 3 points of energy and also shortens sprints. Routes are the quickest on foot, uphill and downhill counted separately.
- **Hills as refuges:** zombies with nothing to hunt avoid climbing (assumption, `climb` in `js/sim.js`); a sound draws them up all the same. People caught away from home can choose a hill within 3 km, at least 40 m above them, and shelter in a building there. Slopes do not affect cars, sound or long sight lines.
- **Soldiers:** 2,000 ("Set up"), from half an hour after the 10,000 infected, in teams of six by truck. Every ten minutes the squares of 192 m where at least 20 zombies are (scaled) count as contaminated, and the teams block the first streets on every way out, up to 300 m further. They repair, shoot what comes to the barricade, and move outwards when a street is overrun.
- **Trams and trains:** lines 1, 2, 3 and B, the coast line, the Paillon line and the narrow-gauge line follow their real tracks and stops, tunnels included. People walk to the stop, wait, change lines. When a passenger turns, nobody can leave before the next stop: the zombie bites those within reach, then everybody comes out there at once. For half an hour nothing else stops at that stop. People running for their life, bitten or not, jump on whatever stands at a stop. Trams stop for good at 10,000 infected (scaled). A train that leaves the city with a zombie on board is stopped and blocks its line.
- **Boats:** by day a ferry an hour each way links Cannes, Antibes, Nice, Monaco and Menton. The ports are gathering places for people who flee; yachts and small boats (about 8 people each) leave until none is left, for the next region or another port. A passenger who turns on board infects others and the boat brings them to the next region. Boats go on after the roads are closed, until stopped in "Countermeasures".
- **Rescue from the beaches:** 3 days after the first zombie (`rescue`), or by order, large ships anchor off the beaches and soldiers lay pontoons. From 7:00 to 21:00 small boats carry people out. Households decide to go by trust, distance and hunger; below 40 of 100 in trust they stay at home. The crowds are loud and draw zombies.
- **Under water:** with `swim` on ("The virus", off by default) zombies cross the closed Var bridges, reach the Lérins Islands and walk between coastal regions along the sea bed.
- **Firefighters:** whoever is bitten and does not hide it soon calls them (35% chance a minute). A crew of three residents drives from the nearest free fire station, only by streets without a barricade, and takes the patient to the nearest hospital. Zombies go after the siren. A patient can turn before they come, on board or in the hospital, where about 400 people work by day. There is no cure, and with the default minute between bite and turning they mostly come too late. Hospitals with more than three zombies inside are no longer used. A countermeasure keeps the crews in.
- **Adding and naming people:** "Add people" puts 1 to 1,000 healthy people on a street or in a building. They move in with households nearby and take the places of visitors and commuters who are away, so the map never holds more people than at the start. Anyone can be renamed on their card.
- **Strains:** half of the bitten die for good and never rise ("Set up"). Each infected carries its own chance to kill, passed on with the bite, slightly changed (`mutation`). Strains that kill most victims leave few zombies to spread them, so the average falls by itself.
- **Roads out of the city:** once 10,000 people are infected ("Set up"; scaled to the share simulated), or by order, the army closes every road and path out of Nice: the Var bridges, the A8, the road to the Mercantour, the ways to Villefranche and all the others. Trains and boats are then the only ways out. The barricades on land are held by soldiers and can fall; the Var bridges are sealed for good.
- **Bravery** (0–100): from the second day, brave people at home may join the militia and man barricades nearby; brave people caught outside may also fight or block a street. The others stay hidden. The average is in "Set up".
- **Lying down:** after 3 days ("Set up") zombies in the street lie down and stay still until a person comes close.
- **Staying in:** people who turn inside a building stay in it unless a loud noise reaches them from outside. Both options save computing and can be switched off.
- **Dead neighbourhoods:** squares of 192 m where everybody is dead or a zombie. Soldiers do not go in.
- **Guns:** police and soldiers shoot only from 5,000 dead (scaled, "Set up"), or as soon as you order it. Ranges and hit rates are guesses.
- **Countermeasures:** one window warns the city, sets a curfew, closes roads, stops trains and trams, drops food, calls in police or soldiers, lets them shoot, and sends soldiers to an area or to a street to block. Doing nothing is fine too.
- **Barricade on request:** when you ask a person to block a street, you choose the street on the map or in 3D.
- **News feed:** short messages about measures, the outbreak, what people know, curfew and barricades. The accounts are invented.
- **Regions:** the outbreak can start in any region, and you can go to another one at any time. The region you leave becomes a few numbers (healthy, bitten, zombies, dead); the one you enter is filled with people again, with as many zombies as its numbers say, at random where they are likely to be: near the station or the side the infection came from, or where most of them were when you left. Individuals are not kept. In regions out of view the numbers move every ten minutes; their rates (top of `js/regions.js`) are fitted to detailed runs in Nice and are approximations. Runs differ widely, so expect the right order of magnitude, not the right number. Bitten people carry the infection to a neighbour by train, by car or on foot, and zombies near the edge wander over; how often is a guess. The feed tells what happens elsewhere.
- **People per region** on an ordinary day, visitors included: Nice about 417,000, Cannes 394,000, Monaco and Menton 182,000, Grasse 171,000. The share of flats lived in is set so that these roughly match the real populations; commuters and visitors are guesses. The high valleys to the north are left out.
- **Boats** link Cannes, Sainte-Marguerite and Saint-Honorat until the army closes the region. Zombies do not take them. In the simulation people follow the line on foot, so a crossing takes longer than by boat.
- **The towns around Nice:** 21 towns up to Levens, Carros, Saint-Laurent-du-Var and Saint-Jean-Cap-Ferrat are on the map. Only Nice is shown and simulated at first. From the second day you can add them one by one: a town fits once enough people and zombies are dead or gone, so that the map never holds more of them than Nice did at the start (commuters and visitors included). Its streets are blocked at once and soldiers (2 % of its people, a guess) man them; its people start to live once someone infected gets near.
- **Empty buildings** are grey, on the map and in 3D. The "Living people map" shows from far how many people are alive in each square of 96 m, and closer up the people and the buildings with someone alive inside.
- **Saving:** the run is kept in the browser every few minutes and comes back, paused, when the page is opened again. Most settings change without starting over; those marked "next run" do not.
- **Police** go in 15 minutes after the alarm and hunt zombies. When there are more than three zombies per officer (adjustable), they stop hunting, go to the areas with most safe people indoors, and block and man the streets around them.
- **Manned barricades** are repaired, and the people behind them kill zombies across them. They can be bitten across it only while zombies outnumber them there.
- **Closing the city** so that nobody gets in any more is optional and off by default.

All rates are in `js/sim.js` and `js/traffic.js`.

## Files

| Path | Role |
|---|---|
| `js/world.js` | the map: walking routes, roads, the area shown in 3D |
| `js/places.js` | the four regions: starting places, neighbours, numbers of people |
| `js/sim.js` | the engine, no graphics |
| `js/regions.js` | the regions out of view as numbers, and going from one to another |
| `js/traffic.js` | cars, trains and the flight from the city |
| `js/view3d.js`, `js/map2d.js`, `js/app.js` | 3D view, 2D map, interface |
| `js/figures.js`, `js/models.js` | the people in 3D: poses, clothes, blood, four levels of detail; the bodies are made by `tools/build_people.py` |
| `js/plain.js` | the light 3D view: simple figures and vehicles, no shadows |
| `js/vehicles.js` | cars, the firefighters' van, trams, trains and boats in 3D, drawn when the page starts |
| `js/worker.js`, `js/host.js`, `js/link.js` | the engine on a core of its own, and what passes between it and the page. Without workers (or with `#one-core` in the address) it runs inside the page |
| `tools/fetch_map.py`, `tools/fetch_shops.py`, `tools/build_map.py` | download the map and build a file in `data/`; for the other regions add `cannes`, `grasse` or `menton` as last argument (`tools/regions.py`) |
| `js/transit.js` | trams and trains |
| `js/boats.js` | ferries, yachts, the rescue from the beaches, zombies under water |
| `js/ports.js` | ports, sea routes and beaches, made by `tools/build_ports.py` |
| `tests/boats.js` | checks for the boats |
| `js/care.js` | firefighters and hospitals, people added and renamed by the viewer |
| `js/spots.js` | hospitals, fire stations and well-known places for the search, made by `tools/fetch_places.py` and `tools/build_places.py` |
| `tests/care.js` | checks for these |
| `tools/fetch_lines.py`, `tools/build_lines.py` | add the tram and train lines to `data/nice.json` |
| `tools/build_relief.py` | add the ground heights to `data/nice.json` |
| `js/army.js` | soldiers: contaminated areas, their perimeter, who goes where |
| `js/command.js` | countermeasures, guns, closed roads, towns, news feed, saving |
| `tests/check.js`, `tests/run.js` | consistency checks; a run in the terminal |
| `tests/regions.js` | the other regions, and going from one to another |
| `tests/compare.js` | detailed level against coarse level |

To add a region, add it to `tools/regions.py` and `js/places.js`.

Map data © OpenStreetMap contributors, ODbL. Relief: EU-DEM, © European Union, Copernicus Land Monitoring Service, through the Terrain Tiles on AWS. Three.js is MIT licensed. Human bodies: MakeHuman, CC0.
