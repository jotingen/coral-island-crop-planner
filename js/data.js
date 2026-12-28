// Game data for Coral Island 1.4.
// Crop stats cross-checked across the official Coral Island Wiki (CC0), the Fandom wiki,
// Bloxodes (Nov 2026) and gemelog (v1.4). Patch notes 1.1 -> 1.4 list no crop stat changes.
// Conflicts resolved by majority: Soybean grows in 8 days; Cotton grows in Fall and Winter.
(function (root) {
  'use strict';

  const SEASONS = ['spring', 'summer', 'fall', 'winter'];
  const SEASON_DAYS = 28;
  const RANKS = ['F', 'E', 'D', 'C', 'B', 'A', 'S'];

  // Sale price multiplier for each produce quality.
  const QUALITY_TIERS = [
    { id: 'basic', name: 'Basic', mult: 1 },
    { id: 'bronze', name: 'Bronze', mult: 1.15 },
    { id: 'silver', name: 'Silver', mult: 1.3 },
    { id: 'gold', name: 'Gold', mult: 1.5 },
    { id: 'osmium', name: 'Osmium', mult: 2 },
  ];

  // Chance (%) of each produce quality [basic, bronze, silver, gold, osmium] by Ling's Lab seed
  // upgrade and quality fertilizer (official wiki "Produce Quality"). The wiki has no
  // fertilizer odds for gold/osmium seeds, so those fall back to the seed-only odds.
  const QUALITY_ODDS = {
    basic: { none: [95, 3, 2, 0, 0], fert1: [52.5, 25.5, 14.5, 7.5, 0], fert2: [17.5, 37.5, 28, 17, 0] },
    bronze: { none: [41.5, 35.5, 23, 0, 0], fert1: [13, 38.5, 30, 18.5, 0], fert2: [7, 20.5, 34.5, 23.5, 14.5] },
    silver: { none: [10.5, 30.5, 35.5, 23.5, 0], fert1: [6, 16.5, 36, 25.5, 16], fert2: [2.5, 9.5, 35, 33, 20] },
    gold: { none: [0, 10, 20, 55, 15] },
    osmium: { none: [0, 0, 5, 40, 55] },
  };

  const SEED_UPGRADES = [
    { id: 'basic', name: 'No upgrade' },
    { id: 'bronze', name: 'Bronze seeds' },
    { id: 'silver', name: 'Silver seeds' },
    { id: 'gold', name: 'Gold seeds' },
    { id: 'osmium', name: 'Osmium seeds' },
  ];

  // Shop prices are listed by both the Coral Island Wiki and Fandom.
  // Fertilizer III is left out: Sam doesn't sell it, so it can't be budgeted as a purchase.
  // Flash (speed) fertilizer is left out: its speed-up is a random chance with no published odds.
  const FERTILIZERS = [
    { id: 'none', name: 'None', kind: 'none', cost: 0 },
    { id: 'fert1', name: 'Fertilizer I', kind: 'quality', cost: 40, shopRank: 'F' },
    { id: 'fert2', name: 'Fertilizer II', kind: 'quality', cost: 70, shopRank: 'C' },
  ];

  // [name, type, town rank, growth days, regrow days (0 = single harvest), seed price, base sell price, seasons]
  const CROP_ROWS = [
    ['Carrot', 'Vegetable', 'F', 7, 0, 35, 78, 'spring'],
    ['Cauliflower', 'Vegetable', 'F', 10, 0, 70, 175, 'spring'],
    ['Chard', 'Vegetable', 'D', 6, 0, 50, 111, 'spring'],
    ['Cucumber', 'Vegetable', 'E', 9, 3, 25, 41, 'spring'],
    ['Daisy', 'Flower', 'F', 4, 0, 15, 40, 'spring'],
    ['Lettuce', 'Vegetable', 'D', 5, 0, 20, 47, 'spring'],
    ['Peas', 'Vegetable', 'D', 11, 4, 45, 59, 'spring'],
    ['Peony', 'Flower', 'F', 4, 0, 20, 42, 'spring'],
    ['Poppy', 'Flower', 'E', 7, 0, 30, 82, 'spring'],
    ['Potato', 'Vegetable', 'F', 5, 0, 25, 75, 'spring'],
    ['Radish', 'Vegetable', 'E', 6, 0, 60, 119, 'spring,summer'],
    ['Snowdrop', 'Flower', 'C', 12, 0, 45, 125, 'winter,spring'],
    ['Soybean', 'Grain', 'E', 8, 4, 20, 19, 'spring'],
    ['Strawberry', 'Fruit', 'D', 10, 4, 145, 102, 'spring'],
    ['Sugarcane', 'Vegetable', 'D', 5, 1, 50, 23, 'spring'],
    ['Turnip', 'Vegetable', 'F', 4, 0, 15, 40, 'spring'],
    ['Bell pepper', 'Vegetable', 'E', 8, 4, 70, 47, 'summer'],
    ['Blackberry', 'Fruit', 'D', 11, 4, 40, 41, 'summer'],
    ['Blueberry', 'Fruit', 'F', 10, 4, 50, 41, 'summer'],
    ['Coffee bean', 'Grain', 'D', 11, 2, 70, 25, 'summer'],
    ['Corn', 'Vegetable', 'F', 12, 4, 25, 24, 'summer'],
    ['Gardenia', 'Flower', 'F', 5, 0, 20, 45, 'summer'],
    ['Hot pepper', 'Vegetable', 'F', 7, 3, 40, 36, 'summer,fall'],
    ['Iris', 'Flower', 'D', 10, 0, 30, 102, 'summer'],
    ['Lily', 'Flower', 'D', 9, 0, 60, 149, 'summer,fall'],
    ['Melon', 'Fruit', 'E', 12, 0, 130, 233, 'summer'],
    ['Okra', 'Vegetable', 'E', 9, 6, 60, 59, 'summer'],
    ['Pineapple', 'Fruit', 'D', 9, 0, 110, 201, 'summer'],
    ['Red cabbage', 'Vegetable', 'D', 9, 0, 45, 106, 'summer'],
    ['Rose', 'Flower', 'D', 6, 0, 20, 51, 'summer'],
    ['Starfruit', 'Fruit', 'E', 13, 0, 60, 108, 'summer'],
    ['Sunflower', 'Flower', 'F', 8, 0, 20, 70, 'summer'],
    ['Tomato', 'Fruit', 'E', 10, 4, 25, 34, 'summer'],
    ['Wheat', 'Grain', 'F', 5, 0, 15, 33, 'summer'],
    ['Amaranth', 'Grain', 'E', 8, 5, 25, 24, 'fall'],
    ['Artichoke', 'Vegetable', 'D', 8, 4, 45, 29, 'fall'],
    ['Barley', 'Grain', 'D', 8, 0, 100, 118, 'fall'],
    ['Basil', 'Vegetable', 'E', 5, 0, 20, 39, 'fall'],
    ['Beet', 'Vegetable', 'E', 6, 0, 20, 52, 'fall'],
    ['Blue dahlia', 'Flower', 'D', 4, 0, 50, 80, 'fall'],
    ['Bok choy', 'Vegetable', 'D', 8, 0, 60, 126, 'fall'],
    ['Cactus flower', 'Flower', 'B', 13, 0, 300, 400, 'fall'],
    ['Cranberry', 'Fruit', 'F', 5, 2, 20, 18, 'fall'],
    ['Eggplant', 'Vegetable', 'E', 9, 3, 35, 36, 'fall'],
    ['Fairy rose', 'Flower', 'C', 8, 0, 135, 171, 'fall'],
    ['Garlic', 'Vegetable', 'C', 9, 0, 30, 110, 'fall'],
    ['Grape', 'Fruit', 'D', 9, 6, 150, 73, 'fall'],
    ['Orchid', 'Flower', 'F', 8, 0, 75, 130, 'fall'],
    ['Pumpkin', 'Fruit', 'E', 13, 7, 90, 116, 'fall'],
    ['Rice', 'Grain', 'F', 9, 0, 15, 46, 'fall'],
    ['Sweet potato', 'Vegetable', 'F', 9, 4, 60, 30, 'fall'],
    ['Taro root', 'Vegetable', 'D', 5, 2, 35, 24, 'fall'],
    ['Watermelon', 'Fruit', 'C', 11, 0, 50, 105, 'fall'],
    ['Cotton', 'Resource', 'C', 9, 0, 50, 105, 'fall,winter'],
    ['Tea leaf', 'Herb', 'C', 11, 0, 25, 68, 'winter'],
  ];

  // Fruit plants grown from seedlings: a 2x2 tilled plot (4 tiles to water and fertilize), 10 days to
  // grow, then 2 fruits every 4 days until they wither after their two seasons. Listed on Compare and
  // Processing, and planned as separate fruit plots on the Farm tab (not under sprinklers).
  // [name, town rank, seedling price, base sell price, seasons] (official wiki / Fandom "Fruit plant").
  const SEEDLING_ROWS = [
    ['Banana', 'E', 800, 50, 'spring,summer'],
    ['Plum', 'E', 1350, 68, 'spring,summer'],
    ['Rambutan', 'E', 1350, 73, 'spring,summer'],
    ['Dragonfruit', 'E', 1350, 68, 'summer,fall'],
    ['Jackfruit', 'E', 1500, 74, 'summer,fall'],
    ['Papaya', 'E', 1350, 68, 'summer,fall'],
    ['Cocoa bean', 'C', 1500, 85, 'fall,winter'],
    ['Lemon', 'C', 1200, 61, 'fall,winter'],
    ['Pear', 'C', 1350, 68, 'fall,winter'],
    ['Avocado', 'C', 1000, 59, 'winter,spring'],
    ['Lychee', 'C', 1500, 79, 'winter,spring'],
    ['Snake fruit', 'C', 1200, 67, 'winter,spring'],
  ];

  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const CROPS = CROP_ROWS.map(([name, type, rank, growth, regrow, seed, sell, seasons]) => ({
    id: slug(name), name, type, rank, growth, regrow, seed, sell, seasons: seasons.split(','),
  })).sort((a, b) => a.name.localeCompare(b.name));

  const SEEDLING_FRUITS = SEEDLING_ROWS.map(([name, rank, seed, sell, seasons]) => ({
    id: slug(name), name, type: 'Fruit', rank, seed, sell, seasons: seasons.split(','), seedling: true,
    growth: 10, regrow: 4, yield: 2, plotTiles: 4,
  }));

  // Sam's published stock sequence (https://coralisland.wiki/wiki/Sam%27s_General_Store).
  const SHOP_ORDER = [
    'fert:fert1', 'fert:fert2',
    ...[
      'potato strawberry radish carrot cauliflower turnip peas sugarcane cucumber chard lettuce peony poppy daisy soybean snowdrop',
      'blueberry hot-pepper corn melon tomato red-cabbage wheat bell-pepper pineapple okra blackberry coffee-bean starfruit gardenia sunflower rose lily iris',
      'garlic rice barley basil amaranth artichoke beet grape cactus-flower bok-choy cranberry eggplant pumpkin taro-root sweet-potato fairy-rose orchid watermelon blue-dahlia',
      'cotton tea-leaf',
    ].join(' ').split(' ').map((id) => `seed:${id}`),
    ...'banana plum rambutan dragonfruit jackfruit papaya lemon pear cocoa-bean snake-fruit avocado lychee'
      .split(' ').map((id) => `seedling:${id}`),
  ];
  // These seeds can grow in another season, but Sam sells them only in the listed season.
  const SHOP_SEED_SEASON = { 'hot-pepper': 'summer', lily: 'summer', cotton: 'winter' };

  // Everything the Processing tab lists: seed crops and seedling fruits.
  const PROCESS_ITEMS = CROPS.concat(SEEDLING_FRUITS).sort((a, b) => a.name.localeCompare(b.name));

  // Artisan processing (official Coral Island Wiki artisan pages, cross-checked with Fandom).
  // A step's price is mult x (the input's price) + add, or a fixed Basic price scaled by the
  // input's quality multiplier; each step is rounded to the nearest 5. This reproduces the wiki's
  // quality prices, e.g. Melon jam 365/415/470/540/715 and Melon wine 2320/2655/2995/3465/4615.
  // hours: machine time per item (wiki; Fandom where the wiki has none). Aging barrels run twice as
  // fast in a shed or cellar, which isn't counted. `{c}` is replaced by the crop name. Fixed-price products' quality prices are an estimate.
  const JAM = { name: '{c} jam', machine: 'Mason jar', mult: 1.5, add: 15, hours: 6 };
  const PICKLES = { name: 'Pickled {c}', machine: 'Mason jar', mult: 1.5, add: 15, hours: 6 };
  const KIMCHI = { name: '{c} kimchi', machine: 'Aging barrel', mult: 5, hours: 96 };
  const JUICE = { name: '{c} juice', machine: 'Keg', mult: 2.2, hours: 12 };
  const WINE = { name: '{c} wine', machine: 'Aging barrel', mult: 4.5, hours: 96 };
  const HONEY = { name: '{c} honey', machine: 'Bee house', mult: 3, hours: 48, note: 'One flower makes one honey; a Bee house queues up to 3' };
  const MEAD = { name: '{c} mead', machine: 'Aging barrel', mult: 4.5, hours: 72 };
  const fixed = (name, machine, price, hours) => ({ name, machine, fixed: price, hours });
  const PROCESS_BY_TYPE = {
    Fruit: [[JAM], [JUICE, WINE]],
    Vegetable: [[PICKLES, KIMCHI], [JUICE]],
    Flower: [[HONEY, MEAD]],
  };
  const PROCESS_BY_CROP = {
    tomato: [[JAM], [JUICE]],
    pumpkin: [[PICKLES, KIMCHI], [JUICE]],
    soybean: [[fixed('Tempeh', 'Mason jar', 55, 5)], [fixed('Tofu', 'Cheese press', 40, 5)], [fixed('Soybean flour', 'Mill', 40, 12)]],
    sugarcane: [[fixed('Cane nectar', 'Keg', 50, 12)], [fixed('Sugar', 'Mill', 45, 12)], [fixed('Syrup', 'Cheese press', 45, 5)]],
    'coffee-bean': [[fixed('Coffee', 'Keg', 90, 5), { name: 'Aged coffee', machine: 'Aging barrel', mult: 2, hours: 24 }]],
    'tea-leaf': [[fixed('Green tea', 'Keg', 120, 5), { name: 'Kombucha', machine: 'Aging barrel', mult: 2, hours: 24 }]],
    wheat: [[fixed('Beer', 'Keg', 150, 24), { name: 'Aged beer', machine: 'Aging barrel', mult: 3, hours: 72 }], [fixed('Wheat flour', 'Mill', 65, 12)]],
    barley: [[fixed('Barley beer', 'Keg', 255, 12), { name: 'Aged barley beer', machine: 'Aging barrel', mult: 3, hours: 72 }], [fixed('Barley flour', 'Mill', 235, 12)]],
    rice: [[fixed('Sake', 'Keg', 460, 24), { name: 'Aged sake', machine: 'Aging barrel', mult: 3, hours: 72 }], [fixed('Rice flour', 'Mill', 90, 12)], [fixed('Rice vinegar', 'Mason jar', 115, 12)]],
    amaranth: [[fixed('Amaranth flour', 'Mill', 50, 12)]],
    cotton: [[fixed('Cotton cloth', 'Loom', 210, 12)]],
    'cocoa-bean': [[fixed('Chocolate powder', 'Mill', 170, 3)]],
  };
  const PROCESSING = Object.fromEntries(PROCESS_ITEMS.map((c) => [c.id, (PROCESS_BY_CROP[c.id] || PROCESS_BY_TYPE[c.type] || [])
    .map((chain) => chain.map((st) => Object.assign({}, st, { name: st.name.replace('{c}', c.name) })))]));

  // Watered area excludes the sprinkler's own tile. Lumina sprinklers cover the same areas.
  const SPRINKLERS = [
    { id: 'I', name: 'Sprinkler I (3×3)', tiles: 8 },
    { id: 'II', name: 'Sprinkler II (5×5)', tiles: 24 },
    { id: 'III', name: 'Sprinkler III (9×9)', tiles: 80 },
  ];

  const DATA = {
    SEASONS, SEASON_DAYS, RANKS, QUALITY_TIERS, QUALITY_ODDS, SEED_UPGRADES, FERTILIZERS, CROPS, SPRINKLERS, PROCESSING,
    CROPS_BY_ID: Object.fromEntries(CROPS.map((c) => [c.id, c])),
    SEEDLING_FRUITS, PROCESS_ITEMS, SHOP_ORDER, SHOP_SEED_SEASON,
    PROCESS_ITEMS_BY_ID: Object.fromEntries(PROCESS_ITEMS.map((c) => [c.id, c])),
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.CIData = DATA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
