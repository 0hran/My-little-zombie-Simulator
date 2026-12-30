/* The simulation, on a core of its own. */
'use strict';
importScripts('places.js', 'ports.js', 'spots.js', 'world.js', 'sim.js', 'traffic.js', 'transit.js', 'army.js', 'command.js', 'boats.js', 'care.js', 'regions.js', 'host.js');
const host = new ZHost((m, move) => postMessage(m, move));
onmessage = e => host.on(e.data);
postMessage({ k: 'up' });
