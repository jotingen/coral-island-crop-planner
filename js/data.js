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
  // upgrade and quality fertilizer (official wiki "Produce Quality"). The wiki has no fertilizer odds
  // for gold/osmium seeds; those (listed in QUALITY_ODDS_ESTIMATED) are extrapolated from Silver seeds:
  // for each "at least this quality" chance, the fertilizer removes the same share of the misses
  // as it does for Silver seeds (Fertilizer I: 57/55/77/84% of misses left at bronze/silver/gold/osmium
  // and up; Fertilizer II: 24/29/61/80%), rounded to 0.1%.
  const QUALITY_ODDS = {
    basic: { none: [95, 3, 2, 0, 0], fert1: [52.5, 25.5, 14.5, 7.5, 0], fert2: [17.5, 37.5, 28, 17, 0] },
    bronze: { none: [41.5, 35.5, 23, 0, 0], fert1: [13, 38.5, 30, 18.5, 0], fert2: [7, 20.5, 34.5, 23.5, 14.5] },
    silver: { none: [10.5, 30.5, 35.5, 23.5, 0], fert1: [6, 16.5, 36, 25.5, 16], fert2: [2.5, 9.5, 35, 33, 20] },
    gold: { none: [0, 10, 20, 55, 15], fert1: [0, 5.5, 17.4, 48.5, 28.6], fert2: [0, 2.9, 15.5, 49.6, 32] },
    osmium: { none: [0, 0, 5, 40, 55], fert1: [0, 0, 3.8, 34, 62.2], fert2: [0, 0, 3.1, 32.9, 64] },
  };
  const QUALITY_ODDS_ESTIMATED = { gold: ['fert1', 'fert2'], osmium: ['fert1', 'fert2'] };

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

  // Land forageables, listed on the Processing tab only (official wiki "Forageable" list, Fandom item
  // pages). [name, type, base sell price, seasons]. The type picks the processing below.
  const ALL_SEASONS = 'spring,summer,fall,winter';
  const FORAGE_ROWS = [
    ['Canola', 'Flower', 35, 'spring'], ['Cherry', 'Fruit', 75, 'spring'], ['Coconut', 'Coconut', 45, 'spring'],
    ['Daffodil', 'Flower', 10, 'spring'], ['Mangosteen', 'Fruit', 60, 'spring'], ['Morel', 'Mushroom', 40, 'spring'],
    ['Shiitake', 'Mushroom', 40, 'spring'], ['Tulip', 'Flower', 10, 'spring'], ['Violet', 'Flower', 10, 'spring'],
    ['Wasabi', 'Vegetable', 55, 'spring'],
    ['Coral tall coconut', 'Coconut', 35, 'summer'], ['Cosmo', 'Flower', 20, 'summer'], ['Hibiscus', 'Flower', 25, 'summer'],
    ['Larkspur', 'Flower', 20, 'summer'], ['Shallot', 'Vegetable', 30, 'summer'], ['Watercress', 'Vegetable', 50, 'summer'],
    ['White hibiscus', 'Flower', 40, 'summer'],
    ['Black trumpet', 'Mushroom', 40, 'fall'], ['Celery', 'Vegetable', 20, 'fall'], ['Fig', 'Fruit', 45, 'fall'],
    ['Jepun', 'Flower', 15, 'fall'], ['Lotus', 'Flower', 30, 'fall'], ['Macapuno coconut', 'Coconut', 75, 'fall'],
    ['Matsutake', 'Mushroom', 80, 'fall'], ['Titan arum', 'Black flower', 420, 'fall'],
    ['Black beauty eggplant', 'Vegetable', 45, 'winter'], ['Brussel sprouts', 'Vegetable', 30, 'winter'],
    ['Coconut de mer', 'Coconut', 150, 'winter'], ['Kale', 'Vegetable', 30, 'winter'], ['Pansy', 'Flower', 15, 'winter'],
    ['Rafflesia', 'Black flower', 420, 'winter'], ['Rose hip', 'Fruit', 25, 'winter'], ['Tea berry', 'Fruit', 30, 'winter'],
    ['Bamboo shoot', 'Vegetable', 35, ALL_SEASONS], ['Ginger', 'Vegetable', 45, ALL_SEASONS], ['Ginseng', 'Vegetable', 90, ALL_SEASONS],
  ];
  const FORAGEABLES = FORAGE_ROWS.map(([name, type, sell, seasons]) => ({
    id: `forage-${slug(name)}`, name, type, sell, seasons: seasons.split(','), group: 'forage',
  }));

  // More processable items, listed on the Processing tab only (Fandom item pages and machine tables).
  // Not included: dyes (the Dye-making machine was removed from the game) and Tap products (a Tap goes on a
  // tree rather than processing an item).
  // Available all year unless a season is given. Fruit trees (Fandom "Fruit tree"): [name, base sell price,
  // season, sapling price]. Rank C, no watering or fertilizer, a 5x5 area each, mature after 28 days, then
  // 3 fruits on days 5, 9, ..., 25 of their season (6 harvests) every year.
  const FRUIT_TREES = [['Apple', 136, 'fall', 4000], ['Orange', 136, 'spring', 4000], ['Peach', 153, 'summer', 4500],
    ['Mango', 136, 'summer', 4000], ['Durian', 155, 'spring', 4500], ['Olive', 113, 'fall', 4000], ['Almond', 144, 'winter', 4250]]
    .map(([name, sell, season, seed]) => ({
      id: `tree-${slug(name)}`, name, type: 'Fruit', sell, seasons: [season], group: 'tree',
      rank: 'C', seed, growth: 28, regrow: 4, yield: 3, areaTiles: 25, harvestDays: [5, 9, 13, 17, 21, 25],
    }));
  // Underwater farm crops: [name, type, base sell price].
  const OCEAN_CROPS = [['Bluecole', 'Vegetable', 420], ['Labu', 'Vegetable', 100], ['Marinip', 'Vegetable', 50],
    ['Red reefbud', 'Vegetable', 41], ['Spring sealeaf', 'Vegetable', 140], ['Twinshade sealeaf', 'Vegetable', 157],
    ['Pink coralcap', 'Mushroom', 65], ['Sea spud', 'Fruit', 154], ['Soka', 'Fruit', 53], ['Sproutfruit', 'Fruit', 83],
    ['Goldglow', 'Fruit', 70], ['Bluebell blossom', 'Flower', 135], ['Helixpur blossom', 'Flower', 91],
    ['Marinethorn blossom', 'Flower', 125], ['Petalia', 'Flower', 40]]
    .map(([name, type, sell]) => ({ id: `ocean-crop-${slug(name)}`, name, type, sell, seasons: ALL_SEASONS.split(','), group: 'oceancrop' }));
  // Ocean scavengeables from diving: [name, base sell price, product if not "Dried <name>"].
  const OCEAN_FINDS = [
    ['Amber pen shell', 20], ['Bay scallop', 30], ['Belon oyster', 20], ['Black sea urchin', 25], ['Blood clam', 15],
    ['Blue mussel', 25], ['Blue oyster', 45], ['Calico scallop', 25], ['Cherrystone clam', 20], ['Duck mussel', 15],
    ['Eastern oyster', 40], ['Geoduck', 50], ['Gooseneck barnacle', 40], ['Green lipped mussel', 30, 'Dried green lip mussel'],
    ['Green sea urchin', 45], ['Heart urchin', 55], ['Horse mussel', 40], ['Jackknife clam', 20], ['King scallop', 40],
    ['Kumamoto oyster', 35], ['Mediterranean scallop', 20], ['Olympia oyster', 55], ['Pacific oyster', 15],
    ['Patagonian scallop', 30], ['Purple urchin', 40], ['Quahog', 35], ['Queen scallop', 40], ['Razor clam', 30],
    ['Red sea urchin', 60], ['Sea mushroom', 40], ['Steamer clam', 15], ['Zebra mussel', 20],
    ['Arame', 15, 'Arame chips'], ['Kombu', 35, 'Kombu chips'], ['Sea grapes', 50, 'Sea grapes chips'],
    ['Sea lettuce', 30, 'Sea lettuce chips'], ['Seaweed', 2, 'Seaweed chips'], ['Sea salt', 20, 'Gourmet salt'],
  ].map(([name, sell, product]) => ({
    id: `ocean-${slug(name)}`, name, type: 'Ocean', sell, product: product || `Dried ${name.toLowerCase()}`, seasons: ALL_SEASONS.split(','), group: 'ocean',
  }));
  // Animal products: [name, base sell price, ...chains]; a chain is a list of [product, machine, Basic price, hours].
  // Golden and Starlet milk/eggs make two products each. Large cara mayonnaise has no listed price; 590 follows
  // the other large mayonnaises (2x the egg).
  const MJ = 'Mason jar', CP = 'Cheese press', AB = 'Aging barrel', MM = 'Mayonnaise machine', LM = 'Loom', OP = 'Oil press';
  const milk = (name, sell, butter, cheese, aged, butterH, cheeseH, agedH) => [name, sell,
    [[butter[0], MJ, butter[1], butterH]], [[cheese[0], CP, cheese[1], cheeseH], [aged[0], AB, aged[1], agedH]]];
  const egg = (name, sell, mayo, salted, century, saltedH, centuryH) => [name, sell,
    [[mayo[0], MM, mayo[1], 5]], [[salted[0], MJ, salted[1], saltedH], [century[0], AB, century[1], centuryH]]];
  const ANIMAL_ROWS = [
    milk('Milk', 80, ['Butter', 135], ['Cheese', 160], ['Fermented cheese', 480], 5, 5, 96),
    milk('Large milk', 113, ['Large butter', 210], ['Cheese wheel', 260], ['Fermented cheese wheel', 780], 5, 5, 96),
    milk('Golden milk', 240, ['Butter ×2', 270], ['Cheese ×2', 320], ['Fermented cheese ×2', 960], 5, 5, 96),
    milk('Large golden milk', 390, ['Large butter ×2', 420], ['Cheese wheel ×2', 520], ['Fermented cheese wheel ×2', 1560], 5, 5, 96),
    milk('Small Starlet milk', 160, ['Butter ×2', 270], ['Cheese ×2', 320], ['Fermented cheese ×2', 960], 5, 5, 96),
    milk('Large Starlet milk', 260, ['Large butter ×2', 420], ['Cheese wheel ×2', 520], ['Fermented cheese wheel ×2', 1560], 5, 5, 96),
    milk('Goat milk', 210, ['Goat butter', 330], ['Goat cheese', 420], ['Fermented goat cheese', 1260], 5, 5, 96),
    milk('Large goat milk', 350, ['Large goat butter', 540], ['Goat cheese wheel', 700], ['Fermented goat cheese wheel', 2100], 6, 5, 96),
    milk('Buffalo milk', 350, ['Buffalo butter', 540], ['Buffalo cheese', 700], ['Fermented buffalo cheese', 2100], 5, 7, 48),
    milk('Large buffalo milk', 500, ['Large buffalo butter', 765], ['Buffalo cheese wheel', 1000], ['Fermented buffalo cheese wheel', 3000], 5, 7, 48),
    milk('Mermoo milk', 220, ['Mermoo butter', 345], ['Mermoo cheese', 440], ['Fermented mermoo cheese', 1320], 5, 7, 48),
    milk('Large mermoo milk', 365, ['Large mermoo butter', 565], ['Mermoo cheese wheel', 730], ['Fermented mermoo cheese wheel', 2190], 5, 7, 48),
    egg('Egg', 50, ['Mayonnaise', 100], ['Salted egg', 75], ['Century egg', 225], 5, 48),
    egg('Large egg', 75, ['Large mayonnaise', 150], ['Large salted egg', 115], ['Large century egg', 345], 5, 48),
    egg('Golden egg', 150, ['Mayonnaise ×2', 200], ['Salted egg ×2', 150], ['Century egg ×2', 450], 5, 48),
    egg('Large golden egg', 225, ['Large mayonnaise ×2', 300], ['Large salted egg ×2', 230], ['Large century egg ×2', 690], 5, 48),
    egg('Small Starlet egg', 100, ['Mayonnaise ×2', 200], ['Salted egg ×2', 150], ['Century egg ×2', 450], 5, 48),
    egg('Large Starlet egg', 150, ['Large mayonnaise ×2', 300], ['Large salted egg ×2', 230], ['Large century egg ×2', 690], 5, 48),
    egg('Duck egg', 100, ['Duck mayonnaise', 200], ['Salted duck egg', 150], ['Century duck egg', 450], 5, 48),
    egg('Large duck egg', 165, ['Large duck mayonnaise', 330], ['Large salted duck egg', 250], ['Large century duck egg', 750], 5, 48),
    egg('Quail egg', 245, ['Quail mayonnaise', 490], ['Salted quail egg', 370], ['Century quail egg', 1110], 5, 48),
    egg('Large quail egg', 395, ['Large quail mayonnaise', 790], ['Large salted quail egg', 595], ['Large century quail egg', 1785], 5, 48),
    egg('Ostrich egg', 280, ['Ostrich mayonnaise', 560], ['Salted ostrich egg', 420], ['Century ostrich egg', 1260], 7, 48),
    egg('Large ostrich egg', 400, ['Large ostrich mayonnaise', 800], ['Large salted ostrich egg', 600], ['Large century ostrich egg', 1800], 7, 48),
    egg('Cara egg', 180, ['Cara mayonnaise', 360], ['Salted cara egg', 270], ['Century cara egg', 810], 7, 48),
    egg('Large cara egg', 295, ['Large cara mayonnaise', 590], ['Large salted cara egg', 445], ['Large century cara egg', 1335], 7, 48),
    ['Wool', 170, [['Wool cloth', LM, 375, 12]]], ['Large wool', 285, [['Large wool cloth', LM, 625, 12]]],
    ['Llama wool', 530, [['Llama yarn', LM, 1165, 12]]], ['Large llama wool', 885, [['Large llama yarn', LM, 1945, 12]]],
    ['Seashroud algae', 410, [['Seashroud yarn', LM, 900, 12]]], ['Large seashroud algae', 675, [['Large seashroud yarn', LM, 1485, 12]]],
    ['Deepvoid ink', 200, [['Black oil', OP, 440, 12]]], ['Large deepvoid ink', 330, [['Large black oil', OP, 725, 12]]],
    ['Black truffle', 620, [['Black truffle oil', OP, 1365, 12]]], ['White truffle', 970, [['White truffle oil', OP, 2135, 12]]],
    ['Gesha coffee bean', 430, [['Gesha coffee', 'Keg', 860, 5], ['Aged gesha coffee', AB, 1720, 48]]],
    ['Large gesha coffee bean', 715, [['Large gesha coffee', 'Keg', 1430, 5], ['Aged large gesha coffee', AB, 2860, 48]]],
  ];
  // The animal each product comes from (the Processing filter lists animals; golden products come from contest winners,
  // Starlet ones from ordinary cows and chickens).
  const ANIMAL_OF = (name) => {
    const n = name.toLowerCase();
    // First match wins: goat/buffalo/mermoo milk before plain milk, duck/quail/... eggs before plain eggs.
    const rules = [['Goat', /goat/], ['Buffalo', /buffalo/], ['Mermoo', /mermoo/], ['Cow', /milk/],
      ['Duck', /duck/], ['Quail', /quail/], ['Ostrich', /ostrich/], ['Carapoultry', /cara egg/], ['Chicken', /egg/],
      ['Llama', /llama/], ['Sheep', /wool/], ['Seashroud', /seashroud/], ['Inkhog', /deepvoid/], ['Pig', /truffle/], ['Luwak', /gesha/]];
    return rules.find(([, re]) => re.test(n))[0];
  };
  const ANIMAL_PRODUCTS = ANIMAL_ROWS.map(([name, sell, ...chains]) => ({
    id: `animal-${slug(name)}`, name, type: 'Animal', sell, chains, seasons: ALL_SEASONS.split(','), group: 'animal', animal: ANIMAL_OF(name),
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

  // Seed crops and seedling fruits (Compare and Processing); the Processing tab adds the other groups.
  const PROCESS_ITEMS = CROPS.concat(SEEDLING_FRUITS).sort((a, b) => a.name.localeCompare(b.name));
  const PROCESS_GROUPS = [
    { id: 'crop', name: 'Crops', items: CROPS },
    { id: 'seedling', name: 'Seedling fruits', items: SEEDLING_FRUITS },
    { id: 'tree', name: 'Fruit trees', tag: 'fruit tree', items: FRUIT_TREES },
    { id: 'oceancrop', name: 'Ocean crops', tag: 'ocean crop', items: OCEAN_CROPS },
    { id: 'forage', name: 'Forageables', tag: 'forageable', items: FORAGEABLES },
    { id: 'ocean', name: 'Ocean finds', tag: 'ocean', items: OCEAN_FINDS },
    { id: 'animal', name: 'Animal products', tag: 'animal', items: ANIMAL_PRODUCTS },
  ];
  const PROCESS_TAB_ITEMS = PROCESS_GROUPS.flatMap((g) => g.items).sort((a, b) => a.name.localeCompare(b.name));

  // Coral Island 1.4 chest order: displayKey ascending, then base item ID descending.
  // None of these inputs uses the custom priorities in DA_ItemStorageSubsystemConfig.
  const CHEST_ITEM_ORDER = [
    // AnimalProduct
    'animal-large-quail-egg animal-quail-egg animal-large-gesha-coffee-bean animal-large-llama-wool animal-large-wool',
    'animal-gesha-coffee-bean animal-llama-wool animal-wool animal-small-starlet-egg animal-large-starlet-milk',
    'animal-large-starlet-egg animal-small-starlet-milk animal-large-buffalo-milk animal-buffalo-milk',
    'animal-large-ostrich-egg animal-ostrich-egg animal-large-seashroud-algae animal-seashroud-algae',
    'animal-large-deepvoid-ink animal-deepvoid-ink animal-large-mermoo-milk animal-mermoo-milk animal-large-cara-egg',
    'animal-cara-egg animal-golden-milk animal-golden-egg animal-large-golden-milk animal-large-golden-egg',
    'animal-white-truffle animal-large-goat-milk animal-large-milk animal-large-duck-egg animal-large-egg',
    'animal-goat-milk animal-milk animal-duck-egg animal-egg animal-black-truffle',
    // Flower
    'fairy-rose orchid cactus-flower blue-dahlia iris lily rose sunflower gardenia ocean-crop-petalia',
    'ocean-crop-marinethorn-blossom ocean-crop-helixpur-blossom ocean-crop-bluebell-blossom poppy snowdrop daisy peony',
    // Fruit
    'snake-fruit avocado watermelon pear lemon tree-olive tree-apple pumpkin cranberry grape papaya dragonfruit jackfruit',
    'tree-peach tree-mango starfruit blackberry pineapple tomato melon blueberry ocean-crop-sea-spud ocean-crop-soka',
    'ocean-crop-goldglow ocean-crop-sproutfruit rambutan banana lychee plum tree-orange tree-durian strawberry',
    // Grain, Herb, Herbs, Mushroom, Resource
    'tree-almond cocoa-bean amaranth barley rice coffee-bean wheat soybean',
    'tea-leaf forage-ginger',
    'forage-matsutake forage-black-trumpet forage-shiitake forage-morel ocean-crop-pink-coralcap',
    'cotton',
    // Scavengeable
    'forage-rose-hip forage-tea-berry forage-coconut-de-mer forage-rafflesia forage-pansy forage-kale',
    'forage-brussel-sprouts forage-black-beauty-eggplant forage-ginseng forage-macapuno-coconut forage-jepun',
    'forage-titan-arum forage-fig forage-lotus forage-celery forage-coral-tall-coconut forage-coconut',
    'forage-white-hibiscus forage-hibiscus forage-larkspur forage-cosmo forage-shallot forage-watercress',
    'forage-mangosteen forage-cherry forage-daffodil forage-violet forage-tulip forage-wasabi forage-canola forage-bamboo-shoot',
    'ocean-gooseneck-barnacle ocean-heart-urchin ocean-red-sea-urchin ocean-sea-grapes ocean-king-scallop',
    'ocean-queen-scallop ocean-olympia-oyster ocean-horse-mussel ocean-geoduck ocean-quahog ocean-green-sea-urchin',
    'ocean-sea-lettuce ocean-kombu ocean-patagonian-scallop ocean-bay-scallop ocean-kumamoto-oyster ocean-blue-oyster',
    'ocean-green-lipped-mussel ocean-razor-clam ocean-purple-urchin ocean-belon-oyster ocean-eastern-oyster',
    'ocean-zebra-mussel ocean-amber-pen-shell ocean-cherrystone-clam ocean-arame ocean-mediterranean-scallop',
    'ocean-duck-mussel ocean-jackknife-clam ocean-steamer-clam ocean-sea-salt ocean-pacific-oyster ocean-blood-clam',
    'ocean-calico-scallop ocean-blue-mussel ocean-sea-mushroom ocean-seaweed ocean-black-sea-urchin',
    // Vegetables
    'garlic sweet-potato taro-root eggplant bok-choy beet artichoke basil okra bell-pepper red-cabbage corn hot-pepper',
    'ocean-crop-bluecole ocean-crop-twinshade-sealeaf ocean-crop-spring-sealeaf ocean-crop-red-reefbud ocean-crop-marinip',
    'ocean-crop-labu lettuce chard cucumber sugarcane peas cauliflower turnip carrot radish potato',
  ].join(' ').split(' ');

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
    // Pumpkin and Taro root wine are 4.5x the crop, not the juice (wiki quality prices); Sweet potato wine is 4.5x the juice.
    pumpkin: [[PICKLES, KIMCHI], [JUICE, Object.assign({}, WINE, { ofRaw: true })]],
    'sweet-potato': [[PICKLES, KIMCHI], [JUICE, WINE]],
    'taro-root': [[PICKLES, KIMCHI], [JUICE, Object.assign({}, WINE, { ofRaw: true })]],
    corn: [[PICKLES, KIMCHI], [JUICE], [fixed('Corn flour', 'Mill', 50, 3)]],
    'hot-pepper': [[PICKLES, KIMCHI], [JUICE], [fixed('Kiracha sauce', 'Mason jar', 70, 6)]],
    soybean: [[fixed('Tempeh', 'Mason jar', 55, 5)], [fixed('Tofu', 'Cheese press', 40, 5)], [fixed('Soybean flour', 'Mill', 40, 12)]],
    sugarcane: [[fixed('Cane nectar', 'Keg', 50, 12)], [fixed('Sugar', 'Mill', 45, 12)], [fixed('Syrup', 'Cheese press', 45, 5)]],
    'coffee-bean': [[fixed('Coffee', 'Keg', 90, 5), { name: 'Aged coffee', machine: 'Aging barrel', mult: 2, hours: 24 }]],
    'tea-leaf': [[fixed('Green tea', 'Keg', 120, 5), { name: 'Kombucha', machine: 'Aging barrel', mult: 2, hours: 24 }]],
    wheat: [[fixed('Beer', 'Keg', 150, 24), { name: 'Aged beer', machine: 'Aging barrel', mult: 3, hours: 72 }], [fixed('Wheat flour', 'Mill', 65, 12)]],
    barley: [[fixed('Barley beer', 'Keg', 255, 12), { name: 'Aged barley beer', machine: 'Aging barrel', mult: 3, hours: 72 }], [fixed('Barley flour', 'Mill', 235, 12)]],
    rice: [[fixed('Sake', 'Keg', 460, 24), { name: 'Aged sake', machine: 'Aging barrel', mult: 3, hours: 72 }], [fixed('Rice flour', 'Mill', 90, 12)], [fixed('Rice vinegar', 'Mason jar', 115, 12)]],
    amaranth: [[fixed('Amaranth flour', 'Mill', 50, 12)]],
    cotton: [[fixed('Cotton cloth', 'Loom', 210, 12)]],
    'cocoa-bean': [[fixed('Chocolate powder', 'Mill', 170, 3)],
      [Object.assign({}, JUICE, { name: 'Cacao fruit juice' }), Object.assign({}, WINE, { name: 'Cacao fruit wine' })]],
  };
  const PROCESSING = Object.fromEntries(PROCESS_ITEMS.map((c) => [c.id, (PROCESS_BY_CROP[c.id] || PROCESS_BY_TYPE[c.type] || [])
    .map((chain) => chain.map((st) => Object.assign({}, st, { name: st.name.replace('{c}', c.name) })))]));

  // Forageables (Fandom machine pages, e.g. Mason jar / Bee house / Dehydrator / Oil press tables). Kegs
  // take no forageables except coconuts; foraged flowers make 2x honey (crop flowers 3x); Titan arum and
  // Rafflesia make black honey, which can't be aged. Chestnut has no artisan product.
  const COCONUT = (c, kaya) => [
    [{ name: '{c} water', machine: 'Keg', mult: 2.2, hours: 12 }, { name: '{c} wine', machine: 'Aging barrel', mult: 4.5, hours: 96 }],
    [{ name: '{c} milk', machine: 'Cheese press', mult: 2.2, hours: 5 }],
    [{ name: '{c} oil', machine: 'Oil press', mult: 2.5, hours: 12 }],
    [{ name: kaya, machine: 'Mason jar', mult: 1.5, add: 15, hours: 7 }],
  ];
  const FORAGE_BY_TYPE = {
    Fruit: [[JAM]],
    Vegetable: [[PICKLES, KIMCHI]],
    Flower: [[{ name: '{c} honey', machine: 'Bee house', mult: 2, hours: 48, note: HONEY.note }, MEAD]],
    'Black flower': [[fixed('{c} black honey', 'Bee house', 2500, 48)]],
    Mushroom: [[{ name: '{c} chips', machine: 'Dehydrator', mult: 2, hours: 10 }]],
  };
  const FORAGE_BY_ID = {
    'forage-coconut': COCONUT('Coconut', 'Kaya jam'),
    'forage-coral-tall-coconut': COCONUT('Coral tall coconut', 'Coral tall kaya jam'),
    'forage-macapuno-coconut': COCONUT('Macapuno coconut', 'Macapuno kaya jam'),
    'forage-coconut-de-mer': COCONUT('Coconut de mer', 'De mer kaya jam'),
    'forage-canola': FORAGE_BY_TYPE.Flower.concat([[fixed('Canola oil', 'Oil press', 75, 12)]]),
    'forage-black-trumpet': [[fixed('Black trumpet chips', 'Dehydrator', 90, 10)]],
    'forage-wasabi': [[Object.assign({}, PICKLES, { hours: 7 }), KIMCHI]],
  };
  // Underwater crops follow the crop rules (Mason jar 7h); Petalia honey is listed at 135, Bluecole kimchi at 3,187.
  const JAM7 = Object.assign({}, JAM, { hours: 7 }), PICKLES7 = Object.assign({}, PICKLES, { hours: 7 });
  const OCEAN_CROP_BY_TYPE = {
    Fruit: [[JAM7], [JUICE, WINE]],
    Vegetable: [[PICKLES7, KIMCHI], [JUICE]],
    Mushroom: [[PICKLES7, KIMCHI], [JUICE], [{ name: 'Coral cap chips', machine: 'Dehydrator', mult: 2, hours: 10 }]],
    Flower: [[HONEY, MEAD]],
  };
  Object.assign(FORAGE_BY_ID, {
    'tree-olive': [[JAM7], [fixed('Olive oil', OP, 250, 12)]],
    'tree-almond': [[fixed('Almond oil', OP, 315, 12)], [fixed('Almond flour', 'Mill', 290, 3)]],
    'ocean-crop-petalia': [[fixed('Petalia honey', 'Bee house', 135, 48), MEAD]],
    'ocean-crop-bluecole': [[PICKLES7, Object.assign({}, KIMCHI, { mult: 3187 / 645, exact: true })], [JUICE]],
  });
  const chainsOf = (c) => FORAGE_BY_ID[c.id]
    || (c.group === 'forage' && FORAGE_BY_TYPE[c.type])
    || (c.group === 'tree' && PROCESS_BY_TYPE[c.type])
    || (c.group === 'oceancrop' && OCEAN_CROP_BY_TYPE[c.type])
    // Dried ocean finds sell for exactly twice the raw item.
    || (c.group === 'ocean' && [[{ name: c.product, machine: c.product === 'Gourmet salt' ? 'Mill' : 'Dehydrator', mult: 2, exact: true, hours: c.product === 'Gourmet salt' ? 3 : 10 }]])
    || (c.chains && c.chains.map((ch) => ch.map(([name, machine, price, hours]) => fixed(name, machine, price, hours))))
    || [];
  for (const g of PROCESS_GROUPS.filter((x) => x.id !== 'crop' && x.id !== 'seedling')) {
    for (const c of g.items) {
      PROCESSING[c.id] = chainsOf(c).map((chain) => chain.map((st) => Object.assign({}, st, { name: st.name.replace('{c}', c.name) })));
    }
  }

  // Watered area excludes the sprinkler's own tile. Lumina sprinklers cover the same areas.
  const SPRINKLERS = [
    { id: 'I', name: 'Sprinkler I (3×3)', tiles: 8 },
    { id: 'II', name: 'Sprinkler II (5×5)', tiles: 24 },
    { id: 'III', name: 'Sprinkler III (9×9)', tiles: 80 },
  ];

  // Farming mastery skills used by the planner (official wiki "Mastery"): Double Crop, a 5% chance of a
  // second item, and Crop Price, +15% sale price. Like Quality Crop, Double Crop is counted for hand
  // harvests only.
  const SKILLS = { doubleCrop: 0.05, cropPrice: 0.15 };

  // Greenhouse (official wiki "Greenhouse"): 14x14 soil tiles, crops grow in any season and regrowing
  // crops keep producing through season changes. Unlocked by completing the Lake Temple's Crop altar.
  const GREENHOUSE = { tiles: 196, days: SEASON_DAYS * SEASONS.length };

  // Lake Temple offerings that take crops (official wiki "Lake Temple", community offering guides).
  // need: how many of the items have to be offered (all, unless a number). Items: [id, qty, min quality]
  // or [null, qty, quality, name] for products. Ids are item ids on the Processing tab.
  const OFFERING_ROWS = [
    ['Crop altar', 'Spring Sesajen', 0, '8 Sugarcane seeds', [['turnip'], ['carrot'], ['daisy'], ['forage-wasabi'], ['forage-morel']]],
    ['Crop altar', 'Summer Sesajen', 0, '8 Tomato seeds', [['blueberry'], ['hot-pepper'], ['sunflower', 1, 'bronze'], ['forage-shallot'], ['forage-hibiscus']]],
    ['Crop altar', 'Fall Sesajen', 0, '8 Barley seeds', [['pumpkin'], ['rice', 1, 'bronze'], ['orchid'], ['forage-black-trumpet'], ['forage-fig']]],
    ['Crop altar', 'Winter Sesajen', 0, '8 Tea seeds', [['forage-brussel-sprouts'], ['forage-kale'], ['forage-rose-hip'], ['snowdrop'], ['tea-leaf', 1, 'bronze']]],
    ['Advanced altar', 'Fruit plant', 5, 'Sprinkler II', [['rambutan', 1, 'silver'], ['tree-durian', 1, 'silver'], ['tree-mango', 1, 'silver'], ['dragonfruit', 1, 'silver'],
      ['tree-apple', 1, 'silver'], ['lemon', 1, 'silver'], ['tree-almond', 1, 'silver'], ['cocoa-bean', 1, 'silver']]],
    ['Rare altar', 'Rare crops', 0, 'Sprinkler III', [['snowdrop', 1, 'osmium'], ['coffee-bean', 1, 'osmium'], ['garlic', 1, 'osmium'], ['cotton', 1, 'osmium'], ['cactus-flower', 1, 'osmium']]],
    ['Guardian altar', 'King Tan', 0, 'King Tan outfit', [[null, 8, 'basic', 'Durian jam'], [null, 8, 'basic', 'Mangosteen jam'], ['lychee', 8], ['tree-mango', 8]]],
  ];
  const OFFERINGS = OFFERING_ROWS.map(([altar, name, need, reward, items]) => ({
    id: slug(`${altar} ${name}`), altar, name, need, reward,
    items: items.map(([id, qty, quality, label]) => ({ id, qty: qty || 1, quality: quality || 'basic', name: label })),
  }));

  // Giant crops (official wiki "Crop"): a 3x3 patch of one of these, fully grown and left unharvested, has a
  // 5% chance to turn into a giant crop. Chopped with an axe it drops 17-21 Basic-quality items.
  const GIANT_CROPS = { ids: ['bell-pepper', 'cotton', 'potato', 'pumpkin', 'red-cabbage', 'starfruit', 'strawberry', 'watermelon'], chance: 0.05, min: 17, max: 21 };

  const DATA = {
    SEASONS, SEASON_DAYS, RANKS, QUALITY_TIERS, QUALITY_ODDS, QUALITY_ODDS_ESTIMATED, SEED_UPGRADES, FERTILIZERS, CROPS, SPRINKLERS, PROCESSING,
    SKILLS, GREENHOUSE, OFFERINGS, GIANT_CROPS,
    CROPS_BY_ID: Object.fromEntries(CROPS.map((c) => [c.id, c])),
    SEEDLING_FRUITS, FORAGEABLES, FRUIT_TREES, PROCESS_ITEMS, PROCESS_GROUPS, PROCESS_TAB_ITEMS, SHOP_ORDER, CHEST_ITEM_ORDER, SHOP_SEED_SEASON,
    PROCESS_ITEMS_BY_ID: Object.fromEntries(PROCESS_TAB_ITEMS.map((c) => [c.id, c])),
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.CIData = DATA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
