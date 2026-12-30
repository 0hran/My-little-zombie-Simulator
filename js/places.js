/* The macro-regions: where the outbreak can start in each, what lies on which side, and how many people are there on an ordinary day.
   One of them is simulated in detail; the others only as counts, see js/regions.js. */
(function (root) {
'use strict';
const PLACES = {
  nice: {
    title: 'Nice', on: 'in Nice', centre: 'Masséna', file: 'data/nice.json', folk: 416743, opts: { occupancy: .72, commuters: 30000, visitors: 15000 },
    starts: [['massena', 'Place Masséna', 0, 0, 'on Place Masséna'], ['station', 'Train station (Gare Thiers)', 'station:Nice-Ville'], ['airport', 'Airport', -4850, -3500, 'at the airport']],
    view: [-8200, -5000, 6200, 6600], sea: [['Baie des Anges', -900, -1400]], main: /Augustin|Ville|Riquier|Michel|Ariane/,
    near: { cannes: [-1, -.35], grasse: [-1, .45], menton: [1, .2] },
    roads: 'Closed: the Var bridges, the A8, the road to the Mercantour, Villefranche and all the others.', closed: 'the Var bridges, the A8, the road to the Mercantour, the roads to Villefranche and all the others',
    areas: [['Masséna', 0, 0], ['Garibaldi', 777, 463], ['Gambetta', -1183, 700], ['Old town', 400, -130], ['Libération', -612, 1323], ['Port', 1200, 60], ['Gare Thiers', -600, 800], ['Riquier', 1600, 930], ['Cimiez', 420, 1950], ['Magnan', -2037, -602], ['Saint-Roch', 1818, 1700], ['Fabron', -2900, -1000], ['L’Ariane', 2627, 4450], ['Pasteur', 1080, 2850], ['Airport', -4850, -3500], ['Arénas', -4740, -3000], ['Carras', -3250, -1900], ['Caucade', -4500, -1700], ['La Madeleine', -3000, 1700], ['Mont Boron', 2350, -300], ['Saint-Sylvestre', -1714, 3050], ['Saint-Isidore', -6100, 1500], ['Lingostière', -6590, 2700], ['Las Planas', -1757, 3700], ['Gairaut', -860, 4400], ['Rimiez', 500, 4500], ['Bellet', -4600, 5300], ['Bon Voyage', 1650, 3750],
      ['Saint-Laurent-du-Var', -6753, -2584], ['La Gaude', -8921, 2580], ['Saint-Jeannet', -9151, 5411], ['Gattières', -7396, 7005], ['Carros', -5998, 9270], ['Colomars', -3950, 6890], ['Castagniers', -3731, 10288], ['Saint-Martin-du-Var', -6230, 13130], ['La Roquette-sur-Var', -5595, 15493], ['Levens', -2937, 16903], ['Aspremont', -2059, 8677], ['Falicon', -163, 6105], ['Tourrette-Levens', 103, 10217], ['Saint-André-de-la-Roche', 1471, 5207], ['Drap', 4418, 6492], ['La Trinité', 4169, 4858], ['Villefranche-sur-Mer', 3370, 977], ['Beaulieu-sur-Mer', 4939, 1128], ['Saint-Jean-Cap-Ferrat', 4838, -983]],
    named: [['Masséna', 0, 0], ['Garibaldi', 777, 463], ['Gambetta', -1183, 700], ['the old town', 400, -130], ['Libération', -612, 1323], ['the port', 1200, 60], ['the Gare Thiers', -600, 800], ['Riquier', 1600, 930], ['Cimiez', 420, 1950], ['Magnan', -2037, -602], ['Saint-Roch', 1818, 1700], ['Fabron', -2900, -1000], ['L’Ariane', 2627, 4450], ['Pasteur', 1080, 2850], ['the airport', -4850, -3500], ['Carras', -3250, -1900], ['Caucade', -4500, -1700], ['La Madeleine', -3000, 1700], ['Mont Boron', 2350, -300], ['Saint-Sylvestre', -1714, 3050], ['Saint-Isidore', -6100, 1500], ['Las Planas', -1757, 3700], ['Gairaut', -860, 4400], ['Rimiez', 500, 4500], ['Bellet', -4600, 5300], ['Bon Voyage', 1650, 3750]],
  },
  cannes: {
    title: 'Cannes and the Lérins Islands', on: 'in the Cannes region', centre: 'Cannes', file: 'data/cannes.json', folk: 394045, opts: { occupancy: .85, commuters: 20000, visitors: 15000 },
    starts: [['centre', 'Cannes, near the Croisette', 0, 0, 'in the centre of Cannes'], ['station', 'Cannes station', 'station:Cannes'], ['antibes', 'Antibes station', 'station:Antibes']],
    view: null, sea: [['Golfe de la Napoule', -3200, -3300], ['Golfe Juan', 4800, -700]], main: /^(Cannes|Antibes|Juan-les-Pins|Cagnes-sur-Mer)$/,
    near: { nice: [.8, .6], grasse: [-.3, 1] }, areas: [],
  },
  grasse: {
    title: 'Grasse and its hinterland', on: 'in the Grasse region', centre: 'Grasse', file: 'data/grasse.json', folk: 170970, opts: { occupancy: .88, commuters: 8000, visitors: 4000 },
    starts: [['centre', 'Grasse, old town', 0, 0, 'in the old town of Grasse'], ['station', 'Grasse station', 'station:Grasse'], ['vence', 'Vence', 'commune:Vence']],
    view: null, sea: [], main: /Grasse/, near: { cannes: [.2, -1], nice: [1, -.1] }, areas: [],
  },
  menton: {
    title: 'Monaco and Menton', on: 'in the Monaco and Menton region', centre: 'Monaco', file: 'data/menton.json', folk: 181860, opts: { occupancy: .8, commuters: 35000, visitors: 10000 },
    starts: [['centre', 'Monte-Carlo casino', 571, -44, 'near the Monte-Carlo casino'], ['station', 'Monaco station', 'station:Monaco - Monte Carlo'], ['menton', 'Menton station', 'station:Menton']],
    view: null, sea: [['Baie de Roquebrune', 3600, 600]], main: /^(Monaco|Menton$|Carnolès)/, near: { nice: [-1, -.3] }, areas: [],
  },
};
for (const k in PLACES) PLACES[k].id = k;
if (typeof module !== 'undefined' && module.exports) module.exports = PLACES; else root.ZPlaces = PLACES;
})(typeof self !== 'undefined' ? self : this);
