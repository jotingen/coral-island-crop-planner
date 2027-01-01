(function () {
  'use strict';

  const D = window.CIData;
  const C = window.CICalc;

  const APP_ID = 'coral-island-crop-planner';
  // Save format version. Bump it whenever saved data changes shape, and add a MIGRATIONS step that
  // turns the previous version's data into the new one (renamed or moved fields, changed meanings).
  // Added fields need no step: normalizeState fills defaults for anything missing.
  const STATE_VERSION = 4;
  // index.html?store=name keeps its data under separate keys (the smoke test uses this, since every
  // file:// page shares one browser storage).
  const KEY_PREFIX = (() => {
    try {
      const st = new URLSearchParams(location.search).get('store');
      return st && /^[\w-]+$/.test(st) ? `coralIslandPlanner-${st}` : 'coralIslandPlanner';
    } catch (e) { return 'coralIslandPlanner'; }
  })();
  const KEY_CURRENT = `${KEY_PREFIX}.current`;
  const KEY_SAVES = `${KEY_PREFIX}.saves`;

  const $ = (sel) => document.querySelector(sel);
  const narrowScreen = window.matchMedia('(max-width: 760px)');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const money = (n) => Math.round(n).toLocaleString();
  const clampInt = (v, min, max, fallback) => {
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const SEASON_ABBR = { spring: 'Sp', summer: 'Su', fall: 'Fa', winter: 'Wi' };

  const PRODUCE_SORTS = [
    ['name', 'Crop name'], ['sales', 'Sales (highest first)'],
  ];
  const PROCESS_SORTS = [
    ['name', 'Crop name'], ['pct', 'Best % gain'], ['gold', 'Most gold gained'], ['chest', 'Chest Auto-sort'],
  ];
  const PROCESS_MACHINE_ENTRIES = [...new Set(Object.values(D.PROCESSING).flat(2).map((st) => st.machine))]
    .sort((a, b) => a.localeCompare(b)).map((name) => [name, name]);

  // ---------- State ----------

  function defaultState() {
    const s = {
      app: APP_ID,
      version: STATE_VERSION,
      name: 'My farm',
      settings: { rank: 'B', seedUpgrade: 'silver', seedlingUpgrade: 'bronze', saplingUpgrade: 'basic', replant: true, reapplyFertilizer: true, qualitySkill: false, doubleCrop: false, cropPrice: false, refills: 1 },
      process: { quality: 'all', sort: 'pct', bestOnly: false, hideSeasons: [], hideCrops: [], hideMachines: [] },
      greenhouse: { goal: 'gold', sprinkler: 'III', fill: 'best', stagger: true, treesFirst: false, symmetryX: false, symmetryY: false, kinds: { crop: true, fruit: true, tree: true }, exclude: [], supply: [], showLocked: false },
      offerings: { done: [] },
      farm: { groups: [defaultGroup('III', 5, 3)], sprinklers: [], auto: defaultAuto(), start: defaultStart(), shop: defaultShop(), fruit: defaultFruit(),
        produceSales: Object.fromEntries(D.QUALITY_TIERS.map(({ id }) => [id, id === 'osmium' ? 'best' : 'raw'])),
        produceSort: 'name', produceGroupBySeason: false,
        view: 'spring', mapMode: 'bulk', mapDay: 1, mapRest: false, guideMode: 'bulk', today: { season: 'spring', day: 1 } },
    };
    syncGrid(s.farm);
    return s;
  }

  // goal: focus (see GOALS). minYield: meet `min`, per crop per season expected items of each quality.
  function defaultAuto() {
    return { sfh: true, fertilizer: 'best', goal: 'profit', valueBy: 'raw', coverAll: true, minYield: false, fillFrom: 'top', yearlyBreakEven: false, yearlySavings: true, selfFund: true, carry: false, syncAsap: false, fillAll: true, min: { basic: 0, bronze: 0, silver: 0, gold: 0, osmium: 0 } };
  }

  const GOALS = ['profit', 'labor', 'even'];
  // Offering items the player has ticked as offered: '<offering id>:<item index>'.
  // Greenhouse crops: land crops and fruit plants.
  const GH_MAX_SUPPLY = 12;
  const ghCropById = (id) => (typeof id === 'string' && (D.CROPS_BY_ID[id] || D.SEEDLING_FRUITS.find((f) => f.id === id) || D.FRUIT_TREES.find((f) => f.id === id))) || null;
  const GH_GOALS = ['gold', 'each', 'even', 'supply'];
  const GH_KINDS = ['crop', 'fruit', 'tree'];
  const OFFER_KEYS = new Set(D.OFFERINGS.flatMap((o) => o.items.map((_, i) => `${o.id}:${i}`)));
  const FILL_FROM = ['corner', 'top', 'center', 'bottom'];
  // Quality tiers, in produce() order after the item total.
  const MIN_KEYS = ['basic', 'bronze', 'silver', 'gold', 'osmium'];
  const MIN_LABEL = { basic: 'basic', bronze: 'bronze', silver: 'silver', gold: 'gold', osmium: 'osmium' };
  // Safety margin for random quality (rolled per item). Planned yields aim for a 95% chance of
  // reaching each minimum (count variance <= its mean) and at least +10%. Sales are counted at the
  // 95% low end of their spread and at most 95% of the average.
  const SAFE_Z = 1.645;
  const safeMin = (m) => (m > 0 ? Math.ceil(Math.max(m * 1.1, (SAFE_Z / 2 + Math.sqrt((SAFE_Z * SAFE_Z) / 4 + m)) ** 2) - 1e-9) : 0);
  const safeRev = (rev, v) => Math.max(0, Math.min(rev * 0.95, rev - SAFE_Z * Math.sqrt(v || 0)));
  const minsOf = (a) => [0].concat(MIN_KEYS.map((k) => (a.minYield ? a.min[k] : 0)));

  // 'running': the farm has run for years (steady-state year). 'fresh': nothing is in the ground
  // before `season` day `day` (new farm or rebuilt layout), so nothing carries into that season.
  // gold: gold to spend on the start season's supplies (fresh start only; 0 = no limit).
  function defaultStart() {
    return { mode: 'fresh', season: 'fall', day: 1, gold: 0, goldFor: 'bulk', prebuy: false };
  }

  // Seedling plots for fruit plants (2x2, separate from the sprinklers). picks: fruit per pair of seasons, keyed by the
  // first season ('best' = most profit at your rank). rotation: which pairs share the plots over a year.
  function defaultFruit() {
    return { plots: 0, fertilizer: 'none', rotation: 'best', picks: Object.fromEntries(D.SEASONS.map((s) => [s, 'best'])) };
  }
  const FRUIT_ROTATIONS = { spring: ['spring', 'fall'], summer: ['summer', 'winter'] };

  // computer: Sturdy computer orders arrive within seconds regardless of shop hours.
  function defaultShop() {
    return { computer: false, festivalsClosed: true, view: 'bulk' };
  }

  function defaultGroup(type = 'III', cols = 1, rows = 1) {
    return { id: newId(), cols, rows, type };
  }

  const MAP_VIEWS = D.SEASONS.concat(['year']);
  const GRID_MAX = 20;
  const GROUP_MAX = 10;
  const colLetter = (x) => String.fromCharCode(65 + x);
  const posLabel = (x, y) => `${colLetter(x)}${y + 1}`;

  // Make the sprinkler list match the groups (group order, then row-major). Existing sprinklers keep
  // their settings by group and position; new cells get the group type and the farm-wide SFH/fertilizer.
  function syncGrid(farm) {
    const byPos = new Map(farm.sprinklers.map((sp) => [`${sp.g},${sp.x},${sp.y}`, sp]));
    const multi = farm.groups.length > 1;
    const out = [];
    farm.groups.forEach((grp, gi) => {
      for (let y = 0; y < grp.rows; y++) {
        for (let x = 0; x < grp.cols; x++) {
          let sp = byPos.get(`${grp.id},${x},${y}`);
          if (!sp) {
            sp = defaultSprinkler(grp.type, '');
            Object.assign(sp, { g: grp.id, x, y, sfh: farm.auto.sfh });
            for (const s of D.SEASONS) sp.seasons[s].fertilizer = farm.auto.fertilizer === 'best' ? 'none' : farm.auto.fertilizer;
          }
          sp.name = multi ? `${gi + 1}-${posLabel(x, y)}` : posLabel(x, y);
          const t = D.SPRINKLERS.find((st) => st.id === grp.type);
          Object.assign(sp, { type: t.id, tiles: t.tiles, sfh: farm.auto.sfh });
          out.push(sp);
        }
      }
    });
    farm.sprinklers = out;
  }

  function defaultSprinkler(type, name) {
    const t = D.SPRINKLERS.find((x) => x.id === type) || D.SPRINKLERS[2];
    return {
      id: newId(), name, type: t.id, tiles: t.tiles, sfh: true, off: false, g: '', x: 0, y: 0,
      seasons: Object.fromEntries(D.SEASONS.map((s) => [s, { cropId: '', fertilizer: 'none', fillerId: '', starters: [], span: false, cut: false }])),
    };
  }

  function normalizeSprinkler(raw) {
    const sp = defaultSprinkler(raw.type, '');
    if (typeof raw.id === 'string') sp.id = raw.id;
    if (typeof raw.g === 'string') sp.g = raw.g;
    sp.x = clampInt(raw.x, 0, GRID_MAX - 1, 0);
    sp.y = clampInt(raw.y, 0, GRID_MAX - 1, 0);
    sp.tiles = clampInt(raw.tiles, 1, 80, sp.tiles);
    if (typeof raw.sfh === 'boolean') sp.sfh = raw.sfh;
    sp.off = raw.off === true;
    const rs = raw.seasons || {};
    for (const s of D.SEASONS) {
      const v = rs[s] || {};
      const crop = D.CROPS_BY_ID[v.cropId];
      if (crop && crop.seasons.includes(s)) sp.seasons[s].cropId = v.cropId;
      if (D.FERTILIZERS.some((f) => f.id === v.fertilizer)) sp.seasons[s].fertilizer = v.fertilizer;
      if (D.CROPS_BY_ID[v.fillerId]) sp.seasons[s].fillerId = v.fillerId;
      if (Array.isArray(v.starters)) {
        sp.seasons[s].starters = v.starters.filter((id) => { const c = D.CROPS_BY_ID[id]; return c && !c.regrow && c.seasons.includes(s); }).slice(0, 8);
      }
      sp.seasons[s].span = v.span === true;
      sp.seasons[s].cut = v.cut === true;
    }
    return sp;
  }

  // Merge untrusted saved/imported data onto defaults, keeping only valid values.
  function normalizeState(raw) {
    const s = defaultState();
    if (!raw || typeof raw !== 'object') return s;
    if (typeof raw.name === 'string' && raw.name.trim()) s.name = raw.name.trim().slice(0, 60);

    const rs = raw.settings || {};
    if (D.RANKS.includes(rs.rank)) s.settings.rank = rs.rank;
    if (D.SEED_UPGRADES.some((u) => u.id === rs.seedUpgrade)) s.settings.seedUpgrade = rs.seedUpgrade;
    if (D.SEED_UPGRADES.some((u) => u.id === rs.seedlingUpgrade)) s.settings.seedlingUpgrade = rs.seedlingUpgrade;
    if (D.SEED_UPGRADES.some((u) => u.id === rs.saplingUpgrade)) s.settings.saplingUpgrade = rs.saplingUpgrade;
    for (const k of ['replant', 'reapplyFertilizer', 'qualitySkill', 'doubleCrop', 'cropPrice']) if (typeof rs[k] === 'boolean') s.settings[k] = rs[k];
    s.settings.refills = clampInt(rs.refills, 1, 24, 1);

    const rp = raw.process || {};
    if (rp.quality === 'all' || D.QUALITY_TIERS.some((q) => q.id === rp.quality)) s.process.quality = rp.quality;
    if (PROCESS_SORTS.some(([key]) => key === rp.sort)) s.process.sort = rp.sort;
    s.process.bestOnly = rp.bestOnly === true;
    if (Array.isArray(rp.hideSeasons)) s.process.hideSeasons = rp.hideSeasons.filter((x) => D.SEASONS.includes(x));
    if (Array.isArray(rp.hideCrops)) s.process.hideCrops = rp.hideCrops.filter((x) => D.PROCESS_ITEMS_BY_ID[x]);
    if (Array.isArray(rp.hideMachines)) s.process.hideMachines = rp.hideMachines.filter((x) => PROCESS_MACHINE_ENTRIES.some(([name]) => name === x));

    const rg = raw.greenhouse || {};
    if (GH_GOALS.includes(rg.goal)) s.greenhouse.goal = rg.goal;
    if (D.SPRINKLERS.some((x) => x.id === rg.sprinkler)) s.greenhouse.sprinkler = rg.sprinkler;
    if (rg.fill === 'best' || rg.fill === 'none' || ghCropById(rg.fill)) s.greenhouse.fill = rg.fill;
    if (typeof rg.stagger === 'boolean') s.greenhouse.stagger = rg.stagger;
    s.greenhouse.treesFirst = rg.treesFirst === true;
    s.greenhouse.symmetryX = typeof rg.symmetryX === 'boolean' ? rg.symmetryX : rg.symmetry === true;
    s.greenhouse.symmetryY = typeof rg.symmetryY === 'boolean' ? rg.symmetryY : rg.symmetry === true;
    if (rg.kinds && typeof rg.kinds === 'object') GH_KINDS.forEach((k) => { if (typeof rg.kinds[k] === 'boolean') s.greenhouse.kinds[k] = rg.kinds[k]; });
    if (Array.isArray(rg.exclude)) s.greenhouse.exclude = [...new Set(rg.exclude.filter((id) => ghCropById(id)))];
    if (Array.isArray(rg.supply)) s.greenhouse.supply = rg.supply.filter((e) => e && ghCropById(e.id)).slice(0, GH_MAX_SUPPLY)
      .map((e) => ({ id: e.id, perSeason: clampInt(e.perSeason, 1, 99999, 100) }));
    s.greenhouse.showLocked = rg.showLocked === true;
    const ro = raw.offerings || {};
    if (Array.isArray(ro.done)) s.offerings.done = [...new Set(ro.done.filter((k) => typeof k === 'string' && OFFER_KEYS.has(k)))];

    // Fertilizer costs are Sam's fixed prices; costs stored by older saves are ignored.
    const rfarm = raw.farm || {};
    const produceSort = rfarm.produceSort ?? rfarm.produceView;
    if (PRODUCE_SORTS.some(([key]) => key === produceSort)) s.farm.produceSort = produceSort;
    s.farm.produceGroupBySeason = typeof rfarm.produceGroupBySeason === 'boolean'
      ? rfarm.produceGroupBySeason : rfarm.produceView === 'season';
    for (const { id } of D.QUALITY_TIERS) {
      const rule = rfarm.produceSales?.[id];
      if (C.PRODUCE_SALE_RULES.some(([key]) => key === rule)) s.farm.produceSales[id] = rule;
    }
    const ra = rfarm.auto || {};
    if (typeof ra.sfh === 'boolean') s.farm.auto.sfh = ra.sfh;
    if (typeof ra.coverAll === 'boolean') s.farm.auto.coverAll = ra.coverAll;
    if (typeof ra.selfFund === 'boolean') s.farm.auto.selfFund = ra.selfFund;
    if (typeof ra.yearlyBreakEven === 'boolean') s.farm.auto.yearlyBreakEven = ra.yearlyBreakEven;
    if (typeof ra.yearlySavings === 'boolean') s.farm.auto.yearlySavings = ra.yearlySavings;
    if (typeof ra.carry === 'boolean') s.farm.auto.carry = ra.carry;
    if (typeof ra.syncAsap === 'boolean') s.farm.auto.syncAsap = ra.syncAsap;
    if (typeof ra.fillAll === 'boolean') s.farm.auto.fillAll = ra.fillAll;
    if (ra.fertilizer === 'best' || D.FERTILIZERS.some((f) => f.id === ra.fertilizer)) s.farm.auto.fertilizer = ra.fertilizer;
    if (GOALS.includes(ra.goal)) s.farm.auto.goal = ra.goal;
    // Older saves: minimum yields was a layout mode, and 'Best return on seed cost' / 'Every crop once a
    // year' are now covered by the funding rules and Grow every crop.
    if (typeof ra.minYield === 'boolean') s.farm.auto.minYield = ra.minYield;
    else if (ra.goal === 'minYield') s.farm.auto.minYield = true;
    if (ra.goal === 'oneEach') s.farm.auto.coverAll = true;
    if (ra.valueBy === 'raw' || ra.valueBy === 'processed') s.farm.auto.valueBy = ra.valueBy;
    if (FILL_FROM.includes(ra.fillFrom)) s.farm.auto.fillFrom = ra.fillFrom;
    for (const k of MIN_KEYS) s.farm.auto.min[k] = clampInt((ra.min || {})[k], 0, 100000, 0);
    if (MAP_VIEWS.includes(rfarm.view)) s.farm.view = rfarm.view;
    if (rfarm.mapMode === 'daily') s.farm.mapMode = 'daily';
    if (rfarm.guideMode === 'daily') s.farm.guideMode = 'daily';
    s.farm.mapDay = clampInt(rfarm.mapDay, 1, D.SEASON_DAYS, 1);
    s.farm.mapRest = rfarm.mapRest === true;
    const rtd = rfarm.today || {};
    if (D.SEASONS.includes(rtd.season)) s.farm.today.season = rtd.season;
    s.farm.today.day = clampInt(rtd.day, 1, D.SEASON_DAYS, 1);
    const rst = rfarm.start || {};
    if (rst.mode === 'running' || rst.mode === 'fresh') s.farm.start.mode = rst.mode;
    if (D.SEASONS.includes(rst.season)) s.farm.start.season = rst.season;
    s.farm.start.day = clampInt(rst.day, 1, D.SEASON_DAYS, 1);
    s.farm.start.gold = clampInt(rst.gold, 0, 1e9, 0);
    if (rst.goldFor === 'bulk' || rst.goldFor === 'firstDay') s.farm.start.goldFor = rst.goldFor;
    s.farm.start.prebuy = rst.prebuy === true;
    const rfr = rfarm.fruit || {};
    s.farm.fruit.plots = clampInt(rfr.plots, 0, 1000, 0);
    if (rfr.fertilizer === 'best' || D.FERTILIZERS.some((f) => f.id === rfr.fertilizer)) s.farm.fruit.fertilizer = rfr.fertilizer;
    if (rfr.rotation === 'best' || FRUIT_ROTATIONS[rfr.rotation]) s.farm.fruit.rotation = rfr.rotation;
    for (const season of D.SEASONS) {
      const v = (rfr.picks || {})[season];
      if (v === 'none' || D.SEEDLING_FRUITS.some((f) => f.id === v && f.seasons[0] === season)) s.farm.fruit.picks[season] = v;
    }
    const rshop = rfarm.shop || {};
    for (const k of ['computer', 'festivalsClosed']) if (typeof rshop[k] === 'boolean') s.farm.shop[k] = rshop[k];
    if (rshop.view === 'trips') s.farm.shop.view = 'trips';
    const okType = (t) => D.SPRINKLERS.some((x) => x.id === t);
    const sps = Array.isArray(rfarm.sprinklers)
      ? rfarm.sprinklers.filter((x) => x && typeof x === 'object').slice(0, GROUP_MAX * GRID_MAX * GRID_MAX).map(normalizeSprinkler)
      : [];
    const groups = (Array.isArray(rfarm.groups) ? rfarm.groups : [])
      .filter((g) => g && typeof g === 'object' && typeof g.id === 'string')
      .slice(0, GROUP_MAX)
      .map((g) => ({ id: g.id, cols: clampInt(g.cols, 1, GRID_MAX, 1), rows: clampInt(g.rows, 1, GRID_MAX, 1), type: okType(g.type) ? g.type : 'III' }));
    if (groups.length) s.farm.groups = groups;
    s.farm.sprinklers = sps;
    syncGrid(s.farm);
    return s;
  }


  // MIGRATIONS[n] upgrades raw version-n data to version n + 1 (it may change the object in place).
  // Version 1: every save made before versions were checked. Its fields are a subset of version 2's.
  const MIGRATIONS = {
    1: (raw) => raw,
    2: (raw) => {
      // Older saves stored the old sell-value defaults alongside user-entered costs.
      const ferts = raw.fertilizers;
      if (ferts?.fert1?.cost === 7) delete ferts.fert1;
      if (ferts?.fert2?.cost === 22) delete ferts.fert2;
      return raw;
    },
    3: (raw) => {
      // Fertilizer III was removed; keep the quality-fertilizer intent by moving to Fertilizer II.
      const swap = (o) => { if (o && o.fertilizer === 'fert3') o.fertilizer = 'fert2'; };
      swap(raw.compare);
      swap(raw.farm?.auto);
      swap(raw.farm?.fruit);
      for (const sp of Array.isArray(raw.farm?.sprinklers) ? raw.farm.sprinklers : []) {
        for (const v of Object.values(sp?.seasons || {})) swap(v);
      }
      if (raw.fertilizers) delete raw.fertilizers.fert3;
      return raw;
    },
  };

  // Version a raw save says it is; data without one predates versioning.
  const versionOf = (raw) => (raw && Number.isInteger(raw.version) && raw.version >= 1 ? raw.version : 1);

  // Upgrade raw saved/imported data to the current format, then validate it.
  function readState(raw) {
    if (!raw || typeof raw !== 'object') return normalizeState(raw);
    let data = JSON.parse(JSON.stringify(raw));
    for (let v = versionOf(raw); v < STATE_VERSION; v++) data = MIGRATIONS[v](data) || data;
    return normalizeState(data);
  }

  // ---------- Storage ----------

  const storageOk = (() => {
    try {
      localStorage.setItem('__ci_test', '1');
      localStorage.removeItem('__ci_test');
      return true;
    } catch (e) {
      return false;
    }
  })();

  function readJson(key, fallback) {
    if (!storageOk) return fallback;
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    if (!storageOk) return false;
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      setStatus('Could not save to browser storage: ' + e.message, true);
      return false;
    }
  }

  const getSaves = () => readJson(KEY_SAVES, {}) || {};
  const KEY_SAVES_BACKUP = (v) => `${KEY_SAVES}.backup-v${v}`;

  // Bring saved farms made by older versions up to the current format. The originals are kept once
  // per old version under KEY_SAVES_BACKUP(v). Saves from a newer version are left alone.
  function upgradeSaves() {
    if (!storageOk) return;
    const saves = getSaves();
    const old = Object.keys(saves).filter((n) => saves[n] && versionOf(saves[n].state) < STATE_VERSION);
    if (!old.length) return;
    for (const v of new Set(old.map((n) => versionOf(saves[n].state)))) {
      if (readJson(KEY_SAVES_BACKUP(v), null) == null) writeJson(KEY_SAVES_BACKUP(v), saves);
    }
    const upgraded = Object.assign({}, saves);
    for (const n of old) upgraded[n] = Object.assign({}, saves[n], { state: readState(saves[n].state) });
    writeJson(KEY_SAVES, upgraded);
  }
  const persist = () => writeJson(KEY_CURRENT, state);

  let statusTimer;
  function setStatus(msg, sticky) {
    const el = $('#status');
    el.textContent = msg;
    clearTimeout(statusTimer);
    if (!sticky) statusTimer = setTimeout(() => { el.textContent = ''; }, 3500);
  }

  // ---------- Helpers ----------

  upgradeSaves();
  const savedCurrent = readJson(KEY_CURRENT, null);
  let state = readState(savedCurrent);
  if (savedCurrent && versionOf(savedCurrent) < STATE_VERSION) persist();

  function fertilizer(id) {
    const base = D.FERTILIZERS.find((f) => f.id === id) || D.FERTILIZERS[0];
    return { id: base.id, name: base.name, kind: base.kind, cost: base.cost };
  }

  const options = (items, selected) => items.map(([v, label]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const seasonOptions = (sel) => options(D.SEASONS.map((s) => [s, cap(s)]), sel);
  const fertOptions = (sel, sfh = false, best = false) => options(
    (best ? [['best', 'Best (compare all)']] : []).concat(D.FERTILIZERS.map((f) => [f.id, f.name])),
    sel,
  );
  // Machines needed to turn the farm's expected harvest into each crop's best product (for reference;
  // sales are counted raw). A machine is loaded `refills` times a day, so each item holds it for its
  // processing time rounded up to the next load.
  let stationsOpen = false;
  function stationsTable(all) {
    const slot = 24 / state.settings.refills;
    const seasons = seasonsShown();
    const need = new Map(); // machine -> season -> machine-days
    const items = new Map(); // product name -> count over the year
    const add = (r, season, tiles) => {
      const n = produce(r, season)[0] * tiles;
      if (!n) return;
      for (const st of r.procPlan.steps) {
        const m = need.get(st.machine) || {};
        m[season] = (m[season] || 0) + n * Math.ceil(st.hours / slot - 1e-9) * slot / 24;
        need.set(st.machine, m);
      }
      if (r.procPlan.steps.length) {
        const last = r.procPlan.steps[r.procPlan.steps.length - 1].name.replace('{c}', r.crop.name);
        items.set(last, (items.get(last) || 0) + n);
      }
    };
    for (const { sp, rows } of all) {
      for (const row of rows) {
        if (row.kind !== 'start' && row.kind !== 'cont') continue;
        add(row.r, row.season, sp.tiles);
        if (row.filler) add(row.filler.r, row.season, sp.tiles);
        for (const x of row.starters || []) add(x.r, row.season, sp.tiles);
      }
    }
    if (curSeed) for (const lot of curSeed.lots) for (const row of lot.rows) if (row.kind !== 'empty') add(row.r, row.season, lot.plots * row.r.itemsPerHarvest);
    const intro = `<p class="hint">Machines to turn the expected harvest into each crop's most valuable product (see the Processing tab), with each machine loaded ${state.settings.refills}&times; a day (a job waits for the next load; change this in the settings bar). The season columns keep up within that season and <strong>Each season</strong> is the most any season needs; <strong>Year</strong> clears the whole year's harvest by the end of the year, with stock waiting between seasons. Aging barrels run twice as fast in a shed or cellar, which would halve their count. Sales and profits above are for raw crops, so processing adds to them.</p>`;
    if (!need.size) return `<details class="guide stations"${stationsOpen ? ' open' : ''}><summary>Processing stations needed</summary>${intro}<p class="hint">No planted crop is worth more processed.</p></details>`;
    const days = D.SEASON_DAYS;
    const rowsHtml = [...need.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([machine, s]) => {
      const year = seasons.reduce((t, x) => t + (s[x] || 0), 0);
      return `<tr><th class="left">${esc(machine)}</th>${seasons.map((x) => `<td>${s[x] ? Math.ceil(s[x] / days - 1e-9) : ''}</td>`).join('')}
        <td><strong>${Math.max(...seasons.map((x) => Math.ceil((s[x] || 0) / days - 1e-9)))}</strong></td><td>${Math.ceil(year / (days * seasons.length) - 1e-9)}</td></tr>`;
    }).join('');
    const products = [...items.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${esc(name)} ${money(n)}`).join(', ');
    return `<details class="guide stations"${stationsOpen ? ' open' : ''}><summary>Processing stations needed</summary>${intro}
      <table class="data narrow"><thead><tr><th class="left">Machine</th>${seasons.map((x) => `<th>${cap(x)}</th>`).join('')}<th>Each season</th><th>Year</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <p class="hint">Products per year: ${products}.</p></details>`;
  }

  const signClass = (n) => (n < 0 ? 'neg' : n > 0 ? 'pos' : '');
  // Ticked Farming skills that only work on hand harvests (Auto SFH harvests don't trigger them).
  const handSkills = () => {
    const names = [state.settings.qualitySkill && 'Quality Crop', state.settings.doubleCrop && 'Double Crop'].filter(Boolean);
    return names.length ? `${names.join(' and ')} skill${names.length > 1 ? 's' : ''}` : '';
  };

  // ---------- Settings ----------

  function renderSettings() {
    $('#farmName').value = state.name;
    $('#setRank').innerHTML = options(D.RANKS.map((r) => [r, r]), state.settings.rank);
    $('#setSeedUpgrade').innerHTML = options(D.SEED_UPGRADES.map((u) => [u.id, u.name]), state.settings.seedUpgrade);
    $('#setSeedlingUpgrade').innerHTML = options(D.SEED_UPGRADES.map((u) => [u.id, u.name]), state.settings.seedlingUpgrade);
    $('#setSaplingUpgrade').innerHTML = options(D.SEED_UPGRADES.map((u) => [u.id, u.name]), state.settings.saplingUpgrade);
    $('#setReplant').checked = state.settings.replant;
    $('#setReapply').checked = state.settings.reapplyFertilizer;
    $('#setQualitySkill').checked = state.settings.qualitySkill;
    $('#setDoubleCrop').checked = state.settings.doubleCrop;
    $('#setCropPrice').checked = state.settings.cropPrice;
    $('#setRefills').value = state.settings.refills;
  }

  function bindSettings() {
    const on = (sel, fn) => $(sel).addEventListener('change', (e) => { fn(e.target); persist(); renderData(); });
    on('#setRank', (t) => { state.settings.rank = t.value; });
    on('#setSeedUpgrade', (t) => { state.settings.seedUpgrade = t.value; });
    on('#setSeedlingUpgrade', (t) => { state.settings.seedlingUpgrade = t.value; });
    on('#setSaplingUpgrade', (t) => { state.settings.saplingUpgrade = t.value; });
    on('#setReplant', (t) => { state.settings.replant = t.checked; });
    on('#setReapply', (t) => { state.settings.reapplyFertilizer = t.checked; });
    on('#setQualitySkill', (t) => { state.settings.qualitySkill = t.checked; });
    on('#setDoubleCrop', (t) => { state.settings.doubleCrop = t.checked; });
    on('#setCropPrice', (t) => { state.settings.cropPrice = t.checked; });
    on('#setRefills', (t) => { state.settings.refills = clampInt(t.value, 1, 24, 1); t.value = state.settings.refills; });
    $('#farmName').addEventListener('change', (e) => { state.name = e.target.value.trim().slice(0, 60) || 'My farm'; e.target.value = state.name; persist(); });
  }

  // Fruit trees: permanent, so compared per year rather than per planting. Quality uses the Sapling
  // upgrade (no fertilizer); the Quality Crop skill applies as they're harvested by hand.
  function renderTrees() {
    const set = state.settings;
    const skill = (set.doubleCrop ? 1 + D.SKILLS.doubleCrop : 1) * (set.cropPrice ? 1 + D.SKILLS.cropPrice : 1);
    const rows = D.FRUIT_TREES.map((t) => {
      const fruits = t.harvestDays.length * t.yield;
      const price = C.expectedPrice(t.sell, set.saplingUpgrade, 'none', set.qualitySkill) * skill;
      const plan = C.sellPlan(t.id, 'best');
      const procPrice = C.expectedPrice(plan.prices, set.saplingUpgrade, 'none', set.qualitySkill) * skill;
      const sales = fruits * price;
      return { t, fruits, sales, proc: fruits * procPrice, product: plan.steps.length ? plan.steps[plan.steps.length - 1].name : 'raw', locked: !C.rankAllows(t.rank, set.rank) };
    }).sort((a, b) => b.sales - a.sales || a.t.name.localeCompare(b.t.name));
    $('#treeTable tbody').innerHTML = rows.map(({ t, fruits, sales, proc, product, locked }) => `<tr class="${locked ? 'locked' : ''}">
        <td>${procLink(t)}</td><td>${cap(t.seasons[0])}</td><td>${t.rank}</td><td>${money(t.seed)}</td>
        <td>${t.harvestDays.length} <span class="hint">×${t.yield}</span> = ${fruits}</td>
        <td>${money(sales)}</td><td>${money(proc)}<div class="hint">${esc(product)}</div></td>
        <td>${(t.seed / sales).toFixed(1)}</td><td>${(sales / t.areaTiles).toFixed(1)}</td>
      </tr>`).join('');
  }

  // ---------- Farm (sprinklers) ----------

  const allowedCrops = () => D.CROPS.filter((c) => C.rankAllows(c.rank, state.settings.rank));
  // Seeds Sam sells in one season only (e.g. Lily in Summer) can be planted in another season only if
  // they could be bought ahead: a running farm buys them the season they're sold, a fresh start only
  // when that season comes earlier in its plan (e.g. starting Summer 28 to plant Lily in Fall), or
  // with "Seeds bought before the start" (start.prebuy) on.
  const soldEarlier = (sold, season) => planOrder().indexOf(sold) < planOrder().indexOf(season);
  function seedBuyable(crop, season) {
    const sold = D.SHOP_SEED_SEASON[crop.id];
    if (!sold || sold === season || !freshStart() || state.farm.start.prebuy) return true;
    return soldEarlier(sold, season);
  }
  const plantable = (crop, season) => crop.seasons.includes(season) && seedBuyable(crop, season);
  // Sprinklers that are planted: turned-off ones (blocked spots) are left out of plans and totals.
  const activeSps = () => state.farm.sprinklers.filter((sp) => !sp.off);

  // Auto SFH replants and fertilizes every fresh seed, so those are always on for SFH sprinklers.
  function farmOpts(sp, fertId) {
    return {
      tiles: sp.tiles,
      fertilizer: fertilizer(fertId),
      seedUpgrade: state.settings.seedUpgrade,
      replant: sp.sfh || state.settings.replant,
      reapplyFertilizer: sp.sfh || state.settings.reapplyFertilizer,
      qualitySkill: !sp.sfh && state.settings.qualitySkill,
      doubleCrop: !sp.sfh && state.settings.doubleCrop,
      cropPrice: state.settings.cropPrice,
      valueBy: state.farm.auto.valueBy,
    };
  }
  // Gold a run is worth to auto-plan: raw sales, or every item made into its best product.
  const pickValue = (r) => (state.farm.auto.valueBy === 'processed' ? r.procProfit : r.profit);

  // Fresh start: only the start season begins on the start day; the rest keep their usual cadence.
  const freshStart = () => state.farm.start.mode === 'fresh';
  const firstDay = (season) => (freshStart() && season === state.farm.start.season ? state.farm.start.day : 1);
  // Seasons in planning order, wrapping from Winter to Spring. Crops may carry on into later seasons of
  // this order but not past its end. A fresh start plans from its start season, a running farm from Spring.
  function planOrder() {
    const i = freshStart() ? D.SEASONS.indexOf(state.farm.start.season) : 0;
    return D.SEASONS.slice(i).concat(D.SEASONS.slice(0, i));
  }
  const seasonsShown = () => (freshStart() ? planOrder() : D.SEASONS);
  const seasonsLeft = (season) => 4 - planOrder().indexOf(season);
  const nextSeason = (season) => D.SEASONS[(D.SEASONS.indexOf(season) + 1) % 4];
  const prevSeason = (season) => D.SEASONS[(D.SEASONS.indexOf(season) + 3) % 4];

  // Regrowing crops (Hot pepper) carry on into their next season. Single-harvest crops that also grow in
  // the next season (e.g. Snowdrop, Winter -> Spring) only do so when `span` is set for that planting,
  // so sprinklers otherwise keep the usual season cadence.
  // Seasons whose crops are pulled up at the end while auto-plan runs, so nothing carries into a season
  // that should match the yearly plan (fund.sync) except what the yearly plan carries into it.
  let cutSeasons = new Set();
  // cut: pulled up at the end of the season, like the yearly plan does (see cutSeasons).
  const maxSeasonsFor = (crop, season, span, cut = cutSeasons.has(season)) => (!cut && (crop.regrow || span) ? seasonsLeft(season) : 1);
  const canSpan = (crop, season) => !crop.regrow && !cutSeasons.has(season) && C.lifeSeasons(crop, season, seasonsLeft(season)).length > 1;

  // Sequential crops: single-harvest crops grown one after another before a sprinkler's main crop, each
  // planted once on the previous one's harvest day. Crops that regrow only ever go last (as the main
  // crop), so nothing has to be pulled up. Returns the runs and the day the main crop goes in.
  function starterRuns(ids, season, opts) {
    const runs = [];
    let day = firstDay(season);
    for (const id of ids || []) {
      const crop = D.CROPS_BY_ID[id];
      if (!crop || crop.regrow || !plantable(crop, season)) continue;
      const r = C.simulate(crop, Object.assign({}, opts, { season, day, maxSeasons: 1, replant: false }));
      if (!r.harvestDays.length) continue;
      runs.push({ crop, r });
      day = r.harvestDays[0];
    }
    return { runs, day };
  }

  // Scores a crop started on the first day of `season` (after its sequential crops, if any). Visits = days
  // you must act: one SFH load per crop (finisher seeds go in at the same time), or every plant/harvest day
  // when tending by hand.
  function candidate(crop, season, opts, sfh, span = false, starters = [], cut = cutSeasons.has(season)) {
    const st = starterRuns(starters, season, opts);
    const r = C.simulate(crop, Object.assign({ season, day: st.day, maxSeasons: maxSeasonsFor(crop, season, span, cut) }, opts));
    if (!r.harvestDays.length) return null;
    const filler = C.fillerOptions(r, allowedCrops(), opts, seedBuyable)[0] || null;
    const runs = st.runs.map((x) => x.r).concat([r], filler ? [filler.r] : []);
    const gold = runs.reduce((t, x) => t + pickValue(x), 0);
    const acts = (x) => new Set(x.plantDays.concat(x.harvestDays)).size;
    const visits = sfh ? 1 : runs.reduce((t, x) => t + acts(x), 0);
    const goal = state.farm.auto.goal;
    const score = goal === 'labor' ? gold / visits : gold / r.seasons.length;
    return { crop, r, filler, starters: st.runs, gold, visits, score, span: span && r.seasons.length > 1, cut: !!cut && C.lifeSeasons(crop, season, seasonsLeft(season)).length > 1 };
  }
  // Crops a pick is planted for: its sequential crops and the main crop (not the finisher).
  const pickCrops = (p) => (p.starters || []).map((x) => x.crop).concat([p.crop]);

  // A single-harvest crop is grown across into the next season only when it is needed (it can't mature in
  // its own season, e.g. a late fresh start) or earns more gold per season that way.
  function bestSpan(crop, season, opts, sfh) {
    const one = candidate(crop, season, opts, sfh);
    if (!canSpan(crop, season)) return one;
    const two = candidate(crop, season, opts, sfh, true);
    if (!one) return two;
    return two && two.gold / two.r.seasons.length > one.gold + 1e-9 ? two : one;
  }

  // Expected produce per tile of a run in one season: [items, basic, bronze, silver, gold, osmium].
  function produce(r, season) {
    r.produce = r.produce || {};
    if (!r.produce[season]) {
      const n = r.harvests.filter((h) => h.season === season).length * (r.yieldMult || 1);
      const o = r.qualityOdds || [0, 0, 0, 0, 0];
      r.produce[season] = [n].concat(o.map((x) => (n * x) / 100));
    }
    return r.produce[season];
  }

  // Produce of a crop pick (main crop and its finisher) in one season, per tile.
  const pickProduce = (p, season) => (p.starters || []).map((x) => [x.crop.id, produce(x.r, season)])
    .concat([[p.crop.id, produce(p.r, season)]], p.filler ? [[p.filler.crop.id, produce(p.filler.r, season)]] : []);

  // Candidates for a season, best first; each carries the fertilizer it was scored with (`fert`).
  // fertId 'best' scores every fertilizer per crop (profit includes the fertilizer cost and the quality
  // odds) and keeps the best. With minimums (`mins`, Minimum yields), fertilizers that can reach
  // every wanted minimum (e.g. osmium needs quality fertilizer with low seed upgrades) are preferred.
  function candidates(sp, season, fertId, mins = []) {
    const ferts = fertId === 'best' ? D.FERTILIZERS.map((f) => f.id) : [fertId];
    const reaches = (x) => mins.every((m, i) => !m || produce(x.r, season)[i] > 0);
    return allowedCrops()
      .filter((c) => plantable(c, season))
      .map((c) => {
        const vs = ferts.map((f) => {
          const x = bestSpan(c, season, farmOpts(sp, f), sp.sfh);
          if (x) x.fert = f;
          return x;
        }).filter(Boolean);
        const ok = vs.filter(reaches);
        return (ok.length ? ok : vs).sort((a, b) => b.score - a.score)[0];
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
  }

  // Per-tile gold spent and earned by a pick in one season (its finisher runs in the pick's last season).
  function pickMoney(p, season) {
    p.money = p.money || {};
    if (!p.money[season]) {
      const b = C.seasonBreakdown(p.r)[season];
      const m = { cost: b ? b.cost : 0, rev: b ? b.revenue : 0, v: b ? b.revVar : 0 };
      const extra = (p.filler && p.r.seasons[p.r.seasons.length - 1] === season ? [p.filler.r] : [])
        .concat(p.r.seasons[0] === season ? (p.starters || []).map((x) => x.r) : []);
      for (const f of extra) {
        m.cost += f.cost;
        m.rev += f.revenue;
        m.v += f.harvestDays.length * f.priceVar;
      }
      p.money[season] = m;
    }
    return p.money[season];
  }

  // Fills crops into the grid, one season at a time. Picks are made first, then sorted weakest first
  // onto the free sprinklers (smallest first, then from the farthest backwards, see fillOrder), so the
  // best crop forms one block around the fill point.
  // - Grow every crop: each crop not already growing gets one sprinkler.
  // - Minimum yields: each crop gets sprinklers until its expected produce this season
  //   (including crops carried over) reaches the minimums.
  // - Even harvests: every free sprinkler goes to the crop with the fewest expected items so far.
  // - Otherwise the rest get the best crop.
  // Picks are then mirrored left to right in each group where counts allow (mirrorPicks). Multi-season crops block later seasons, so when crops are
  //   required, the fill crop is the best one whose carry-over still leaves room for later seasons.
  // Gold: each season has a budget for its supplies: fund.gold for the first one. Picks are paid in
  // priority order (must-grow crops and minimums first, the fill block next); one that can't be paid for
  // gets the best affordable crop or stays empty, and empty ones are moved farthest from the fill point. fund.payNext: the next season's budget is this season's
  // profit with safe sales (fund.carry: plus what is left of this season's budget, except the first
  // season's unless fund.keepFirst). A season that grows nothing at your rank doesn't limit the next one
  // unless savings are carried. fund.tailCost: what the last season pays for instead of the first.
  // Returns per season: skipped (crops with no sprinkler), short ({ name, what, never }) when a
  // minimum is not reached (never = no sprinkler count can reach it, e.g. no osmium odds),
  // ledger ({ cost, rev, safe } gold) and poor ({ empty, changed, missing }) for changes made to fit the
  // gold; end: gold left after paying for the season after the last (below 0: short).
  // Sprinklers from nearest to farthest from the point auto-plan fills from (in each group: its top-left
  // corner, top center, center or bottom center), so the best crops end up there and empty ones farthest away.
  function fillOrder(sps) {
    const from = state.farm.auto.fillFrom;
    const groups = new Map(state.farm.groups.map((g, i) => [g.id, { g, i }]));
    const dist = (sp) => {
      const G = groups.get(sp.g);
      if (!G || from === 'corner') return 0;
      const dx = sp.x - (G.g.cols - 1) / 2;
      const dy = from === 'top' ? sp.y + 1 : from === 'bottom' ? G.g.rows - sp.y : sp.y - (G.g.rows - 1) / 2;
      return Math.hypot(dx, dy);
    };
    const idx = new Map(sps.map((sp, i) => [sp.id, i]));
    const ranked = sps.slice().sort((p, q) => dist(p) - dist(q) || idx.get(p.id) - idx.get(q.id));
    return new Map(ranked.map((sp, i) => [sp.id, i]));
  }

  // Rearranges picks among same-size free sprinklers so the layout is left-right symmetric in each
  // group (not when filling from the corner): a sprinkler and its mirror (same row, mirrored column) get the same crop where counts allow.
  // Crops go best first onto the nearest sprinklers (empty ones last); a crop's odd one out goes to the
  // nearest unpaired (center-column or half-used) sprinkler, or splits a pair. Totals per crop are unchanged.
  function mirrorPicks(slots, order) {
    if (state.farm.auto.fillFrom === 'corner') return;
    const cols = new Map(state.farm.groups.map((g) => [g.id, g.cols]));
    for (const t of new Set(slots.map((sl) => sl.sp.tiles))) {
      const same = slots.filter((sl) => sl.sp.tiles === t);
      const at = new Map(same.map((sl) => [`${sl.sp.g},${sl.sp.x},${sl.sp.y}`, sl]));
      const seen = new Set();
      const units = [];
      for (const sl of same) {
        if (seen.has(sl)) continue;
        const c = cols.get(sl.sp.g);
        const mate = c && sl.sp.g ? at.get(`${sl.sp.g},${c - 1 - sl.sp.x},${sl.sp.y}`) : null;
        const u = (mate && mate !== sl ? [sl, mate] : [sl]).sort((a, b) => order.get(a.sp.id) - order.get(b.sp.id));
        u.forEach((x) => seen.add(x));
        units.push({ free: u.slice(), rank: Math.min(...u.map((x) => order.get(x.sp.id))) });
      }
      units.sort((a, b) => a.rank - b.rank);
      const counts = new Map();
      for (const sl of same) counts.set(sl.p, (counts.get(sl.p) || 0) + 1);
      const crops = [...counts.keys()].sort((a, b) => (b ? b.score : -Infinity) - (a ? a.score : -Infinity));
      const put = (u, k) => {
        const p = crops[0];
        for (const sl of u.free.splice(0, k)) sl.p = p;
        counts.set(p, counts.get(p) - k);
        if (!counts.get(p)) crops.shift();
      };
      for (const u of units) {
        while (u.free.length && crops.length) {
          const n = counts.get(crops[0]);
          if (u.free.length === 1 || n >= 2) put(u, Math.min(u.free.length, n));
          else {
            // One left of this crop: the nearest unpaired sprinkler takes it, or this pair splits.
            const single = units.find((x) => x !== u && x.free.length === 1);
            put(single || u, 1);
          }
        }
      }
    }
  }

  function autoPlan(sps = activeSps(), fund = {}) {
    const prev = cutSeasons;
    const seq = planOrder();
    cutSeasons = new Set(fund.sync ? seq.filter((s, i) => fund.sync.want.includes(seq[i + 1])) : []);
    try { return autoPlanRun(sps, fund); } finally { cutSeasons = prev; }
  }
  function autoPlanRun(sps, fund) {
    let gold = fund.gold == null ? Infinity : fund.gold;
    const ledger = {};
    const poor = {};
    const a = state.farm.auto;
    const mode = fund.profitFirst ? 'profit' : a.goal;
    const mins = fund.profitFirst ? [] : minsOf(a).map(safeMin);
    const wantMin = mins.some(Boolean);
    const cover = !fund.profitFirst && (a.coverAll || mode === 'even');
    for (const sp of sps) for (const s of D.SEASONS) Object.assign(sp.seasons[s], { cropId: '', fillerId: '', starters: [], span: false, cut: false });
    const order = fillOrder(sps);
    const avgTiles = sps.reduce((t, sp) => t + sp.tiles, 0) / Math.max(1, sps.length);
    const busy = new Map(); // sprinkler id -> { seasons, cropId, pick } for carried crops
    const skipped = {};
    const short = {};
    const candsBy = {};
    const seq = planOrder();
    // Seedling plots are fixed: their supplies are paid first and their sales count toward the next season.
    const seed = fund.seasonCaps ? fund.seed : seedlingRows();
    for (const season of seq) candsBy[season] = candidates({ tiles: 1, sfh: a.sfh }, season, a.fertilizer, mins);
    // Plant every sprinkler: when gold is short, sprinklers get cheaper crops (unfertilized too) instead of
    // staying empty. Only the start season's gold is a hard limit; later seasons may then overspend.
    const fillAll = !!a.fillAll;
    const cheapBy = {};
    for (const season of seq) cheapBy[season] = fillAll && a.fertilizer !== 'none' ? candidates({ tiles: 1, sfh: a.sfh }, season, 'none', mins) : [];
    if (fund.profitFirst) for (const season of seq) {
      const safeProfit = (p) => p.r.seasons.reduce((t, s) => {
        const m = pickMoney(p, s);
        return t + safeRev(m.rev * avgTiles, m.v * avgTiles) - m.cost * avgTiles;
      }, 0) / p.r.seasons.length;
      candsBy[season] = candsBy[season].map((p) => ({ ...p, score: safeProfit(p) })).filter((p) => p.score > 0).sort((x, y) => y.score - x.score);
    }
    // Sprinklers a crop needs in a season when nothing of it is growing yet.
    const needOf = (c, s, tiles) => {
      let k = cover ? 1 : 0;
      const per = produce(c.r, s);
      mins.forEach((m, i) => { if (m && per[i]) k = Math.max(k, Math.ceil(m / (per[i] * tiles))); });
      return k;
    };
    // Sequential crops: required single-season crops share sprinklers, one after another (first-fit by
    // growth days, at most one regrowing crop per sprinkler and always last), so every crop fits on fewer
    // sprinklers. Used when sprinklers are short, or when the freed sprinklers' fill crop makes up for it.
    const chainMust = (must, season, nFree, cands) => {
      const room = D.SEASON_DAYS - firstDay(season);
      // With minimum yields, crops that can reach a minimum get sprinklers of their own for it anyway.
      const noMin = (x) => mins.every((m, i) => !m || !produce(x.r, season)[i]);
      const one = (x) => x.r.seasons.length === 1 && !x.span && !x.starters?.length && x.crop.growth <= room && noMin(x);
      // Each regrowing crop ends a sprinkler of its own; single-harvest crops go in front, longest first,
      // into the fullest sprinkler they still fit in.
      const ok = must.filter(one);
      const bins = ok.filter((x) => x.crop.regrow).map((x) => ({ items: [x], days: x.crop.growth }));
      for (const x of ok.filter((y) => !y.crop.regrow).sort((p, q) => q.crop.growth - p.crop.growth || q.gold - p.gold)) {
        const b = bins.filter((y) => y.days + x.crop.growth <= room).sort((p, q) => q.days - p.days)[0];
        if (b) { b.items.push(x); b.days += x.crop.growth; } else bins.push({ items: [x], days: x.crop.growth });
      }
      const at = new Map(must.map((x, i) => [x, i]));
      const out = must.filter((x) => !one(x)).map((x) => ({ x, i: at.get(x) }));
      for (const b of bins) {
        const i = Math.min(...b.items.map((y) => at.get(y)));
        if (b.items.length === 1) { out.push({ x: b.items[0], i }); continue; }
        const main = b.items.find((y) => y.crop.regrow) || b.items.reduce((p, q) => (q.gold > p.gold ? q : p));
        const rest = b.items.filter((y) => y !== main).sort((p, q) => p.crop.growth - q.crop.growth);
        const c = candidate(main.crop, season, farmOpts({ tiles: 1, sfh: a.sfh }, main.fert), a.sfh, false, rest.map((y) => y.crop.id));
        if (!c || c.starters.length !== rest.length) { b.items.forEach((y) => out.push({ x: y, i: at.get(y) })); continue; }
        c.fert = main.fert;
        out.push({ x: c, i });
      }
      if (out.length === must.length) return must;
      const fill = cands.find((c) => c.r.seasons.length === 1) || cands[0];
      const gold = (xs) => xs.reduce((t, x) => t + x.gold / x.r.seasons.length, 0);
      const chained = out.map((o) => o.x);
      const worth = gold(chained) + (must.length - chained.length) * (fill.gold / fill.r.seasons.length) >= gold(must) - 1e-9;
      return must.length > nFree || worth ? out.sort((p, q) => p.i - q.i).map((o) => o.x) : must;
    };
    const settle = (season) => {
      const sd = seed && seed.of(season);
      let cost = sd ? sd.cost : 0, rev = sd ? sd.rev : 0, v = sd ? sd.revVar : 0, planted = 0;
      for (const sp of sps) {
        const b = busy.get(sp.id);
        if (!b || (b.start !== season && !b.seasons.includes(season))) continue;
        const m = pickMoney(b.pick, season);
        planted += sp.tiles;
        cost += m.cost * sp.tiles;
        rev += m.rev * sp.tiles;
        v += m.v * sp.tiles;
      }
      const safe = safeRev(rev, v);
      ledger[season] = { cost, rev, safe, planted };
      if (!fund.payNext) gold = Infinity;
      else if (!candsBy[season].length && !fund.carry) gold = Infinity;
      else {
        const keep = fund.carry && Number.isFinite(gold) && (season !== seq[0] || fund.keepFirst);
        const leftover = fund.firstDay && season === seq[0] ? Math.max(0, gold - cost) : gold - cost;
        gold = (keep ? leftover : 0) + safe - cost;
      }
    };
    // Matching the yearly plan (fund.sync = { layout, want }): layout.cfg[sprinkler id][season] is the
    // yearly plan's crop, layout.carried[season] the crops it has carried into that season.
    const sync = fund.sync;
    const synced = {};
    const syncWhy = {};
    const carriedBy = {};
    const syncPicks = new Map();
    // keep: it carries into the next season like the yearly plan's; otherwise it's pulled up at the end.
    const syncPick = (cfg, season, keep) => {
      const key = [season, keep, cfg.cropId, cfg.fertilizer, cfg.span].concat(cfg.starters || []).join('|');
      if (!syncPicks.has(key)) {
        const crop = D.CROPS_BY_ID[cfg.cropId];
        const starters = cfg.starters || [];
        let p = crop && plantable(crop, season) ? candidate(crop, season, farmOpts({ tiles: 1, sfh: a.sfh }, cfg.fertilizer), a.sfh, !!cfg.span, starters, !keep) : null;
        if (p && p.starters.length !== starters.length) p = null;
        if (p) p.fert = cfg.fertilizer;
        syncPicks.set(key, p);
      }
      return syncPicks.get(key);
    };
    const place = (sp, p, season) => {
      const cfg = sp.seasons[season];
      cfg.cropId = p.crop.id;
      cfg.fertilizer = p.fert;
      cfg.fillerId = p.filler ? p.filler.crop.id : '';
      cfg.starters = (p.starters || []).map((x) => x.crop.id);
      cfg.span = !!p.span;
      cfg.cut = !!p.cut;
      busy.set(sp.id, { start: season, seasons: p.r.seasons.slice(1), cropId: p.crop.id, pick: p });
    };
    // Plants the season like the yearly plan, or returns why it can't: 'carried' (different crops carried
    // in), 'crop' (a crop can't be planted then), 'gold' (not enough gold).
    const trySync = (season, carried, free, left, costOf) => {
      const L = sync.layout;
      const tc = L.carried[season] || {};
      if (carried.length !== Object.keys(tc).length || carried.some((sp) => tc[sp.id] !== busy.get(sp.id).cropId)) {
        const name = (id) => (D.CROPS_BY_ID[id] ? D.CROPS_BY_ID[id].name : id);
        const want = [...new Set(Object.entries(tc).filter(([id, c]) => !busy.has(id) || busy.get(id).cropId !== c).map(([, c]) => name(c)))];
        const extra = [...new Set(carried.filter((sp) => tc[sp.id] !== busy.get(sp.id).cropId).map((sp) => name(busy.get(sp.id).cropId)))];
        return { why: 'carried', want, extra };
      }
      const out = [];
      let cost = 0;
      for (const sp of free) {
        const cfg = L.cfg[sp.id] && L.cfg[sp.id][season];
        if (!cfg) return { why: 'layout' };
        if (!cfg.cropId) continue;
        // The last season's next one is next year's first; the first year's numbers still stop at its end.
        const nx = seq[(seq.indexOf(season) + 1) % seq.length];
        const p = syncPick(cfg, season, !!(L.carried[nx] && L.carried[nx][sp.id] === cfg.cropId));
        if (!p) {
          const crop = D.CROPS_BY_ID[cfg.cropId];
          const unsold = (cfg.starters || []).concat(cfg.cropId).map((id) => D.CROPS_BY_ID[id]).find((c) => c && !plantable(c, season));
          return unsold ? { why: 'seeds', crop: unsold.name } : { why: 'crop', crop: crop ? crop.name : cfg.cropId };
        }
        cost += costOf(p, sp);
        out.push([sp, p]);
      }
      if (cost > left + 1e-6) return { why: 'gold', need: cost };
      // Last season: whatever the yearly plan carries into next year's first season has to be planted now
      // on the same sprinkler and able to grow on into it, or next year doesn't start on the yearly plan.
      if (season === seq[seq.length - 1]) {
        const first = seq[0];
        const into = L.carried[first] || {};
        const lost = Object.entries(into).filter(([id, c]) => {
          const hit = out.find(([sp]) => sp.id === id);
          return !hit || hit[1].crop.id !== c || !C.lifeSeasons(hit[1].crop, season, 2).includes(first);
        }).map(([, c]) => (D.CROPS_BY_ID[c] ? D.CROPS_BY_ID[c].name : c));
        if (lost.length) return { why: 'boundary', crops: [...new Set(lost)], into: first };
      }
      for (const [sp, p] of out) place(sp, p, season);
      return null;
    };
    for (const season of seq) {
      skipped[season] = [];
      short[season] = [];
      poor[season] = { empty: 0, changed: 0, missing: [] };
      const carried = sps.filter((sp) => busy.has(sp.id) && busy.get(sp.id).seasons.includes(season));
      carriedBy[season] = Object.fromEntries(carried.map((sp) => [sp.id, busy.get(sp.id).cropId]));
      const growing = new Set(carried.map((sp) => busy.get(sp.id).cropId));
      const free0 = sps.filter((sp) => !carried.includes(sp)).sort((p, q) => p.tiles - q.tiles || order.get(q.id) - order.get(p.id));
      free0.forEach((sp) => busy.delete(sp.id));
      const committedCost = (s) => (seed ? seed.of(s).cost : 0) + sps.reduce((t, sp) => {
        const b = busy.get(sp.id);
        return t + (b?.seasons.includes(s) ? pickMoney(b.pick, s).cost * sp.tiles : 0);
      }, 0);
      let left = Math.min(gold, fund.seasonCaps?.[season] ?? Infinity) - committedCost(season);
      // fund.firstDay: the first season's gold only buys the first planting; replants and finishers are
      // paid from that season's harvests.
      const firstOnly = fund.firstDay && season === seq[0];
      const costOf = (x, sp) => (firstOnly
        ? (x.r.plantDays.length ? x.r.crop.seed + (x.r.fertilizer.kind !== 'none' ? x.r.fertilizer.cost : 0) : 0)
        : pickMoney(x, season).cost) * sp.tiles;

      // fund.sync: plant this season exactly like the yearly plan when it can, so the farm is on the
      // yearly schedule from here on.
      if (sync && sync.want.includes(season)) {
        const why = trySync(season, carried, free0, left, costOf);
        if (!why) { synced[season] = true; settle(season); continue; }
        syncWhy[season] = why;
      }
      // The season before one that should match: plant the yearly plan's crops that carry into it on the
      // same sprinklers, and carry nothing else into it.
      let free = free0;
      const nextS = seq[seq.indexOf(season) + 1];
      const prep = sync && nextS && sync.want.includes(nextS);
      if (prep) {
        const tc = sync.layout.carried[nextS] || {};
        free = [];
        for (const sp of free0) {
          const cfg = tc[sp.id] && sync.layout.cfg[sp.id] && sync.layout.cfg[sp.id][season];
          const p = cfg && cfg.cropId === tc[sp.id] ? syncPick(cfg, season, true) : null;
          if (p && p.r.seasons.includes(nextS) && costOf(p, sp) <= left + 1e-6) {
            place(sp, p, season);
            left -= costOf(p, sp);
            growing.add(p.crop.id);
          } else free.push(sp);
        }
      }
      const cands = candsBy[season];
      if (!cands.length || !free.length) { settle(season); continue; }

      const have = new Map(); // crop id -> expected produce this season
      const addYield = (p, tiles) => {
        for (const [id, v] of pickProduce(p, season)) {
          const h = have.get(id) || [0, 0, 0, 0, 0, 0];
          have.set(id, h.map((x, i) => x + v[i] * tiles));
        }
      };
      for (const sp of carried) addYield(busy.get(sp.id).pick, sp.tiles);
      const lacking = (x) => {
        const h = have.get(x.crop.id) || [0, 0, 0, 0, 0, 0];
        const per = produce(x.r, season);
        return mins.some((m, i) => m > h[i] + 1e-9 && per[i] > 0);
      };

      // Sprinklers and crops already committed to each later season.
      const later = seq.slice(seq.indexOf(season) + 1);
      const load = Object.fromEntries(later.map((s) => [s, {
        n: 0, crops: new Set(), needK: new Map(candsBy[s].map((c) => [c.crop.id, needOf(c, s, avgTiles)])),
      }]));
      for (const s of later) load[s].need = [...load[s].needK.values()].reduce((x, y) => x + y, 0);
      const commit = (seasons, cropId) => {
        for (const s of seasons) {
          const L = load[s];
          if (!L) continue;
          L.n++;
          if (!L.crops.has(cropId)) { L.crops.add(cropId); L.need -= L.needK.get(cropId) || 0; }
        }
      };
      for (const sp of sps) if (busy.has(sp.id)) commit(busy.get(sp.id).seasons, busy.get(sp.id).cropId);
      const fits = (x) => x.r.seasons.slice(1).every((s) => {
        const L = load[s];
        if (!L) return true;
        const need = L.need - (L.crops.has(x.crop.id) ? 0 : L.needK.get(x.crop.id) || 0);
        return L.n + 1 + need <= sps.length;
      });

      const estTiles = mode === 'even' ? free.reduce((t, sp) => t + sp.tiles, 0) / free.length : free[0].tiles;
      const picks = [];
      const take = (x) => { picks.push({ p: x, prio: picks.length }); addYield(x, estTiles); commit(x.r.seasons.slice(1), x.crop.id); };

      let must = cover ? cands.filter((x) => !growing.has(x.crop.id)) : [];
      if (must.length > 1 && mode !== 'even') must = chainMust(must, season, free.length, cands);
      if (must.length > free.length) {
        skipped[season] = must.slice(free.length).flatMap((x) => pickCrops(x).map((c) => c.name));
        must = must.slice(0, free.length);
      }
      must.forEach(take);
      if (wantMin) {
        for (const x of cands) while (picks.length < free.length && lacking(x)) take(x);
      }
      if (mode === 'even') {
        const pool = cands.filter((x) => produce(x.r, season)[0] > 0);
        while (picks.length < free.length && pool.length) {
          const items = (x) => (have.get(x.crop.id) || [0])[0];
          take(pool.reduce((b, x) => (items(x) < items(b) ? x : b)));
        }
      }
      const nReq = picks.length;
      while (picks.length < free.length) {
        take(!cover && !wantMin ? cands[0] : cands.find(fits) || cands.find((c) => c.r.seasons.length === 1) || cands[0]);
      }

      // Gold too short for every fill sprinkler: the most safe profit for the gold instead of the layout
      // mode's crop (regrowing crops buy seeds once, so they usually win). Each sprinkler takes the crop
      // with the best profit - lambda * cost (or stays empty); lambda is raised until it fits the budget,
      // then leftover gold upgrades the nearest sprinklers.
      const pool = cands.concat(cheapBy[season]);
      const keepFull = fillAll && !(season === seq[0] && Number.isFinite(fund.gold));
      const bestForGold = (fill, budget, anyLength) => {
        const opts = fill.map((sl) => {
          const os = pool.filter((x) => anyLength || x.r.seasons.length <= sl.p.r.seasons.length).map((x) => {
            // Profit over every season the crop grows, so a crop that carries on counts its later harvests.
            const g = x.r.seasons.reduce((t, s2) => { const m = pickMoney(x, s2); return t + safeRev(m.rev * sl.sp.tiles, m.v * sl.sp.tiles) - m.cost * sl.sp.tiles; }, 0);
            return { x, c: costOf(x, sl.sp), g };
          });
          const good = os.filter((o) => o.g > 0);
          if (!fillAll) return [null].concat(good);
          // Every sprinkler gets a crop: the cheapest one if none makes a profit.
          return good.length ? good : os.sort((o1, o2) => o1.c - o2.c).slice(0, 1);
        });
        const val = (o) => (o ? o.g - lam0 * o.c : fillAll ? -Infinity : 0);
        let lam0 = 0;
        const choose = (lam) => { lam0 = lam; return opts.map((os) => os.reduce((b, o) => (o && val(o) > val(b) ? o : b), null)); };
        const costAt = (ch) => ch.reduce((t, o) => t + (o ? o.c : 0), 0);
        let lo = 0, hi = 1;
        while (costAt(choose(hi)) > budget + 1e-6 && hi < 1e6) hi *= 2;
        for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (costAt(choose(mid)) > budget + 1e-6) lo = mid; else hi = mid; }
        const ch = choose(hi);
        let spare = budget - costAt(ch);
        const up = choose(lo);
        fill.map((sl, k) => k).sort((a, b) => fill[b].i - fill[a].i).forEach((k) => {
          const d = (up[k] ? up[k].c : 0) - (ch[k] ? ch[k].c : 0);
          if (up[k] !== ch[k] && d <= spare + 1e-6 && (up[k] ? up[k].g : 0) > (ch[k] ? ch[k].g : 0)) { ch[k] = up[k]; spare -= d; }
        });
        fill.forEach((sl, k) => { sl.p = ch[k] ? ch[k].x : null; });
      };
      picks.sort((x, y) => x.p.score - y.p.score);
      const slots = free.map((sp, i) => ({ sp, i, p: picks[i].p, orig: picks[i].p, prio: picks[i].prio }));
      const future = Object.fromEntries(later.filter((s) => Number.isFinite(fund.seasonCaps?.[s]))
        .map((s) => [s, Math.max(0, fund.seasonCaps[s] - committedCost(s))]));
      const futureSeasons = Object.keys(future);
      const fitsFuture = (x, sp) => futureSeasons.every((s) => pickMoney(x, s).cost * sp.tiles <= future[s] + 1e-6);
      if (Number.isFinite(left) || futureSeasons.length) {
        // fund.rampUp: when the whole season can't be paid for, required crops and minimums wait too.
        const ramp = fund.rampUp && slots.reduce((t, sl) => t + costOf(sl.p, sl.sp), 0) > left + 1e-6;
        const fill = ramp ? slots : slots.filter((sl) => sl.prio >= nReq);
        const reqCost = ramp ? 0 : slots.reduce((t, sl) => t + (sl.prio < nReq ? costOf(sl.p, sl.sp) : 0), 0);
        const fillBudget = left - Math.min(left, reqCost);
        if (fill.length && fill.reduce((t, sl) => t + costOf(sl.p, sl.sp), 0) > fillBudget + 1e-6) bestForGold(fill, fillBudget, ramp);
        if (ramp) poor[season].ramp = true;
        for (const sl of slots.slice().sort((x, y) => x.prio - y.prio || y.i - x.i)) {
          if (!sl.p) { if (sl.orig) poor[season].empty++; continue; }
          let c = costOf(sl.p, sl.sp);
          if (c > left + 1e-6 || !fitsFuture(sl.p, sl.sp)) {
            let alt = pool.find((x) => x.r.seasons.length <= sl.p.r.seasons.length && costOf(x, sl.sp) <= left + 1e-6 && fitsFuture(x, sl.sp)) || null;
            if (!alt && keepFull) {
              // Nothing fits the gold: plant the cheapest crop anyway (this season goes over its funding).
              alt = pool.filter((x) => x.r.seasons.length === 1).sort((x, y) => costOf(x, sl.sp) - costOf(y, sl.sp))[0] || null;
              if (alt) poor[season].over = true;
            }
            poor[season][alt ? 'changed' : 'empty']++;
            sl.orig = null;
            sl.p = alt;
            c = alt ? costOf(alt, sl.sp) : 0;
          }
          if (sl.orig && sl.orig !== sl.p) poor[season].changed++;
          left -= c;
          if (sl.p) for (const s of futureSeasons) future[s] -= pickMoney(sl.p, s).cost * sl.sp.tiles;
        }
        // Same-size sprinklers can swap picks at the same cost: keep the empty ones farthest away.
        for (const t of new Set(slots.map((sl) => sl.sp.tiles))) {
          const same = slots.filter((sl) => sl.sp.tiles === t);
          const ps = same.map((sl) => sl.p).sort((x, y) => (x ? x.score : -Infinity) - (y ? y.score : -Infinity));
          same.forEach((sl, k) => { sl.p = ps[k]; });
        }
        const grown = new Set([...growing].concat(slots.filter((sl) => sl.p).flatMap((sl) => pickCrops(sl.p).map((c) => c.id))));
        poor[season].missing = [...new Set(must.flatMap(pickCrops).filter((c) => !grown.has(c.id)).map((c) => c.name))];
      }
      mirrorPicks(slots, order);
      have.clear();
      for (const sp of carried) addYield(busy.get(sp.id).pick, sp.tiles);
      slots.forEach(({ sp, p }) => {
        if (!p) return;
        const cfg = sp.seasons[season];
        cfg.cropId = p.crop.id;
        cfg.fertilizer = p.fert;
        cfg.fillerId = p.filler ? p.filler.crop.id : '';
        cfg.starters = (p.starters || []).map((x) => x.crop.id);
        cfg.span = !!p.span;
        cfg.cut = !!p.cut;
        busy.set(sp.id, { start: season, seasons: p.r.seasons.slice(1), cropId: p.crop.id, pick: p });
        addYield(p, sp.tiles);
      });
      if (wantMin) {
        for (const x of cands) {
          const h = have.get(x.crop.id) || [0, 0, 0, 0, 0, 0];
          const per = produce(x.r, season);
          MIN_KEYS.forEach((k, i) => {
            if (mins[i + 1] > h[i + 1] + 1e-9) short[season].push({ name: x.crop.name, what: MIN_LABEL[k], never: !per[i + 1] });
          });
        }
      }
      settle(season);
      const prev = seq[seq.indexOf(season) - 1];
      if (poor[season].over && prev && ledger[season].cost <= ledger[prev].safe - ledger[prev].cost + 0.5) delete poor[season].over;
    }
    // Gold for the season after the last one, minus what it has to pay for.
    const end = gold - (fund.tailCost != null ? fund.tailCost : ledger[seq[0]] ? ledger[seq[0]].cost : 0);
    return { skipped, short, ledger, poor, end, synced, syncWhy, carried: carriedBy };
  }

  // When nothing can grow in a season, reserve the next planting's supplies from the last growing
  // season instead. The dormant season itself has no spending or sales.
  function yearlyFunding(seed) {
    const crops = allowedCrops();
    const growing = D.SEASONS.filter((s) => crops.some((c) => plantable(c, s)) || (seed && (seed.of(s).rev || seed.of(s).cost)));
    return Object.fromEntries(growing.map((s, i) => [s, growing[(i + 1) % growing.length]]));
  }

  // With "Use savings from earlier in the year" a running farm keeps what earlier seasons made, so a
  // season may spend more than the one before it earned (e.g. Spring after a lean Winter) as long as
  // the whole year makes a profit; only then are seasons tightened one by one.
  // opts: { seed, savings } override the seedling plots and "Use savings from earlier in the year".
  function planYearly(sps, opts = {}) {
    const seed = 'seed' in opts ? opts.seed : seedlingRows();
    const next = yearlyFunding(seed);
    const savings = opts.savings ?? state.farm.auto.yearlySavings;
    const run = (caps, profitFirst) => autoPlan(sps, { seasonCaps: caps, seed, profitFirst });
    let best;
    let initialPlanted;
    const evaluate = (caps, profitFirst) => {
      const result = run(caps, profitFirst);
      const { ledger } = result;
      const planted = D.SEASONS.reduce((t, s) => t + ledger[s].planted, 0);
      let short = 0;
      const updates = {};
      const yearNet = D.SEASONS.reduce((t, s) => t + ledger[s].safe - ledger[s].cost, 0);
      if (!(savings && yearNet >= -1e-6)) for (const [s, target] of Object.entries(next)) {
        const profit = ledger[s].safe - ledger[s].cost;
        const gap = ledger[target].cost - profit;
        if (gap <= 1e-6) continue;
        short += gap;
        const capSeason = profit < 0 ? s : target;
        const limit = Math.floor(Math.max(0, profit < 0 ? ledger[s].safe : profit));
        if (limit < (caps[capSeason] ?? Infinity)) updates[capSeason] = Math.min(updates[capSeason] ?? Infinity, limit);
      }
      if (!best || short < best.short || (short === best.short && planted > best.planted)) {
        best = { caps: { ...caps }, profitFirst, planted, short };
      }
      return { short, updates, planted, result };
    };
    // Tighten only underfunded seasons, including Spring if Winter cannot fund it. Recheck the whole
    // year after each change: a cheaper planting can also change the sales that fund the next one.
    for (const profitFirst of [false, true]) {
      const caps = {};
      for (let pass = 0; pass < 12; pass++) {
        const { short, updates, planted, result } = evaluate(caps, profitFirst);
        if (initialPlanted == null) initialPlanted = planted;
        if (!short && !profitFirst && planted >= initialPlanted) return { ...result, adjusted: pass > 0 };
        if (!short || !Object.keys(updates).length) break;
        Object.assign(caps, updates);
      }
      // Preserve the requested layout if it balances without losing planted area.
      if (!best.short && best.planted >= initialPlanted) break;
    }
    // Leaving the sprinklers fallow breaks even if there are no fixed seedling expenses. If those
    // expenses still leave a shortfall, keep the closest plan found and surface the deficit.
    if (best.short) evaluate(Object.fromEntries(D.SEASONS.map((s) => [s, 0])), false);
    return { ...run(best.caps, best.profitFirst), adjusted: Object.keys(best.caps).length > 0, profitFirst: best.profitFirst };
  }

  // Why a season can't be planted like the yearly plan (see trySync in autoPlan).
  function syncReason(season, w) {
    if (w.why === 'gold') return `there isn't enough gold for its crops (${money(w.need)})`;
    if (w.why === 'carried') {
      const from = cap(prevSeason(season));
      if (w.want && w.want.length) return `the yearly plan has ${w.want.join(', ')} growing on from ${from}`;
      return `${(w.extra || []).join(', ') || 'a crop'} is still growing from ${from}`;
    }
    if (w.why === 'seeds') return `its ${w.crop} seeds can't be bought in time (see Seeds bought before the start)`;
    if (w.why === 'crop') return `${w.crop} can't be harvested in time`;
    if (w.why === 'boundary') return `${w.crops.join(', ')} can't be left growing into next ${cap(w.into)} like the yearly plan`;
    return 'the sprinklers differ';
  }

  // Index in planOrder() of the season from which a fresh start's plan matches the yearly plan to the end of
  // its first year (4: its last season doesn't, so the next year won't carry straight on).
  function syncFrom(result) {
    const seq = planOrder();
    let i = seq.length;
    while (i > 0 && result.synced && result.synced[seq[i - 1]]) i--;
    return i;
  }

  // A fresh start has different gold limits: its starting gold pays for the
  // start season, and with "Each season pays for the next" every season's profit pays for the next one's
  // supplies, ending with the yearly plan's start season so you can switch to it next year.
  function planFunded(sps = activeSps()) {
    if (!freshStart()) return state.farm.auto.yearlyBreakEven ? planYearly(sps) : autoPlan(sps);
    const a = state.farm.auto;
    const st = state.farm.start;
    const seq = planOrder();
    // The first year works toward the yearly plan: its last season (or, with "as soon as possible", every
    // season) is planted like the yearly plan when it can be, so the next year carries straight on.
    const sync = { layout: yearlyLayout(), want: a.syncAsap ? seq.slice() : seq.slice(-1) };
    const fund = { gold: st.gold > 0 ? st.gold : Infinity, rampUp: false, firstDay: st.goldFor === 'firstDay', sync };
    if (!a.selfFund) return autoPlan(sps, fund);
    Object.assign(fund, { payNext: true, carry: a.carry, keepFirst: true, tailCost: yearlyStartCost() });
    // Each season's budget already comes from the one before, but crops carried into the next season
    // (e.g. Snowdrop from Winter into Spring) and seedling plots commit its supplies before its profit is
    // known. Where a season can't pay for the next one, cap the next season at what it can pay and plan
    // again, so carried crops only go ahead when they are paid for.
    const seed = seedlingRows();
    // Same test as the cost table: each season's profit after the next season's supplies can't go below
    // 0, with or without savings carried (savings are kept, not spent on a season the one before can't
    // pay for). A season that grows nothing at your rank has the next one paid from savings.
    const idle = (s) => !allowedCrops().some((c) => plantable(c, s));
    const check = (ledger) => {
      let short = 0;
      let save = a.carry && st.gold > 0 ? Math.max(0, st.gold - ledger[seq[0]].cost) : 0;
      const avail = {}; // gold each later season can spend on its supplies
      seq.slice(0, -1).forEach((s, i) => {
        const next = seq[i + 1];
        if (idle(s)) return;
        const profit = ledger[s].safe - ledger[s].cost;
        const after = profit - ledger[next].cost;
        avail[next] = Math.max(0, Math.floor(profit));
        if (after < -0.5) short -= after;
        save += Math.max(0, after);
      });
      // The last season pays for the yearly plan's start-season supplies (with savings carried, savings help).
      const last = seq[seq.length - 1];
      const endShort = Math.max(0, fund.tailCost - (a.carry ? save : 0) - (ledger[last].safe - ledger[last].cost));
      return { short, avail, endShort };
    };
    const run = (caps) => autoPlan(sps, caps ? Object.assign({}, fund, { seasonCaps: caps, seed }) : fund);
    const profitOf = (ledger) => seq.reduce((t, s) => t + ledger[s].safe - ledger[s].cost, 0);
    // limits: spending held back on purpose (see below); they stay on top of the funding caps.
    const solve = (limits = {}) => {
      let caps = Object.keys(limits).length ? { ...limits } : null;
      let best = null;
      for (let pass = 0; pass < 12; pass++) {
        const result = run(caps);
        const { short, avail, endShort } = check(result.ledger);
        const profit = profitOf(result.ledger);
        const off = syncFrom(result);
        if (!best || off < best.off || (off === best.off && short < best.short - 1e-6) || (off === best.off && (Math.abs(short - best.short) <= 1e-6 && (endShort < best.endShort - 1 || (endShort <= best.endShort + 1 && profit > best.profit))))) best = { caps, limits, off, short, endShort, profit, cost: result.ledger, missing: Object.fromEntries(seq.map((s) => [s, result.poor[s].missing.length + result.skipped[s].length])) };
        if (!short && (!caps || Object.entries(caps).every(([s, v]) => Math.min(avail[s] ?? v, limits[s] ?? Infinity) <= v + 0.5))) break;
        // Cap the short seasons, and move earlier caps to what their season can now pay for.
        const nextCaps = { ...limits };
        for (const [s, v] of Object.entries(avail)) {
          if ((caps && s in caps) || v < result.ledger[s].cost - 0.5) nextCaps[s] = Math.min(v, limits[s] ?? Infinity);
        }
        if (caps && JSON.stringify(nextCaps) === JSON.stringify(caps)) break;
        caps = nextCaps;
      }
      return best;
    };
    // ramp: build up gold first (required crops wait in seasons that can't pay for everything).
    const plan = (ramp) => {
      fund.rampUp = ramp;
      const free = run().ledger;
      let best = solve();
      // A season with poor returns (Winter at most ranks) may do better held back: its supplies count
      // against its own profit and the season before it. Try spending less in each season, keeping what
      // leaves the fewest seasons short (then the yearly plan's supplies at the end covered, then the most
      // profit), as long as no season drops more of the crops the plan has to grow.
      const missing0 = best.missing;
      const better = (x, y) => x.off < y.off || (x.off === y.off && x.short < y.short - 1) || (x.off === y.off && x.short <= y.short + 1
        && (x.endShort < y.endShort - 1 || (x.endShort <= y.endShort + 1 && x.profit > y.profit + 1)));
      for (let round = 0; round < 3; round++) {
        let moved = false;
        for (const s of seq) {
          const full = best.cost[s].cost;
          if (full < 1) continue;
          for (const f of [0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9]) {
            const tryIt = solve({ ...best.limits, [s]: Math.floor(full * f) });
            if (seq.some((s2) => tryIt.missing[s2] > missing0[s2])) continue;
            if (better(tryIt, best)) { best = tryIt; moved = true; }
          }
        }
        if (!moved) break;
      }
      return { best, free, ramp };
    };
    // Build up gold only when growing the required crops keeps the farm from paying its way into the
    // yearly cadence: it has to leave fewer seasons short, or end the year closer to the yearly plan.
    let pick = plan(false);
    if (pick.best.short > 1 || pick.best.endShort > 1 || pick.best.off >= seq.length) {
      const up = plan(true);
      if (up.best.off < pick.best.off || (up.best.off === pick.best.off && (up.best.short < pick.best.short - 1 || (up.best.short <= pick.best.short + 1 && up.best.endShort < pick.best.endShort - 1)))) pick = up;
    }
    fund.rampUp = pick.ramp;
    const { best, free } = pick;
    const result = run(best.caps);
    // What each season gave up so no season's profit goes negative after the next one's supplies.
    result.held = seq.map((s, i) => ({ season: s, by: i ? seq[i - 1] : null, cost: result.ledger[s].cost, free: free[s].cost, own: s in best.limits }))
      .filter((h) => h.cost < h.free - 1);
    return result;
  }

  // Gold the yearly (Running for years) plan spends on the fresh start's season, i.e. what the end of
  // the first year has to cover to carry on with the yearly cadence. Dry run on copies, cached.
  let cadenceCache = { key: '', cost: 0, layout: null };
  const yearlyStartCost = () => yearlyCadence().cost;
  // The yearly plan's crops per sprinkler and season, and what it carries into each season.
  const yearlyLayout = () => yearlyCadence().layout;
  function yearlyCadence() {
    const st = state.farm.start;
    const sps = activeSps();
    const auto = Object.assign({}, state.farm.auto, { syncAsap: false });
    const key = JSON.stringify([state.settings, auto, state.farm.fruit, state.farm.groups, st.season, sps.map((sp) => [sp.id, sp.g, sp.x, sp.y, sp.tiles, sp.sfh])]);
    if (cadenceCache.key !== key) {
      const copies = sps.map((sp) => Object.assign({}, sp, { seasons: Object.fromEntries(D.SEASONS.map((s) => [s, Object.assign({}, sp.seasons[s])])) }));
      const mode = st.mode;
      st.mode = 'running';
      // The yearly plan has to keep the same funding: each season pays for the next (savings only with
      // "Carry savings"), or the last season can never pay for an unlimited start season.
      const a = state.farm.auto;
      try {
        const plan = a.selfFund ? planYearly(copies, { savings: a.carry }) : planFunded(copies);
        const cfg = Object.fromEntries(copies.map((sp) => [sp.id, sp.seasons]));
        cadenceCache = { key, cost: plan.ledger[st.season].cost, layout: { cfg, carried: plan.carried } };
      } finally { st.mode = mode; }
    }
    return cadenceCache;
  }

  // Fewest sprinklers (of `tiles` tiles each) that let auto-plan grow every crop each season and reach
  // every reachable minimum (dry run on blank sprinklers). null if more than `limit` are needed.
  function minSprinklers(tiles = 1, limit = 4096) {
    const blank = (i) => ({ id: `min${i}`, tiles, seasons: Object.fromEntries(D.SEASONS.map((s) => [s, {}])) });
    const ok = (n) => {
      const { skipped, short } = autoPlan(Array.from({ length: n }, (_, i) => blank(i)));
      return D.SEASONS.every((s) => !skipped[s].length && short[s].every((x) => x.never));
    };
    let hi = 1;
    while (!ok(hi)) {
      hi *= 2;
      if (hi > limit) return null;
    }
    let lo = Math.floor(hi / 2) + 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (ok(mid)) hi = mid;
      else lo = mid + 1;
    }
    return hi;
  }

  // Fewest sprinklers (of `tiles` tiles each, the yearly cadence, no seedling plots) that grow every crop
  // each season, sequential crops included, and whose safe sales each season also pay for the next
  // growing season's supplies. { pack: fewest that grow every crop, funded } (null: more than `limit`).
  const fundedMinCache = new Map();
  function fundedMinSprinklers(tiles, limit = 512) {
    const key = JSON.stringify([tiles, state.settings, state.farm.auto]);
    if (fundedMinCache.has(key)) return fundedMinCache.get(key);
    const start = state.farm.start;
    const mode = start.mode;
    start.mode = 'running';
    try {
      const pack = minSprinklers(tiles, limit);
      const next = yearlyFunding(null);
      const blank = (i) => ({ id: `fmin${i}`, tiles, seasons: Object.fromEntries(D.SEASONS.map((x) => [x, {}])) });
      // Planned like "Cover the next planting" without savings: a season whose profit can't pay for the
      // next one gets its supplies capped. Funded only if that still grows every crop (nothing dropped)
      // and each season's profit then covers the next season's supplies.
      const ok = (n) => {
        const { skipped, poor, ledger, profitFirst } = planYearly(Array.from({ length: n }, (_, i) => blank(i)), { seed: null, savings: false });
        return !profitFirst && D.SEASONS.every((x) => !skipped[x].length && !poor[x].missing.length)
          && Object.entries(next).every(([x, y]) => ledger[x].safe - ledger[x].cost - ledger[y].cost >= -0.5);
      };
      let funded = null;
      if (pack != null) {
        let lo = pack, hi = pack;
        while (hi <= limit && !ok(hi)) { lo = hi + 1; hi *= 2; }
        if (hi <= limit) {
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (ok(mid)) hi = mid;
            else lo = mid + 1;
          }
          funded = hi;
        }
      }
      const res = { pack, funded };
      if (fundedMinCache.size > 50) fundedMinCache.clear();
      fundedMinCache.set(key, res);
      return res;
    } finally {
      start.mode = mode;
    }
  }

  // One row per season, in display order: 'start' (crop planted this season), 'cont' (multi-season
  // crop carried over) or 'empty'. Profit is split by the season it happens in.
  function computeSprinkler(sp) {
    const rows = [];
    let carry = null;
    for (const season of planOrder()) {
      if (carry && carry.r.seasons.includes(season)) {
        rows.push(Object.assign({ season, kind: 'cont' }, sliceRow(sp, carry, season)));
        continue;
      }
      carry = null;
      const cfg = sp.seasons[season];
      const crop = D.CROPS_BY_ID[cfg.cropId];
      if (!crop || !plantable(crop, season)) {
        rows.push({ season, kind: 'empty', profit: 0 });
        continue;
      }
      const opts = farmOpts(sp, cfg.fertilizer);
      const st = starterRuns(cfg.starters, season, opts);
      carry = { start: season, cfg, opts, starters: st.runs, r: C.simulate(crop, Object.assign({ season, day: st.day, maxSeasons: maxSeasonsFor(crop, season, cfg.span, !!cfg.cut) }, opts)) };
      rows.push(Object.assign({ season, kind: 'start' }, sliceRow(sp, carry, season)));
    }
    for (const row of rows) {
      row.setup = row.kind === 'start' ? setupCost(sp, row, rows) : 0;
      if (row.kind === 'start') Object.assign(row, firstPlanting(sp, row, rows));
    }
    const shown = seasonsShown();
    return rows.sort((x, y) => shown.indexOf(x.season) - shown.indexOf(y.season));
  }

  // Cheapest way to get started: seeds and fertilizer for the first planting only. The rest (replants,
  // finisher) can be bought before it is needed; nextBuy is the earliest such day in the same season.
  function firstPlanting(sp, row, rows) {
    const { r } = row.carry;
    if (!r.plantDays.length) return { minSetup: 0, nextBuy: null };
    const st = row.carry.starters || [];
    const first = st.length ? st[0].r : r;
    const fert = first.fertilizer.kind !== 'none' ? first.fertilizer.cost : 0;
    const days = st.slice(1).map((x) => C.toSeasonDay(x.r.seasons, x.r.plantDays[0]));
    if (st.length) days.push(C.toSeasonDay(r.seasons, r.plantDays[0]));
    if (r.plantDays.length > 1) days.push(C.toSeasonDay(r.seasons, r.plantDays[1]));
    const last = rows.find((x) => x.carry === row.carry && x.isLast);
    const f = last && last.filler;
    if (f && f.r.plantDays.length) days.push(C.toSeasonDay(f.r.seasons, f.r.plantDays[0]));
    const same = days.filter((d) => d.season === row.season).map((d) => d.day);
    return { minSetup: (first.crop.seed + fert) * sp.tiles, nextBuy: same.length ? Math.min(...same) : null };
  }

  function sliceRow(sp, carry, season) {
    const { r, cfg, opts } = carry;
    const part = C.seasonBreakdown(r)[season];
    const isLast = r.seasons[r.seasons.length - 1] === season;
    const fillers = isLast ? C.fillerOptions(r, allowedCrops(), opts, seedBuyable) : [];
    const free = isLast ? C.freeDay(r) : null;
    const filler = fillers.find((f) => f.crop.id === cfg.fillerId) || null;
    const days = r.harvests.filter((h) => h.season === season).map((h) => h.day);
    const starters = r.seasons[0] === season ? carry.starters || [] : [];
    const add = (f) => starters.reduce((t, x) => t + f(x.r), 0);
    return {
      carry, r, part, fillers, filler, isLast, free: free == null ? null : C.toSeasonDay(r.seasons, free).day,
      days, fillerDays: filler ? filler.r.harvests.map((h) => h.day) : [],
      starters, starterDays: starters.map((x) => x.r.harvests[0].day), mainDay: starters.length ? r.day : null,
      profit: part.profit * sp.tiles + (filler ? filler.r.profit : 0) + add((x) => x.profit),
      cost: part.cost * sp.tiles + (filler ? filler.r.cost : 0) + add((x) => x.cost),
      rev: part.revenue * sp.tiles + (filler ? filler.r.revenue : 0) + add((x) => x.revenue),
      revVar: (part.revVar + (filler ? filler.r.harvestDays.length * filler.r.priceVar : 0)) * sp.tiles + add((x) => x.harvestDays.length * x.priceVar * sp.tiles),
    };
  }

  // Gold spent on the crop's first day. An SFH is loaded with everything for the crop's life plus its
  // finisher; by hand you only buy the first planting then.
  function setupCost(sp, row, rows) {
    const { r } = row.carry;
    if (!r.plantDays.length) return 0;
    const st = row.carry.starters || [];
    if (sp.sfh) {
      const last = rows.find((x) => x.carry === row.carry && x.isLast);
      return r.cost + (last && last.filler ? last.filler.r.cost : 0) + st.reduce((t, x) => t + x.r.cost, 0);
    }
    const first = st.length ? st[0].r : r;
    const fert = first.fertilizer.kind !== 'none' ? first.fertilizer.cost : 0;
    return (first.crop.seed + fert) * sp.tiles;
  }

  // SFH slot contents, left to right. The SFH uses the leftmost seeds first, so the main crop's exact
  // seed count goes first and the finisher next; it switches when the main seeds run out.
  function slotList(sp, row, rows) {
    const { r, cfg } = row.carry;
    const last = rows.find((x) => x.carry === row.carry && x.isLast);
    const f = last && last.filler;
    const st = row.carry.starters || [];
    const slots = st.map((x) => `${x.r.seedsBought * sp.tiles} ${x.crop.name} seeds`).concat([`${r.seedsBought * sp.tiles} ${r.crop.name} seeds`]);
    if (f) slots.push(`${f.r.seedsBought * sp.tiles} ${f.crop.name} seeds`);
    const ferts = (r.fertilizerUsed + (f ? f.r.fertilizerUsed : 0) + st.reduce((t, x) => t + x.r.fertilizerUsed, 0)) * sp.tiles;
    if (ferts) slots.push(`${ferts} ${fertilizer(cfg.fertilizer).name}`);
    return slots;
  }

  // Crop name of a row, with its sequential crops first: "Cabbage → Carrot → Tomato".
  const chainName = (row) => (row.starters || []).map((x) => esc(x.crop.name)).concat([esc(row.r.crop.name)]).join(' → ');
  const slotsHtml = (slots) => `<span class="slots">${slots.map((s, i) => `<span class="slot"><b>${i + 1}</b> ${esc(s)}</span>`).join('')}</span>`;

  function loadText(sp, row, rows) {
    if (row.kind !== 'start') return '';
    const { r } = row.carry;
    if (!r.harvestDays.length) return '<span class="badge warn">won\'t mature</span>';
    const slots = slotList(sp, row, rows);
    return sp.sfh ? slotsHtml(slots) : esc(slots.join(', '));
  }

  function fillerCell(sp, row) {
    if (row.kind === 'empty') {
      return allowedCrops().some((c) => plantable(c, row.season)) ? '' : '<span class="hint">No crops for this season at your town rank</span>';
    }
    if (!row.r.harvestDays.length) return '';
    if (!row.isLast) return '<span class="hint">Keeps growing into next season</span>';
    if (row.free == null) return '<span class="hint">Uses the whole season</span>';
    const best = row.fillers[0];
    const head = row.filler
      ? `<b>${esc(row.filler.crop.name)}</b> from day ${row.free}`
      : `Empty from day ${row.free}`;
    let tip = '';
    if (row.filler) {
      const f = row.filler;
      const how = sp.sfh
        ? `Slot 1 holds exactly ${row.carry.r.seedsBought * sp.tiles} ${esc(row.r.crop.name)} seeds and slot 2 holds ${f.r.seedsBought * sp.tiles} ${esc(f.crop.name)} seeds. When slot 1 runs out on day ${row.free}, the SFH switches to ${esc(f.crop.name)} by itself.`
        : `Plant ${f.r.seedsBought * sp.tiles} ${esc(f.crop.name)} seeds on day ${row.free}.`;
      tip = `<div class="hint">${how} Harvest: day ${row.fillerDays.join(', ')}</div>`;
    } else if (best) {
      tip = `<div class="hint">💡 Try ${esc(best.crop.name)} for days ${row.free}–28 (+${money(pickValue(best.r))}${state.farm.auto.valueBy === 'processed' ? ' processed' : ''})</div>`;
    } else {
      tip = `<div class="hint">Nothing matures in ${D.SEASON_DAYS - row.free} days</div>`;
    }
    return `${head}${tip}`;
  }

  // Season-by-season to-do list built from the sprinkler rows: what to keep, what to load on day 1,
  // mid-season switches, what carries into the next season, and crops not grown anywhere.
  let guideOpen = true;
  function renderGuide(all) {
    if (!all.length && !curSeed) return '';
    const names = (list) => list.map((x) => esc(x.sp.name)).join(', ');
    const count = (n) => `${n} sprinkler${n === 1 ? '' : 's'}`;
    const group = (items, keyFn) => {
      const m = new Map();
      for (const it of items) {
        const k = keyFn(it);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(it);
      }
      return [...m.values()];
    };
    const daily = state.farm.guideMode === 'daily';
    const needs = daily ? shoppingNeeds(all) : null;
    const aheadNeeds = shoppingNeeds(all).map(buyAhead);
    const cards = seasonsShown().map((season) => {
      if (daily) return guideDays(all, season, needs, aheadNotice(aheadNeeds, season));
      const next = nextSeason(season);
      const items = all.map(({ sp, rows }) => ({ sp, rows, row: rows.find((r) => r.season === season) }));
      const lines = [];
      const day0 = firstDay(season);
      if (freshStart() && season === state.farm.start.season) {
        lines.push(`<li class="g-start"><span class="g-tag">Start</span> Fresh start on day ${day0}: nothing carries in from ${cap(prevSeason(season))}; all crops go in on day ${day0}. Later seasons start on day 1 as usual.</li>`);
      }

      for (const g of group(items.filter((x) => x.row.kind === 'cont'), (x) => `${x.row.r.crop.id}|${x.row.carry.start}`)) {
        const row = g[0].row;
        const more = !row.isLast ? ` It keeps going into ${cap(next)}.` : '';
        lines.push(`<li class="g-keep"><span class="g-tag keep">Keep</span> <b>${esc(row.r.crop.name)}</b> from ${cap(row.carry.start)} in ${count(g.length)} (${names(g)}). Don't clear it; no seeds needed.${more}
          <div class="hint">Harvest: day ${row.days.join(', ') || '—'}</div></li>`);
      }

      const starts = items.filter((x) => x.row.kind === 'start' && x.row.r.harvestDays.length);
      for (const g of group(starts, (x) => {
        const last = x.rows.find((r) => r.carry === x.row.carry && r.isLast);
        return [x.row.r.crop.id, x.row.carry.cfg.fertilizer, last && last.filler ? last.filler.crop.id : '', x.sp.tiles, x.sp.sfh, (x.row.starters || []).map((y) => y.crop.id)].join('|');
      }).sort((a, b) => b[0].sp.tiles * b.length - a[0].sp.tiles * a.length)) {
        const { sp, row, rows } = g[0];
        const carries = row.r.seasons.length > 1 ? ` <span class="g-tag carry">carries into ${cap(row.r.seasons[1])}</span>` : '';
        const how = sp.sfh ? `SFH slots, left to right${g.length > 1 ? ' (each)' : ''}:` : `${g.length > 1 ? 'Each: plant' : 'Plant'}`;
        const seq = row.starters.length
          ? `<div class="hint">One after another: ${row.starters.map((y, i) => `${esc(y.crop.name)} (harvest day ${row.starterDays[i]})`).join(' → ')} → ${esc(row.r.crop.name)} from day ${row.mainDay}${sp.sfh ? '; the SFH plants each next crop by itself' : ': plant the next crop on each harvest day'}.</div>`
          : '';
        lines.push(`<li class="g-plant"><span class="g-tag">Day ${day0}</span> <b>${chainName(row)}</b> in ${count(g.length)} (${names(g)})${carries}
          <div class="g-load">${how} ${loadText(sp, row, rows)}</div>${seq}
          <div class="hint">Harvest${row.starters.length ? ` ${esc(row.r.crop.name)}` : ''}: day ${row.days.join(', ')}${sp.sfh ? '' : '; replant on harvest days'}.</div></li>`);
      }

      for (const g of group(items.filter((x) => x.row.kind !== 'empty' && x.row.isLast && x.row.filler), (x) => `${x.row.r.crop.id}|${x.row.filler.crop.id}|${x.row.free}|${x.sp.sfh}`)) {
        const { sp, row } = g[0];
        const f = row.filler;
        const what = sp.sfh
          ? `slot ${(row.carry.starters || []).length + 1} (${esc(row.r.crop.name)}) is now empty, so the SFH plants <b>${esc(f.crop.name)}</b> from slot ${(row.carry.starters || []).length + 2} by itself after the harvest.`
          : `plant <b>${esc(f.crop.name)}</b> after the last ${esc(row.r.crop.name)} harvest.`;
        lines.push(`<li class="g-switch"><span class="g-tag">Day ${row.free}</span> ${count(g.length)} (${names(g)}) ${what}
          <div class="hint">Harvest: day ${row.fillerDays.join(', ')}</div></li>`);
      }

      const leaving = items.filter((x) => x.row.kind !== 'empty' && !x.row.isLast && next);
      for (const g of group(leaving, (x) => x.row.r.crop.id)) {
        lines.push(`<li class="g-carry"><span class="g-tag carry">Day 28</span> Leave <b>${esc(g[0].row.r.crop.name)}</b> planted in ${count(g.length)} (${names(g)}). It carries into ${cap(next)}.</li>`);
      }

      const idle = items.filter((x) => x.row.kind === 'empty');
      if (idle.length) lines.push(`<li class="g-idle"><span class="g-tag idle">Idle</span> ${count(idle.length)}: ${names(idle)}</li>`);

      const sd = curSeed && curSeed.of(season);
      const plotsIn = (lot) => `${lot.plots} seedling plot${lot.plots === 1 ? '' : 's'}${curSeed.split ? ` (${lot.range})` : ''}`;
      for (const lot of curSeed ? curSeed.lots : []) {
        const row = lot.of(season);
        if (row && row.kind === 'start') {
          const { r } = row;
          const fert = r.fertilizer.kind !== 'none' ? ` and ${(r.fertilizerUsed * lot.plots * 4).toLocaleString()} ${esc(r.fertilizer.name)} (all 4 tiles of each plot)` : '';
          const carries = r.seasons.length > 1 ? ` <span class="g-tag carry">carries into ${cap(r.seasons[1])}</span>` : row.nextYear ? ` <span class="g-tag carry">carries into next year</span>` : row.bridge ? ` <span class="g-tag idle">filler: cut down at the end of ${cap(row.season)}</span>` : '';
          lines.push(`<li class="g-plant g-seed"><span class="g-tag">Day ${r.day}</span> <b>${esc(r.crop.name)}</b> in ${plotsIn(lot)}${carries}
            <div class="g-load">Plant ${(r.seedsBought * lot.plots).toLocaleString()} ${esc(r.crop.name)} seedling${r.seedsBought * lot.plots === 1 ? '' : 's'}${fert}. Water every day.</div>
            <div class="hint">Harvest: day ${row.days.join(', ') || '\u2014'}</div></li>`);
        } else if (row && row.kind === 'cont') {
          lines.push(`<li class="g-keep g-seed"><span class="g-tag keep">Keep</span> <b>${esc(row.r.crop.name)}</b> plants from ${cap(row.start)} in ${plotsIn(lot)}. They wither after day 28.
            <div class="hint">Harvest: day ${row.days.join(', ') || '\u2014'}</div></li>`);
        }
      }

      const grown = new Set();
      items.forEach((x) => {
        if (x.row.kind !== 'empty' && x.row.r.harvestDays.length) grown.add(x.row.r.crop.id);
        if (x.row.filler) grown.add(x.row.filler.crop.id);
        (x.row.starters || []).forEach((y) => grown.add(y.crop.id));
      });
      const missing = allowedCrops().filter((c) => plantable(c, season) && !grown.has(c.id)).map((c) => c.name);
      if (missing.length) lines.push(`<li class="g-missing"><span class="g-tag idle">Not grown</span> ${esc(missing.join(', '))}</li>`);
      const ahead = aheadNotice(aheadNeeds, season, 'li');
      if (ahead) lines.push(ahead);

      const setupG = items.reduce((a, x) => a + (x.row.setup || 0), 0) + (sd ? sd.setup : 0);
      const spendG = items.reduce((a, x) => a + (x.row.cost || 0), 0) + (sd ? sd.cost : 0);
      const costLine = `<div class="g-cost">Buy on day ${day0}: <b>${money(setupG)}</b> · season total cost: ${money(spendG)}</div>`;
      return `<div class="guide-season"><h4>${cap(season)}</h4>${costLine}<ul>${lines.join('') || '<li class="hint">Nothing planned</li>'}</ul></div>`;
    }).join('');
    const mode = `<div class="guide-bar"><span class="seg guide-mode" role="group" aria-label="Guide mode">${[['bulk', 'Bulk'], ['daily', 'Day by day']].map(([v, t]) => `<button type="button" class="ghost small${state.farm.guideMode === v ? ' active' : ''}" data-guide-mode="${v}">${t}</button>`).join('')}</span>
      <span class="hint">${daily ? 'Every day with something to do: harvests, plantings (with what to buy) and what to leave planted.' : 'Each season at a glance: what to keep, plant and switch.'}</span></div>`;
    return `<details class="guide"${guideOpen ? ' open' : ''}><summary>Season guide: what to do and when</summary>${mode}<div class="guide-grid${daily ? ' guide-daily' : ''}">${cards}</div></details>`;
  }

  // Day-by-day season card: each day with harvests or plantings, in order. With onlyDay, returns just
  // that day's list items (for the Today view).
  function guideDays(all, season, needs, ahead = '', onlyDay = null) {
    const days = new Map(); // day -> { harvest: Map(crop name -> [where]), plant: Map(sp id -> {name, sfh, items: Map}), leave: [] }
    const at = (d) => { if (!days.has(d)) days.set(d, { harvest: new Map(), plant: new Map(), leave: [] }); return days.get(d); };
    const harvest = (d, crop, where) => { const h = at(d).harvest; if (!h.has(crop.name)) h.set(crop.name, []); h.get(crop.name).push(where); };
    const next = nextSeason(season);
    const names = new Map();
    const seedName = (lot) => (curSeed.split ? `seedling ${lot.range}` : 'seedling plots');
    for (const { sp, rows } of all) {
      names.set(sp.id, { name: sp.name, sfh: sp.sfh });
      const row = rows.find((r) => r.season === season);
      if (!row || row.kind === 'empty') continue;
      (row.starters || []).forEach((x, i) => harvest(row.starterDays[i], x.crop, sp.name));
      row.days.forEach((d) => harvest(d, row.r.crop, sp.name));
      if (row.filler) (row.fillerDays || []).forEach((d) => harvest(d, row.filler.crop, sp.name));
      if (!row.isLast && next) at(D.SEASON_DAYS).leave.push([row.r.crop.name, sp.name]);
    }
    for (const lot of curSeed ? curSeed.lots : []) {
      names.set(lot.sp.id, { name: seedName(lot), sfh: false });
      const row = lot.of(season);
      if (!row || row.kind === 'empty') continue;
      row.days.forEach((d) => harvest(d, row.r.crop, seedName(lot)));
      if (!row.isLast || row.nextYear) at(D.SEASON_DAYS).leave.push([row.r.crop.name, seedName(lot)]);
    }
    const mine = needs.filter((n) => n.season === season);
    for (const n of mine) {
      const pl = at(n.day).plant;
      if (!pl.has(n.sp)) pl.set(n.sp, { ...names.get(n.sp), first: !mine.some((m) => m.sp === n.sp && m.day < n.day), items: new Map(), gold: 0 });
      const e = pl.get(n.sp);
      const it = e.items.get(n.key) || { label: n.label, qty: 0 };
      it.qty += n.qty;
      e.items.set(n.key, it);
      e.gold += n.qty * n.unit;
    }
    const list = (xs) => xs.map(esc).join(', ');
    const lines = [...days.entries()].filter(([d]) => onlyDay == null || d === onlyDay).sort((a, b) => a[0] - b[0]).map(([d, e]) => {
      const parts = [];
      if (e.harvest.size) parts.push(`<div class="g-harvest"><b>Harvest</b> ${[...e.harvest.entries()].map(([c, w]) => `${esc(c)} <span class="hint">(${list(w)})</span>`).join('; ')}</div>`);
      if (e.plant.size) {
        // Group places that get exactly the same things.
        const same = new Map();
        for (const p of e.plant.values()) {
          const what = [...p.items.values()].map((it) => `${it.qty.toLocaleString()} ${it.label}`).join(', ');
          const verb = p.sfh ? (p.first ? 'Load SFH' : 'Top up SFH') : 'Plant';
          const k = `${verb}|${what}`;
          if (!same.has(k)) same.set(k, { verb, what, where: [], gold: 0 });
          const g = same.get(k);
          g.where.push(p.name);
          g.gold += p.gold;
        }
        const gold = [...same.values()].reduce((a, g) => a + g.gold, 0);
        const b = buyDay(season, d);
        const shop = b !== d ? ` <span class="hint">shop closed on day ${d}${closedReason(season, d) ? ` (${closedReason(season, d)})` : ''}: buy on day ${b}</span>` : '';
        parts.push(`<div class="g-load"><b>Plant</b> (${money(gold)})${shop}<ul class="g-plants">${[...same.values()].map((g) => `<li>${g.verb} ${esc(g.what)}${g.where.length > 1 ? ' each' : ''} <span class="hint">(${list(g.where)})</span></li>`).join('')}</ul></div>`);
      }
      if (e.leave.length) {
        const by = new Map();
        for (const [c, w] of e.leave) { if (!by.has(c)) by.set(c, []); by.get(c).push(w); }
        parts.push(`<div class="g-carry-note"><b>Leave planted</b> into ${cap(next)}: ${[...by.entries()].map(([c, w]) => `${esc(c)} <span class="hint">(${list(w)})</span>`).join('; ')}</div>`);
      }
      return `<li class="g-day"><span class="g-tag">Day ${d}</span> <span class="hint">${weekday(d)}</span>${parts.join('')}</li>`;
    });
    if (onlyDay != null) return lines.join('');
    const spend = mine.reduce((a, n) => a + n.qty * n.unit, 0);
    return `<div class="guide-season"><h4>${cap(season)}</h4><div class="g-cost">Season seeds and fertilizer: <b>${money(spend)}</b></div>${ahead}<ul>${lines.join('') || '<li class="hint">Nothing planned</li>'}</ul></div>`;
  }

  // ---------- Today ----------
  // One in-game day: what to harvest, plant or load, what to buy at Sam's and what to leave planted.
  let todayOpen = true;
  function renderToday(all) {
    if (!all.length && !curSeed) return '';
    const { season, day } = state.farm.today;
    const raw = shoppingNeeds(all);
    const lines = guideDays(all, season, raw, '', day);
    const buys = new Map();
    for (const n of raw.map(buyAhead)) {
      if (n.season !== season || n.day === PREBUY_DAY || buyDay(season, n.day) !== day) continue;
      const key = n.key.split('@')[0];
      const it = buys.get(key) || { label: n.base || n.label, qty: 0, gold: 0, ahead: 0, pos: shopPositions.get(key) ?? shopPositions.size };
      it.qty += n.qty;
      it.gold += n.qty * n.unit;
      if (n.ahead) it.ahead += n.qty;
      buys.set(key, it);
    }
    const items = [...buys.values()].sort((a, b) => a.pos - b.pos || a.label.localeCompare(b.label));
    const gold = items.reduce((t, it) => t + it.gold, 0);
    const closed = !shopOpen(season, day);
    const shopLine = items.length
      ? `<div class="g-load"><b>Buy at Sam's</b> (${money(gold)})${state.farm.shop.computer ? ' <span class="hint">or order online</span>' : ''}<ul class="g-plants">${items.map((it) => `<li>${it.qty.toLocaleString()} ${esc(it.label)}${it.ahead ? ` <span class="hint">(${it.ahead.toLocaleString()} for a later season)</span>` : ''} <span class="hint">(${money(it.gold)})</span></li>`).join('')}</ul></div>`
      : `<p class="hint">Nothing to buy today.${closed ? ` Sam's is closed (${closedReason(season, day)}).` : ''}</p>`;
    const st = state.farm.start;
    const before = freshStart() && season === st.season && day < st.day
      ? `<p class="hint">This is before your fresh start on ${cap(st.season)} day ${st.day}.${st.prebuy ? ' Buy the seeds bought before the start (Day −1 in the shopping plan) now.' : ''}</p>` : '';
    const nav = `<div class="controls today-controls">
        <button type="button" class="ghost small" data-today-step="-1" title="Previous day" aria-label="Previous day">&larr;</button>
        <label>Season <select id="todaySeason">${seasonOptions(season)}</select></label>
        <label>Day <input id="todayDay" type="number" min="1" max="${D.SEASON_DAYS}" value="${day}"></label>
        <button type="button" class="ghost small" data-today-step="1" title="Next day" aria-label="Next day">&rarr;</button>
        <span class="hint">${weekday(day)}${closed ? ` · Sam's closed (${closedReason(season, day)})` : ''}</span>
      </div>`;
    return `<details class="guide today"${todayOpen ? ' open' : ''}><summary>Today: ${cap(season)} day ${day}</summary>${nav}${before}
      <div class="guide-season today-body">${lines ? `<ul>${lines}</ul>` : '<p class="hint">No harvests or plantings today.</p>'}${shopLine}</div></details>`;
  }

  // ---------- Shopping plan ----------
  // Sam's General Store: day 1 of every season is a Monday, closed Wednesdays. Festival days are
  // treated as closed when festivalsClosed is on (the safe assumption).
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const ORDER_MAX_TYPES = 20; // Sturdy computer: up to 20 different items per online order
  const shopPositions = new Map(D.SHOP_ORDER.map((key, i) => [key, i]));
  const weekday = (day) => WEEKDAYS[(day - 1) % 7];
  const FESTIVAL_DAYS = { spring: [10, 21], summer: [12, 27], fall: [15, 28], winter: [17, 18, 19, 20, 21, 28] };

  function shopOpen(season, day) {
    const shop = state.farm.shop;
    if (shop.computer) return true;
    if (weekday(day) === 'Wed') return false;
    return !(shop.festivalsClosed && FESTIVAL_DAYS[season].includes(day));
  }

  // Seeds are only sold in their season, so buy on the day you need them or the last open day before it.
  function buyDay(season, day) {
    for (let d = day; d >= 1; d--) if (shopOpen(season, d)) return d;
    return day;
  }

  // Seeds Sam sells only in another season are bought ahead on the last open day of that season. On a
  // fresh start, ones whose shop season doesn't come before they're planted are bought before the start
  // (day 0, shown as Day -1 of the start season).
  const PREBUY_DAY = 0;
  function buyAhead(n) {
    const sold = n.key.startsWith('seed:') && D.SHOP_SEED_SEASON[n.crop.id];
    if (!sold || sold === n.season) return n;
    // Marked with * in the shopping plan and farm map; `when` names the season they're planted in.
    const ahead = { ahead: true, key: `${n.key}@${n.season}`, base: n.label, label: `${n.label}*` };
    if (freshStart() && !soldEarlier(sold, n.season)) {
      return Object.assign({}, n, ahead, { season: state.farm.start.season, day: PREBUY_DAY, when: cap(n.season) });
    }
    const when = seasonsShown().indexOf(sold) < seasonsShown().indexOf(n.season) ? cap(n.season) : `next ${cap(n.season)}`;
    return Object.assign({}, n, ahead, { season: sold, day: D.SEASON_DAYS, when });
  }

  // Footnote for the * items in a list of needs: "* Lily seeds: for Fall. ...".
  function aheadFootnote(needs) {
    const by = new Map();
    for (const n of needs) {
      if (!n.ahead) continue;
      if (!by.has(n.when)) by.set(n.when, new Set());
      by.get(n.when).add(n.base);
    }
    return [...by.entries()].map(([when, labels]) => `* For ${esc(when)}: ${esc([...labels].join(', '))}`).join('<br>');
  }

  // SFH sprinklers whose first crop next season needs seeds Sam only sells this season (e.g. Lily for
  // Fall) can be loaded with them on this season's last shop day, since nothing from next season has to
  // go in first. Returns those loads as needs in the shop season (marked *, `orig` is the next-season need).
  function preloads(all, raw) {
    const out = [];
    for (const { sp } of all) {
      if (!sp.sfh) continue;
      const mine = raw.filter((n) => n.sp === sp.id);
      for (const season of D.SEASONS) {
        const inSeason = mine.filter((n) => n.season === season);
        if (!inSeason.length) continue;
        const first = Math.min(...inSeason.map((n) => n.day));
        const seeds = inSeason.filter((n) => n.day === first && n.key.startsWith('seed:'));
        const prev = prevSeason(season);
        if (!seeds.length || !seeds.every((n) => D.SHOP_SEED_SEASON[n.crop.id] === prev) || !soldEarlier(prev, season)) continue;
        for (const n of seeds) {
          const a = buyAhead(n);
          if (a.day === PREBUY_DAY) continue;
          out.push(Object.assign({}, a, { day: buyDay(prev, D.SEASON_DAYS), orig: n }));
        }
      }
    }
    return out;
  }

  // Heads-up for seeds that have to be bought this season for a later one, because Sam only sells them
  // now (e.g. Lily for Fall, bought in Summer). Needs come from shoppingNeeds().map(buyAhead).
  function aheadNotice(needs, season, tag) {
    const items = new Map();
    for (const n of needs) {
      if (!n.ahead || n.season !== season || n.day === PREBUY_DAY) continue;
      const it = items.get(n.key) || { label: `${n.base} for ${n.when}`, qty: 0, gold: 0 };
      it.qty += n.qty;
      it.gold += n.qty * n.unit;
      items.set(n.key, it);
    }
    if (!items.size) return '';
    const what = [...items.values()].map((it) => `${it.qty.toLocaleString()} ${esc(it.label)} (${money(it.gold)})`).join(', ');
    const msg = `<b>Buy ahead</b> by day ${buyDay(season, D.SEASON_DAYS)}: Sam only sells these in ${cap(season)}. ${what}`;
    return tag === 'li' ? `<li class="g-ahead"><span class="g-tag carry">Buy ahead</span> ${msg.replace('<b>Buy ahead</b> ', '')}</li>` : `<p class="g-ahead">${msg}</p>`;
  }

  function closedReason(season, day) {
    if (weekday(day) === 'Wed') return 'closed Wednesdays';
    return state.farm.shop.festivalsClosed && FESTIVAL_DAYS[season].includes(day) ? 'festival day' : '';
  }

  // What has to be bought for each planting day (main crop replants and finishers alike).
  function shoppingNeeds(all) {
    const needs = [];
    let cur = null;
    const add = (season, day, key, label, qty, unit, crop) => { if (qty > 0) needs.push({ season, day, key, label, qty, unit, sp: cur.id, crop }); };
    const addResult = (r, tiles) => {
      const fert = r.fertilizer;
      r.plantDays.forEach((d, i) => {
        const at = C.toSeasonDay(r.seasons, d);
        add(at.season, at.day, `seed:${r.crop.id}`, `${r.crop.name} seeds`, tiles, r.crop.seed, r.crop);
        if (fert.kind !== 'none' && (i === 0 || r.reapply)) add(at.season, at.day, `fert:${fert.id}`, fert.name, tiles, fert.cost, r.crop);
      });
    };
    for (const { sp, rows } of all) {
      cur = sp;
      for (const row of rows) {
        if (row.kind !== 'start' || !row.r.plantDays.length) continue;
        for (const x of row.carry.starters || []) addResult(x.r, sp.tiles);
        addResult(row.carry.r, sp.tiles);
        const last = rows.find((x) => x.carry === row.carry && x.isLast);
        if (last && last.filler) addResult(last.filler.r, sp.tiles);
      }
    }
    // Seedling plots: one seedling per plot, fertilizer on all 4 of its tiles.
    if (curSeed) {
      for (const lot of curSeed.lots) {
        cur = lot.sp;
        for (const row of lot.rows) {
          if (row.kind !== 'start') continue;
          const { r } = row;
          add(row.season, r.day, `seedling:${r.crop.id}`, `${r.crop.name} seedlings`, r.seedsBought * lot.plots, r.crop.seed, r.crop);
          if (r.fertilizer.kind !== 'none') add(row.season, r.day, `fert:${r.fertilizer.id}`, r.fertilizer.name, r.fertilizerUsed * lot.plots * 4, r.fertilizer.cost, r.crop);
        }
      }
    }
    return needs;
  }

  function samPrice(n, season) {
    if (n.key.startsWith('fert:')) {
      const base = D.FERTILIZERS.find((f) => `fert:${f.id}` === n.key);
      if (!C.rankAllows(base.shopRank, state.settings.rank)) return { samUnit: null, note: `Sam's requires town rank ${base.shopRank}` };
      return { samUnit: base.cost, note: base.cost === n.unit ? '' : `${money(base.cost)}g each at Sam's` };
    }
    const stocked = D.SHOP_SEED_SEASON[n.crop.id];
    if (stocked && stocked !== season && !n.ahead) return { samUnit: null, note: `Sam's sells these in ${cap(stocked)} only` };
    if (!C.rankAllows(n.crop.rank, state.settings.rank)) return { samUnit: null, note: `Sam's requires town rank ${n.crop.rank}` };
    return { samUnit: n.unit, note: stocked && stocked !== season ? `sold in ${cap(stocked)}` : '' };
  }

  let shopOpenDetails = true;
  function renderShop(all) {
    if (!all.length && !curSeed) return '';
    const shop = state.farm.shop;
    const st = state.farm.start;
    const anySfh = all.some(({ sp }) => sp.sfh);
    const tripView = shop.view === 'trips';
    const cards = () => {
      const needs = shoppingNeeds(all).map(buyAhead);
      return seasonsShown().map((season) => {
      const seasonNeeds = needs.filter((x) => x.season === season);
      // * footnote: how many of each seed are for a later season ("80 Lily seeds for Fall").
      const aheadQty = new Map();
      for (const n of seasonNeeds) if (n.ahead) aheadQty.set(`${n.base}|${n.when}`, (aheadQty.get(`${n.base}|${n.when}`) || 0) + n.qty);
      const foot = [...aheadQty.entries()].map(([k, q]) => { const [label, when] = k.split('|'); return `* Includes ${q.toLocaleString()} ${esc(label)} for ${esc(when)}.`; }).join('<br>');
      const trips = new Map(); // buy day -> item quantities and planting days moved by closures
      for (const n of seasonNeeds) {
        const b = buyDay(season, n.day);
        if (!trips.has(b)) trips.set(b, { items: new Map(), forDays: new Set() });
        const t = trips.get(b);
        if (n.day !== b && !n.ahead) t.forDays.add(n.day);
        // Seeds bought ahead share a row with the same seeds for this season; their counts get a *.
        const key = n.key.split('@')[0];
        const it = t.items.get(key) || { label: n.base || n.label, qty: 0, ahead: 0, unit: n.unit, ...samPrice(n, season) };
        it.qty += n.qty;
        if (n.ahead) it.ahead += n.qty;
        t.items.set(key, it);
      }
      const sorted = [...trips.entries()].sort((a, b) => a[0] - b[0]);
      const totalAt = (items, price) => [...items.values()].reduce((sum, it) => sum + it.qty * (it[price] ?? 0), 0);
      const seasonTotal = sorted.reduce((sum, [, t]) => sum + totalAt(t.items, 'unit'), 0);
      const samSeasonTotal = sorted.reduce((sum, [, t]) => sum + totalAt(t.items, 'samUnit'), 0);
      const budgetCost = Math.max(seasonTotal, samSeasonTotal);
      const shortfall = freshStart() && season === st.season && st.gold > 0 && budgetCost > st.gold
        ? `<p class="hint neg">${samSeasonTotal > seasonTotal ? "Sam's bulk subtotal" : 'Planned bulk cost'} is <b>${money(budgetCost - st.gold)}g</b> over your ${money(st.gold)}g starting gold.${st.goldFor === 'firstDay' ? ' First day only budgets for the first planting, not the whole season.' : ''}</p>` : '';
      const cell = (it) => (it ? `${it.qty.toLocaleString()}${it.ahead ? '<b title="Includes seeds for a later season (see below)">*</b>' : ''} <span class="hint">(${money(it.qty * it.unit)})</span>` : '');
      const orderTypes = (items) => [...items.values()].filter((it) => it.samUnit !== null).length;
      const ordersHint = (n) => (shop.computer && n > ORDER_MAX_TYPES ? `${n} item types: an online order holds up to ${ORDER_MAX_TYPES}, so place ${Math.ceil(n / ORDER_MAX_TYPES)} orders.` : '');
      const rowsHtml = sorted.map(([day, t], i) => {
        // Bulk = this day's items plus everything bought on later days this season.
        const bulk = new Map();
        for (const [, later] of sorted.slice(i)) {
          for (const [k, it] of later.items) {
            const b = bulk.get(k) || { ...it, qty: 0, ahead: 0 };
            b.qty += it.qty;
            b.ahead += it.ahead;
            bulk.set(k, b);
          }
        }
        const pos = (k) => shopPositions.get(k) ?? shopPositions.size;
        const keys = [...bulk.keys()].filter((k) => !tripView || t.items.has(k)).sort((a, b) => pos(a) - pos(b)
          || bulk.get(a).label.localeCompare(bulk.get(b).label));
        const todayOrders = ordersHint(orderTypes(t.items)), bulkOrders = ordersHint(orderTypes(bulk));
        const ahead = [...t.forDays].sort((a, b) => a - b).map((d) => `day ${d} (${closedReason(season, d)})`);
        const notes = [
          ahead.length ? `Includes what you need on ${ahead.join(', ')}; the shop is closed then.` : '',
          todayOrders && `This day: ${todayOrders}`,
          !tripView && bulkOrders && `Bulk: ${bulkOrders}`,
        ].filter((x) => x);
        const showSam = [...(tripView ? t.items : bulk).values()].some((it) => it.samUnit !== it.unit);
        const span = keys.length + 1 + Number(showSam) + Number(notes.length > 0);
        const itemRows = keys.map((k, j) => {
          const it = bulk.get(k);
          return `<tr class="${j === 0 ? 'day-first' : ''}">${j === 0 ? `<td class="left nowrap day-cell" rowspan="${span}">${day === PREBUY_DAY ? '<b>Day \u22121</b> before your start' : `<b>Day ${day}</b> ${weekday(day)}`}</td>` : ''}
            <td class="left">${esc(it.label)}${it.note ? ` <small class="hint">${esc(it.note)}</small>` : ''}</td><td>${cell(t.items.get(k))}</td>${tripView ? '' : `<td>${cell(it)}</td>`}</tr>`;
        }).join('');
        const totalRow = `<tr class="day-total"><td class="left">${showSam ? 'Planned gold' : 'Gold'}</td><td><strong>${money(totalAt(t.items, 'unit'))}</strong></td>${tripView ? '' : `<td><strong>${money(totalAt(bulk, 'unit'))}</strong></td>`}</tr>`;
        const samRow = showSam ? `<tr class="day-sam"><td class="left">At Sam's</td><td>${money(totalAt(t.items, 'samUnit'))}</td>${tripView ? '' : `<td>${money(totalAt(bulk, 'samUnit'))}</td>`}</tr>` : '';
        const noteRow = notes.length ? `<tr><td colspan="${tripView ? 2 : 3}" class="left hint">${notes.join('<br>')}</td></tr>` : '';
        return itemRows + totalRow + samRow + noteRow;
      }).join('');
      const body = rowsHtml
        ? `<table class="data shop-table"><thead><tr><th class="left">Buy on</th><th class="left">Item</th><th title="What to buy on this day: count (gold)">This day</th>${tripView ? '' : `<th title="Everything still needed this season, bought in one go on this day, including this day's items: count (gold). With an SFH you can load it all into the slots then">Bulk: this day to end of season</th>`}</tr></thead><tbody>${rowsHtml}</tbody></table>`
        : '<p class="hint">Nothing to buy</p>';
      return `<div class="guide-season"><h4>${cap(season)}</h4><div class="g-cost">Season shopping total: <b>${money(seasonTotal)}</b></div>${shortfall}${body}${foot ? `<p class="hint g-foot">${foot}</p>` : ''}</div>`;
      }).join('');
    };
    const closedTip = Object.entries(FESTIVAL_DAYS).map(([s, d]) => `${cap(s)} ${d.join(', ')}`).join('; ');
    return `<details class="guide shop"${shopOpenDetails ? ' open' : ''}><summary>Shopping plan: what to buy each day</summary>
      <div class="controls shop-controls">
        <span class="seg shop-view" role="group" aria-label="Shopping plan view">${[['bulk', 'Each trip + bulk'], ['trips', 'Each trip only']].map(([v, t]) => `<button type="button" class="ghost small${(shop.view || 'bulk') === v ? ' active' : ''}" data-shop-view="${v}" title="${v === 'bulk' ? 'Also show a Bulk column: everything still needed this season if you buy it all on that day' : 'Only list what to buy on each trip'}">${t}</button>`).join('')}</span>
        <label title="With a Sturdy computer you order from Sam's online at any time, including Wednesdays and festival days. The delivery bird brings it to your mailbox within seconds. Each order holds up to ${ORDER_MAX_TYPES} different items"><input id="shopComputer" type="checkbox"${shop.computer ? ' checked' : ''}> I have a Sturdy computer (order online any day)</label>
        <label title="Festival days: ${closedTip}"><input id="shopFestivals" type="checkbox"${shop.festivalsClosed ? ' checked' : ''}${shop.computer ? ' disabled' : ''}> Avoid festival days</label>
        <span class="hint">Sam's General Store: day 1 is a Monday; closed Wednesdays (days 3, 10, 17, 24).</span>
      </div>
      <p class="hint"><b>This day</b> covers that trip.${tripView ? ' Switch to <b>Each trip + bulk</b> to see what to buy if you stock up for the rest of the season instead.' : ` <b>Bulk: this day to end of season</b> includes that trip and every later one this season. ${anySfh ? 'Buy in bulk to stock your SFHs up front. ' : ''}`} Counts marked <b>*</b> include seeds for a later season: Sam sells them only now, so they're bought on this season's last open day (e.g. Lily seeds for Fall, bought in Summer), or on <b>Day −1</b> when bought before a fresh start. When shown, <b>At Sam's</b> leaves out items Sam doesn't sell at your town rank; <b>Planned gold</b> includes them.</p>
      <div class="guide-grid">${cards()}</div></details>`;
  }

  function renderFarm() {
    const sps = activeSps();
    renderAuto();

    const all = sps.map((sp) => ({ sp, rows: computeSprinkler(sp) }));
    const seed = seedlingRows();
    curSeed = seed;
    // Sales are counted with the farm's safety margin for random quality (see safeRev), so every profit
    // shown is safe sales minus costs. The margin is per season over the whole farm, seedling plots included.
    const avgRev = Object.fromEntries(D.SEASONS.map((s) => [s, 0]));
    const revVar = Object.fromEntries(D.SEASONS.map((s) => [s, 0]));
    for (const { rows } of all) for (const row of rows) { avgRev[row.season] += row.rev || 0; revVar[row.season] += row.revVar || 0; }
    if (seed) for (const row of seed.rows) { avgRev[row.season] += row.rev; revVar[row.season] += row.revVar; }
    const safeSales = Object.fromEntries(D.SEASONS.map((s) => [s, safeRev(avgRev[s], revVar[s])]));
    const safeFactor = Object.fromEntries(D.SEASONS.map((s) => [s, avgRev[s] > 0 ? safeSales[s] / avgRev[s] : 1]));
    for (const { rows } of all) for (const row of rows) if (row.rev != null) row.profit = row.rev * safeFactor[row.season] - row.cost;
    if (seed) for (const row of seed.rows) row.profit = row.rev * safeFactor[row.season] - row.cost;
    // A fresh start's last season leaves the yearly plan's carried crops growing into next year.
    const lastS = freshStart() ? planOrder()[3] : null;
    const intoNext = lastS ? (yearlyLayout().carried[planOrder()[0]] || {}) : {};
    const html = all.map(({ sp, rows }) => {
      const year = rows.reduce((a, row) => a + row.profit, 0);
      const body = rows.map((row, ri) => {
        const next = rows[(ri + 1) % rows.length];
        const after = row.profit - (next.cost || 0);
        const cfg = sp.seasons[row.season];
        let crop, fert;
        if (row.kind === 'cont') {
          crop = `<span class="cont">${esc(row.r.crop.name)} <span class="badge">from ${cap(row.carry.start)}</span></span>`;
          fert = esc(fertilizer(row.carry.cfg.fertilizer).name);
        } else if (row.kind === 'empty') {
          crop = '<span class="hint">empty</span>';
          fert = '';
        } else {
          const span = row.season === lastS && intoNext[sp.id] === cfg.cropId ? ` <span class="badge next-year" title="Leave it growing: the yearly plan carries it into ${cap(nextSeason(row.season))}. This year's numbers stop at the end of ${cap(row.season)}">grows into next year</span>`
            : cfg.span ? ` <span class="badge" title="Keeps replanting into ${cap(nextSeason(row.season))} instead of stopping at day 28">grows into ${cap(nextSeason(row.season))}</span>` : cfg.cut ? ` <span class="badge" title="Could keep growing into ${cap(nextSeason(row.season))}, but the yearly plan puts another crop here then: clear it after day 28">cleared after ${cap(row.season)}</span>` : '';
          crop = `${chainName(row)}${span}`;
          fert = esc(fertilizer(cfg.fertilizer).name);
        }
        const harvest = row.kind === 'empty' ? '' : `${row.part.harvests + row.starters.length}${row.days.length || row.starters.length ? ` <span class="days">day ${row.starterDays.concat(row.days).join(', ')}</span>` : ''}`;
        return `<tr class="${row.kind}" data-season="${row.season}" data-crop="${row.kind === 'empty' ? '' : esc(row.r.crop.id)}" data-filler="${row.filler ? esc(row.filler.crop.id) : ''}" data-starters="${(row.starters || []).map((x) => esc(x.crop.id)).join(' ')}"${cfg.span && row.kind === 'start' ? ' data-span' : ''}>
          <td class="season-cell">${cap(row.season)}${firstDay(row.season) > 1 ? `<div class="hint">from day ${firstDay(row.season)}</div>` : ''}</td>
          <td class="left">${crop}</td>
          <td>${fert}</td>
          <td class="left">${harvest}</td>
          <td class="left">${loadText(sp, row, rows)}${row.setup ? `<div class="hint">Cost on day ${firstDay(row.season)}: ${money(row.setup)}</div>` : ''}</td>
          <td class="left filler">${fillerCell(sp, row)}</td>
          <td class="${signClass(row.profit)}">${row.kind === 'empty' ? '' : `${money(row.profit)}<div class="hint after-next ${signClass(after)}" title="This season's profit minus the seeds and fertilizer for ${cap(next.season)} on this sprinkler">after ${cap(next.season)} supplies: ${money(after)}</div>`}</td>
        </tr>`;
      }).join('');
      const type = D.SPRINKLERS.find((t) => t.id === sp.type);
      return `<div class="sprinkler" data-sp="${esc(sp.id)}" id="sp-${esc(sp.id)}">
        <div class="sp-head">
          <strong class="sp-label">${esc(sp.name)}</strong>
          <span class="hint">${esc(type.name)}, ${sp.tiles} tiles${sp.sfh ? ', Auto SFH' : ''}</span>
          ${sp.sfh && handSkills() ? `<span class="hint skill-note" title="SFH harvests don't trigger skills">${handSkills()} not applied</span>` : ''}
          <span class="grow"></span>
          <span class="sp-year">Year: <strong class="${signClass(year)}">${money(year)}</strong></span>
        </div>
        <div class="table-wrap"><table class="data farm">
          <thead><tr><th>Season</th><th>Crop</th><th>Fertilizer</th><th>Harvests</th><th>Load for season</th><th>Last days of season</th><th>Profit</th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
      </div>`;
    }).join('');
    $('#farmList').innerHTML = html;

    const tiles = sps.reduce((a, sp) => a + sp.tiles, 0);
    const sum = (season, key) => all.reduce((a, { rows }) => a + (rows.find((r) => r.season === season)[key] || 0), 0) + (seed ? seed.of(season)[key] || 0 : 0);
    const setup = Object.fromEntries(D.SEASONS.map((s) => [s, sum(s, 'setup')]));
    const minSetup = Object.fromEntries(D.SEASONS.map((s) => [s, sum(s, 'minSetup') + (seed ? seed.of(s).setup : 0)]));
    const nextBuy = Object.fromEntries(D.SEASONS.map((s) => {
      const d = all.map(({ rows }) => rows.find((r) => r.season === s).nextBuy).filter((x) => x);
      return [s, d.length ? Math.min(...d) : null];
    }));
    const spend = Object.fromEntries(D.SEASONS.map((s) => [s, sum(s, 'cost')]));
    const yearOf = (m) => D.SEASONS.reduce((a, s) => a + m[s], 0);
    const totals = Object.fromEntries(D.SEASONS.map((s) => [s, safeSales[s] - spend[s]]));
    const year = yearOf(totals);
    const shown = seasonsShown();
    const first = freshStart() ? state.farm.start.season : 'spring';
    const cells = (m, fmt) => shown.map((s) => fmt(s, m[s])).join('');
    const fund = fundRows(totals, spend, shown, first, minSetup, seed);
    const cut = shown.filter((s) => avgRev[s] > 0).map((s) => `${cap(s)} ${Math.round((1 - safeFactor[s]) * 100)}%`);
    $('#farmSummary').innerHTML = sps.length || seed
      ? `<p class="first-day">${sps.length} sprinklers, ${tiles} tiles${seed ? `, ${seed.plots} seedling plot${seed.plots === 1 ? '' : 's'}` : ''}. <b>Gold needed on ${cap(first)} day ${firstDay(first)}${freshStart() ? ' (your start)' : ''}: ${money(setup[first])}</b>
          ${minSetup[first] < setup[first] ? `<br>Low on gold? The minimum is <b>${money(minSetup[first])}</b>. That pays for the first planting on every sprinkler; buy the rest${nextBuy[first] ? ` by day ${nextBuy[first]}, when the first replant or finisher is due` : ' later'}.` : ''}</p>
        <table class="data narrow farm-costs"><thead><tr><th></th>${shown.map((s) => `<th>${cap(s)}</th>`).join('')}<th>Year</th></tr></thead>
        <tbody>
          <tr><th class="left" title="Cost to load everything into the SFHs for crops started on this day (including their finishers and any carryover plantings). For hand planting, only the first planting. See Shopping plan for actual trip totals.">Setup on first day</th>${cells(setup, (s, v) => `<td>${money(v)}<div class="hint">day ${firstDay(s)}</div></td>`)}<td>${money(yearOf(setup))}</td></tr>
          <tr><th class="left" title="Only the seeds and fertilizer for the first planting on every sprinkler. Load the SFH with just that, then top it up before the next replant or finisher">Minimum on first day</th>${cells(minSetup, (s, v) => `<td>${money(v)}${nextBuy[s] ? `<div class="hint">rest by day ${nextBuy[s]}</div>` : ''}</td>`)}<td>${money(yearOf(minSetup))}</td></tr>
          <tr><th class="left" title="All seeds and fertilizer used during the season (main crop replants and finishers included)">Total cost</th>${cells(spend, (s, v) => `<td>${money(v)}</td>`)}<td><strong>${money(yearOf(spend))}</strong></td></tr>
          <tr class="sales"><th class="left" title="Expected sales of everything harvested, lowered for random quality: the 95% low end of their spread, and at most 95% of the average">Sales (safe estimate)</th>${cells(safeSales, (s, v) => `<td>${money(v)}</td>`)}<td>${money(yearOf(safeSales))}</td></tr>
          <tr><th class="left" title="Safe sales minus total cost">Profit</th>${cells(totals, (s, v) => `<td class="${signClass(v)}">${money(v)}</td>`)}<td class="${signClass(year)}"><strong>${money(year)}</strong></td></tr>
          ${seed ? (() => { const sp = Object.fromEntries(D.SEASONS.map((s) => [s, seed.of(s).profit])); const y = yearOf(sp); return `<tr class="seed-profit"><th class="left hint" title="The seedling plots' share of the profit above (their seedlings and fertilizer, and their fruit at safe sales)">of which seedling plots</th>${cells(sp, (s, v) => `<td class="hint">${money(v)}</td>`)}<td class="hint">${money(y)}</td></tr>`; })() : ''}
          ${fund.rows}
        </tbody></table>${cut.length ? `<p class="hint sales-note">Sales and profits are counted below the average expected sales, to allow for random crop quality (95% chance of doing at least this well): ${cut.join(', ')}.</p>` : ''}${state.farm.auto.valueBy === 'processed' ? '<p class="hint value-note">Auto-plan values crops by their best processed product. Sales and profits here are still raw crop sales; see Processing stations for the machines needed.</p>' : ''}${fund.notes}`
      : '';
    lastProduce = farmProduce(all);
    renderOfferings();
    $('#farmProduce').innerHTML = sps.length || seed ? `${produceTable()}${stationsTable(all)}` : '';
    $('#farmGuide').innerHTML = renderGuide(all);
    $('#farmToday').innerHTML = renderToday(all);
    $('#farmShop').innerHTML = renderShop(all);
    $('#farmMap').innerHTML = renderMap(state.farm.sprinklers.map((sp) => all.find((x) => x.sp === sp) || { sp, rows: null }));
    renderFruit();
  }

  // ---------- Seedling plots ----------

  // A fruit on `plots` seedling plots; it withers after its second season. how: 'actual' (planted on its
  // season's first day, a fresh start's start day, and cut off at the end of a fresh start's first year),
  // 'steady' (the yearly cadence: day 1, full life) or 'bridge' (a fresh start's start season only).
  // Fertilizer 'best' is chosen on the steady run (or the bridge run), so it doesn't change at year end.
  function fruitRun(fruit, season, plots, how = 'actual') {
    const fr = state.farm.fruit;
    const fresh = freshStart();
    const day = how === 'steady' ? 1 : firstDay(season);
    const max = how === 'bridge' ? 1 : how === 'steady' || !fresh ? 2 : Math.min(2, seasonsLeft(season));
    const sim = (fid, d, m) => C.simulate(fruit, {
      season, day: d, tiles: plots * 4, maxSeasons: m, fertilizer: fertilizer(fid),
      seedUpgrade: state.settings.seedlingUpgrade, reapplyFertilizer: true, qualitySkill: state.settings.qualitySkill,
      doubleCrop: state.settings.doubleCrop, cropPrice: state.settings.cropPrice,
    });
    const ferts = fr.fertilizer === 'best' ? D.FERTILIZERS.map((f) => f.id) : [fr.fertilizer];
    const pickBy = how === 'bridge' ? [day, max] : [1, 2];
    const fid = ferts.map((id) => [id, sim(id, ...pickBy).perTile.profit]).reduce((x, y) => (y[1] > x[1] ? y : x))[0];
    return sim(fid, day, max);
  }
  // A fresh start's first planting on its start day that loses money (planted too late) is left out.
  const fruitLate = (season, r) => freshStart() && season === state.farm.start.season && r && r.profit <= 0;

  // One pair of seasons on all the plots (keyed by the first season): the picked fruit, or the best at your
  // rank for the yearly cadence. r: this plan's run; rs: the steady yearly run, used to choose the rotation.
  function fruitPair(season) {
    const fr = state.farm.fruit;
    const pool = D.SEEDLING_FRUITS.filter((f) => f.seasons[0] === season);
    const pick = fr.picks[season];
    let f = null, rs = null;
    if (pick === 'best') {
      for (const x of pool.filter((y) => C.rankAllows(y.rank, state.settings.rank))) {
        const run = fruitRun(x, season, fr.plots, 'steady');
        if (!rs || run.perTile.profit > rs.perTile.profit) { rs = run; f = x; }
      }
    } else if (pick !== 'none') { f = D.SEEDLING_FRUITS.find((x) => x.id === pick); rs = fruitRun(f, season, fr.plots, 'steady'); }
    let r = f ? fruitRun(f, season, fr.plots) : null;
    const late = pick === 'best' && fruitLate(season, r);
    if (late) r = null;
    return { season, pool, pick, r, rs, late, needRank: pool.length ? pool[0].rank : '' };
  }

  // The rotation is chosen on the yearly cadence, so a fresh start's first year leads into the same
  // rotation every year after.
  function fruitPlan() {
    const pairs = Object.fromEntries(D.SEASONS.map((s) => [s, fruitPair(s)]));
    const total = (rot, k) => FRUIT_ROTATIONS[rot].reduce((a, s) => a + (pairs[s][k] ? pairs[s][k].profit : 0), 0);
    const rot = FRUIT_ROTATIONS[state.farm.fruit.rotation] ? state.farm.fruit.rotation : (total('summer', 'rs') > total('spring', 'rs') ? 'summer' : 'spring');
    const other = rot === 'spring' ? 'summer' : 'spring';
    return { pairs, rot, used: FRUIT_ROTATIONS[rot].map((s) => pairs[s]), year: total(rot, 'r'), other: total(other, 'r') };
  }

  // Grow every crop (or the Even harvests focus) also grows every seedling fruit (at your rank), so the plots are split.
  const splitSeeds = () => { const a = state.farm.auto; return a.coverAll || a.goal === 'even'; };

  // Split plan: each rotation (Spring-Summer + Fall-Winter, or Summer-Fall + Winter-Spring) gets enough
  // plots for one plot of each of its fruits; spare plots go to the best fruit (or the picked one) of the
  // rotation that earns more (or the chosen rotation). 'Nothing' leaves a pair out. Too few plots: each
  // plot goes where it adds the most fruits, best fruits first. Lots are runs of plots with the same fruits.
  function fruitSplit() {
    const fr = state.farm.fruit;
    const lists = {};
    for (const s of D.SEASONS) {
      const pick = fr.picks[s];
      if (pick === 'none') { lists[s] = []; continue; }
      const ranked = D.SEEDLING_FRUITS.filter((f) => f.seasons[0] === s && (f.id === pick || C.rankAllows(f.rank, state.settings.rank)))
        .map((f) => ({ f, r: fruitRun(f, s, 1, 'steady') })).sort((x, y) => y.r.profit - x.r.profit);
      const i = ranked.findIndex((x) => x.f.id === pick);
      if (i > 0) ranked.unshift(ranked.splice(i, 1)[0]);
      lists[s] = ranked;
    }
    const rots = Object.keys(FRUIT_ROTATIONS);
    const value = (rot) => FRUIT_ROTATIONS[rot].reduce((t, s) => t + (lists[s].length ? lists[s][0].r.profit : 0), 0);
    const pref = FRUIT_ROTATIONS[fr.rotation] ? fr.rotation : (value('summer') > value('spring') ? 'summer' : 'spring');
    const other = rots.find((x) => x !== pref);
    const n = { spring: 0, summer: 0 };
    const gain = (rot) => FRUIT_ROTATIONS[rot].filter((s) => n[rot] < lists[s].length).length;
    for (let k = 0; k < fr.plots; k++) n[gain(other) > gain(pref) ? other : pref]++;
    const chunks = (s, m) => {
      const L = lists[s];
      if (!L.length) return [[null, m]];
      const out = L.slice(0, Math.min(L.length, m)).map((x) => [x.f, 1]);
      out[0][1] += m - out.length;
      return out;
    };
    const lots = [];
    let first = 1;
    for (const rot of [pref, other]) {
      if (!n[rot]) continue;
      const [sa, sb] = FRUIT_ROTATIONS[rot];
      const A = chunks(sa, n[rot]), B = chunks(sb, n[rot]);
      let i = 0, j = 0;
      while (i < A.length && j < B.length) {
        const k = Math.min(A[i][1], B[j][1]);
        const plantings = [[sa, A[i][0]], [sb, B[j][0]]].filter(([, f]) => f).map(([s, f]) => ({ season: s, r: fruitRun(f, s, k) })).filter((p) => !fruitLate(p.season, p.r));
        lots.push({ plots: k, first, plantings });
        first += k;
        A[i][1] -= k; B[j][1] -= k;
        if (!A[i][1]) i++;
        if (!B[j][1]) j++;
      }
    }
    const skipped = D.SEASONS.flatMap((s) => lists[s].slice(n[rots.find((r) => FRUIT_ROTATIONS[r].includes(s))]).map((x) => x.f.name));
    const need = rots.reduce((t, rot) => t + Math.max(...FRUIT_ROTATIONS[rot].map((s) => lists[s].length)), 0);
    return { lots, pref, skipped, need };
  }

  // The seedling plots season by season, like sprinklers: lots of plots that share their fruits, each with
  // rows 'start' (planted this season), 'cont' (still growing from last season) or 'empty'. Gold is for the
  // lot's plots; sales are raw averages here (renderFarm applies the farm's safety margin). rows: every
  // lot's rows; of(s): the season's totals over all lots. null without plots.
  const isSeedSp = (id) => String(id).startsWith('seedlings');
  function seedlingRows() {
    const fr = state.farm.fruit;
    if (!fr.plots) return null;
    const split = splitSeeds();
    const sp = split ? fruitSplit() : null;
    const plan = split ? null : fruitPlan();
    const raw = split ? sp.lots : [{ plots: fr.plots, first: 1, plantings: plan.used.filter((x) => x.r).map((x) => ({ season: x.season, r: x.r })) }];
    // Fresh start: seasons a lot's rotation doesn't reach in the first year (it starts later, or its first
    // planting came too late to pay) get a filler: the best fruit at your rank for that season alone, cut
    // down at the end of it. A season stays empty when no filler pays for itself; gaps say why.
    const gaps = [];
    if (freshStart()) {
      const pool = D.SEEDLING_FRUITS.filter((f) => C.rankAllows(f.rank, state.settings.rank));
      for (const lot of raw) {
        const covered = new Set(lot.plantings.filter((x) => x.r.plantDays.length).flatMap((x) => x.r.seasons));
        for (const g of planOrder().filter((x) => !covered.has(x))) {
          if (!lot.plantings.length) continue;
          let best = null;
          for (const f of pool.filter((x) => x.seasons.includes(g))) {
            const b = fruitRun(f, g, lot.plots, 'bridge');
            if (b.harvestDays.length && (!best || b.profit > best.profit)) best = b;
          }
          if (best && best.profit > 0) lot.plantings = lot.plantings.concat([{ season: g, r: best, bridge: true }]);
          else gaps.push({ season: g, plots: lot.plots, best });
        }
      }
    }
    const lots = raw.map((lot, li) => {
      const by = {};
      for (const p of lot.plantings) {
        const { r } = p;
        if (!r.plantDays.length) continue;
        r.seasons.forEach((s, i) => {
          const days = r.harvests.filter((h) => h.season === s).map((h) => h.day);
          const items = days.length * r.itemsPerHarvest * lot.plots;
          const cost = i === 0 ? r.cost : 0;
          const rev = items * r.pricePerItem;
          const isLast = i === r.seasons.length - 1;
          // Cut off at the end of a fresh start's first year: it carries on into next year.
          const nextYear = isLast && !p.bridge && r.seasons.length < 2 && r.crop.seasons.includes(nextSeason(s));
          by[s] = { season: s, kind: i === 0 ? 'start' : 'cont', start: r.season, r, days, items, cost, setup: cost, rev, revVar: items * r.priceVar, profit: rev - cost, isLast, nextYear, bridge: !!p.bridge };
        });
      }
      const rows = seasonsShown().map((s) => by[s] || { season: s, kind: 'empty', days: [], items: 0, cost: 0, setup: 0, rev: 0, revVar: 0, profit: 0 });
      const range = lot.plots === 1 ? `plot ${lot.first}` : `plots ${lot.first}\u2013${lot.first + lot.plots - 1}`;
      const name = split ? cap(range) : 'Seedlings';
      return { sp: { id: `seedlings-${li + 1}`, name, sfh: false }, name, range, plots: lot.plots, plantings: lot.plantings, rows, of: (s) => rows.find((x) => x.season === s) };
    });
    const rows = lots.flatMap((l) => l.rows);
    const of = (s) => {
      const t = { cost: 0, setup: 0, rev: 0, revVar: 0, profit: 0 };
      for (const l of lots) { const x = l.of(s); if (x) for (const k of Object.keys(t)) t[k] += x[k] || 0; }
      return t;
    };
    return { plots: fr.plots, split, lots, rows, of, plan, splitPlan: sp, gaps };
  }
  let curSeed = null; // seedlingRows() of the last renderFarm, for the guide, shopping list and map

  function renderFruit() {
    const fr = state.farm.fruit;
    const seed = curSeed;
    const split = splitSeeds();
    const plan = split ? null : fruitPlan();
    const pairName = (s) => `${cap(s)}\u2013${cap(D.SEASONS[(D.SEASONS.indexOf(s) + 1) % 4])}`;
    const rotName = (rot) => FRUIT_ROTATIONS[rot].map(pairName).join(' then ');
    const pickSel = (season) => {
      const pool = D.SEEDLING_FRUITS.filter((f) => f.seasons[0] === season);
      const opts = [['best', 'Best at my rank'], ['none', 'Nothing']].concat(pool.map((f) => [f.id, f.name + (C.rankAllows(f.rank, state.settings.rank) ? '' : ` (rank ${f.rank})`)]));
      return `<select data-fruit-pick="${season}" aria-label="Fruit for ${pairName(season)}">${options(opts, fr.picks[season])}</select>`;
    };
    const money4 = (r, plots) => {
      const bySeason = r.seasons.map((s) => `${cap(s)} ${money(r.harvests.filter((h) => h.season === s).length * r.itemsPerHarvest * r.pricePerItem * plots)}`).join(', ');
      return `<td>${esc(r.fertilizer.kind === 'none' ? 'None' : r.fertilizer.name)}</td>
        <td>${r.harvestDays.length} <span class="hint">\u00d7${r.itemsPerHarvest}</span><div class="hint">first ${cap(r.harvests[0].season)} ${r.harvests[0].day}</div></td>
        <td>${money(r.harvestDays.length * r.itemsPerHarvest * plots)}</td>
        <td>${money(r.cost)}<div class="hint">${cap(r.season)} day ${r.day}</div></td>
        <td>${money(r.revenue)}<div class="hint">${bySeason}</div></td>
        <td class="${signClass(r.profit)}">${money(r.profit)}</td>`;
    };
    let body = '', year = 0, extra = '';
    const fillName = (s) => `${cap(s)} only<div class="hint">filler until the rotation starts; cut down at the end of ${cap(s)}</div>`;
    const yearEnd = (r) => (r.seasons.length < 2 && r.crop.seasons.includes(nextSeason(r.season)) ? `<div class="hint">${cap(r.season)} counted; it carries into next year</div>` : '');
    if (split) {
      const lots = seed ? seed.lots : [];
      body = lots.map((lot) => {
        if (!lot.plantings.length) return `<tr><td class="left">${esc(lot.name)} <span class="hint">(${lot.plots})</span></td><td colspan="8" class="hint left">Empty</td></tr>`;
        return lot.plantings.map((p, i) => {
          year += p.r.profit;
          return `<tr>${i === 0 ? `<td class="left" rowspan="${lot.plantings.length}">${esc(lot.name)}<div class="hint">${lot.plots} plot${lot.plots === 1 ? '' : 's'}</div></td>` : ''}
            <td class="left">${p.bridge ? fillName(p.season) : pairName(p.season) + yearEnd(p.r)}</td><td class="left">${esc(p.r.crop.name)}</td>${money4(p.r, lot.plots)}</tr>`;
        }).join('');
      }).join('');
      const sp = seed && seed.splitPlan;
      if (sp && sp.skipped.length) extra = `<p class="hint neg">Not enough plots to grow every fruit (${sp.need} needed): left out ${esc(sp.skipped.join(', '))}.</p>`;
    } else {
      year = plan.year;
      body = plan.used.map(({ season, pick, r, late, needRank }) => {
        const sel = pickSel(season);
        if (!r) return `<tr><td class="left">${pairName(season)}</td><td class="left">${sel}${late ? '<div class="hint">Too late to pay off this year; starts next year</div>' : pick === 'best' ? `<div class="hint">Needs town rank ${needRank}</div>` : ''}</td><td colspan="6"></td></tr>`;
        return `<tr><td class="left">${pairName(season)}${yearEnd(r)}</td><td class="left">${sel}${pick === 'best' ? `<div class="hint">${esc(r.crop.name)}</div>` : ''}</td>${money4(r, fr.plots)}</tr>`;
      }).join('');
      for (const b of seed ? seed.lots[0].plantings.filter((x) => x.bridge) : []) {
        year += b.r.profit;
        body += `<tr class="bridge"><td class="left">${fillName(b.season)}</td><td class="left">${esc(b.r.crop.name)}</td>${money4(b.r, fr.plots)}</tr>`;
      }
    }
    if (seed && seed.gaps.length) {
      const by = {};
      for (const g of seed.gaps) (by[g.season] = by[g.season] || { plots: 0, best: null }).plots += g.plots;
      for (const g of seed.gaps) if (g.best && (!by[g.season].best || g.best.profit / g.plots > by[g.season].best.profit / by[g.season].best.plots)) by[g.season].best = Object.assign({}, g.best, { plots: g.plots });
      extra += Object.entries(by).map(([s, g]) => `<p class="hint">${cap(s)}: ${split && g.plots !== fr.plots ? `${g.plots} plot${g.plots === 1 ? '' : 's'}` : 'the plots'} stay empty until the rotation starts. ${g.best
        ? `Filling ${cap(s)} alone doesn't pay: the best fruit, ${esc(g.best.crop.name)} (planted day ${g.best.day}, cut down at the end of ${cap(s)}), would lose ${money(-g.best.profit / g.best.plots)} a plot, as a seedling costs more than one season of fruit brings in.`
        : `No seedling fruit at your rank gives a harvest in ${cap(s)} from day ${firstDay(s)}.`}</p>`).join('');
    }
    const bestRot = split ? (seed ? seed.splitPlan.pref : 'spring') : plan.rot;
    const head = `${split ? '<th>Plots</th>' : ''}<th>Seasons</th><th>Fruit</th><th>Fertilizer</th><th>Harvests</th><th>Fruits</th><th>Cost</th><th title="Expected sales at your seedling upgrade, fertilizer and Quality Crop skill (hand harvest)">Sales (average)</th><th>Profit</th>`;
    const other = !split && fr.rotation !== 'best' ? ` <span class="hint">(other rotation: ${money(plan.other)})</span>` : '';
    $('#fruitPlots').value = fr.plots;
    $('#fruitSummary').textContent = fr.plots ? `: ${fr.plots} plots, ${money(year)} a year` : '';
    $('#fruitPlan').innerHTML = `<div class="controls">
        <label title="Applied to all 4 tiles of every plot when planting">Fertilizer <select id="fruitFert">${fertOptions(fr.fertilizer, false, true)}</select></label>
        <label title="${split ? 'Which rotation gets the spare plots once every fruit has one' : 'A fruit plant lives for two seasons, so each plot holds two plantings a year'}. Best: whichever rotation earns more">${split ? 'Spare plots' : 'Rotation'} <select id="fruitRotation">${options([['best', `Best (${rotName(bestRot)})`], ['spring', rotName('spring')], ['summer', rotName('summer')]], fr.rotation)}</select></label>
      </div>
      ${split ? `<div class="controls fruit-picks"><span class="hint" title="Every fruit at your rank gets a plot; spare plots grow this one. Nothing leaves the pair out">Spare plots grow:</span>${D.SEASONS.map((s) => `<label>${pairName(s)} ${pickSel(s)}</label>`).join('')}</div>` : ''}
      ${fr.plots ? `<div class="table-wrap"><table class="data narrow fruit-plan">
        <thead><tr>${head}</tr></thead>
        <tbody>${body}</tbody>
        <tfoot><tr><th class="left" colspan="${split ? 8 : 7}">Year${other}</th><td class="${signClass(year)}"><strong>${money(year)}</strong></td></tr></tfoot>
      </table></div>${extra}` : ''}
      <p class="hint">Fruit plants grow from seedlings: 10 days to grow, then 2 fruits every 4 days until they wither after their second season. Plantings go in on day 1 of their first season.
        ${split ? 'Auto-plan grows every crop, so the plots are split to grow every seedling fruit at your rank (one plot each, in both rotations), and spare plots grow the best fruit. ' : ''}Water all 4 tiles of each plot every day (by hand, or put the plots under sprinklers you turn off on the map). Seedling quality uses the Seedling upgrade setting.
        Set the number of plots in the Sprinklers card. The plots are on the farm map and in the farm's costs, profits, gold limits, season guide and shopping plan; this table shows average sales, the farm totals use safe sales.</p>`;
  }

  function bindFruit() {
    $('#fruitPlots').addEventListener('change', (e) => {
      const fr = state.farm.fruit;
      fr.plots = clampInt(e.target.value, 0, 1000, 0);
      if (fr.plots) $('#fruitDetails').open = true;
      replan();
      persist();
      renderFarm();
    });
    $('#fruitPlan').addEventListener('change', (e) => {
      const fr = state.farm.fruit;
      const t = e.target;
      if (t.id === 'fruitFert') fr.fertilizer = t.value;
      else if (t.id === 'fruitRotation') fr.rotation = t.value;
      else if (t.dataset.fruitPick) fr.picks[t.dataset.fruitPick] = t.value;
      else return;
      replan();
      persist();
      renderFarm();
    });
  }

  // Profit after the next season's supplies, and with "Each season pays for the next" the safe sales
  // and (carrying savings) the savings ledger, for the cost table.
  function fundRows(totals, spend, shown, first, minSetup, seed) {
    const a = state.farm.auto;
    const st = state.farm.start;
    const fresh = freshStart();
    const pay = fresh && a.selfFund;
    const tail = fresh && pay ? yearlyStartCost() : null;
    const yearly = !fresh && a.yearlyBreakEven ? yearlyFunding(seed) : null;
    const nextOf = (i) => yearly ? yearly[shown[i]] : shown[(i + 1) % 4];
    const nextCost = (i) => (i === 3 && tail != null ? tail : spend[nextOf(i)] ?? 0);
    // A season that grows nothing at your rank can't pay for the next one; that comes out of savings.
    const idle = (s) => pay && !allowedCrops().some((c) => plantable(c, s));
    const after = {};
    shown.forEach((s, i) => {
      const net = totals[s] - nextCost(i);
      after[s] = Math.abs(net) <= 1e-6 ? 0 : net;
    });
    const label = (i) => nextOf(i) ? `after ${cap(nextOf(i))}${i === 3 && tail != null ? ' (yearly plan)' : ''}` : 'no planting';
    const notes = [];
    const yearNet = shown.reduce((t, s) => t + totals[s], 0);
    if (yearly && a.yearlySavings && yearNet >= -0.5) {
      // Savings carry through the year (and from earlier years), so only the whole year has to pay for itself.
      // The reserve is the most the year dips below its starting gold while buying each season's supplies.
      let sum = 0;
      let low = 0;
      const saved = {};
      for (const s of shown) { low = Math.min(low, sum - (spend[s] ?? 0)); sum += totals[s]; saved[s] = sum; }
      const rows = `<tr class="fund-saved"><th class="left" title="Profit added up from the start of the year. Earlier years' savings pay for supplies a season's sales don't cover">Savings gained this year</th>${shown.map((s) => `<td>${money(saved[s])}</td>`).join('')}<td></td></tr>`;
      notes.push(`<p class="hint fund-reserve">Savings carry: start ${cap(shown[0])} with at least ${money(-low)} for supplies (earlier years' savings), and the year adds ${money(yearNet)}.</p>`);
      return { rows, notes: notes.join('') };
    }
    let rows = `<tr class="after-next"><th class="left" title="The season's profit minus the next season's total cost (seeds and fertilizer bought for it)">Profit after next season's supplies</th>${shown.map((s, i) => `<td class="${idle(s) ? '' : signClass(after[s])}">${money(after[s])}<div class="hint">${idle(s) ? `${cap(nextOf(i))} from savings` : label(i)}</div></td>`).join('')}${(() => { const t = shown.reduce((a, s) => a + after[s], 0); return `<td class="${signClass(t)}"><strong>${money(t)}</strong></td>`; })()}</tr>`;
    if (yearly && shown.some((s) => after[s] < 0)) {
      notes.push(`<p class="hint neg fund-short">The selected seedling plots leave a seasonal shortfall with this crop plan. Reduce the plots or change the fruit rotation to lower supply costs.</p>`);
    }
    let bad = [];
    if (pay) {
      if (a.carry) {
        let save = fresh && st.gold > 0 ? Math.max(0, st.gold - spend[first]) : 0;
        const saved = {};
        for (const s of shown) { save += after[s]; saved[s] = save; }
        rows += `<tr class="fund-saved"><th class="left" title="Left over from earlier seasons after paying for each next season${fresh && st.gold > 0 ? ', starting with what your starting gold doesn\'t spend' : ''}">Savings carried</th>${shown.map((s) => `<td class="${saved[s] < -0.5 ? 'neg' : ''}">${money(saved[s])}</td>`).join('')}<td></td></tr>`;
        // Savings only help the end of the year pay for the yearly plan; each season still pays for the next.
        bad = shown.filter((s, i) => (fresh && i === 3 ? saved[s] : after[s]) < -0.5 && !idle(s));
      } else {
        bad = shown.filter((s) => after[s] < -0.5 && !idle(s));
      }
      const none = shown.filter(idle);
      if (none.length) notes.push(`<p class="hint">${none.map(cap).join(', ')} grows nothing at your rank, so the next season's supplies come out of savings.</p>`);
      const fix = bad.filter((s) => !(fresh && s === shown[3]));
      if (fix.length) notes.push(`<p class="hint neg fund-short">${fix.map(cap).join(', ')}: profit doesn't pay for the next season's supplies.</p>`);
      if (fresh) {
        notes.push(bad.includes(shown[3])
          ? `<p class="hint neg fund-cadence">Funding is too limited to reach the yearly cadence in the first year: ${cap(shown[3])} doesn't pay for the yearly plan's ${cap(first)} supplies (Running for years, ${money(tail)}). Stay on this plan another year, or start with more gold.</p>`
          : `<p class="hint fund-cadence">${cap(shown[3])} pays for the yearly plan's ${cap(first)} supplies (Running for years, ${money(tail)}), so you can switch to it next year.</p>`);
      }
    }
    if (fresh && st.gold > 0) {
      const day1 = st.goldFor === 'firstDay';
      const need = day1 ? minSetup[first] : spend[first];
      const over = need > st.gold + 0.5;
      notes.push(`<p class="hint${over ? ' neg' : ''}">Starting gold ${money(st.gold)}; ${day1 ? `${cap(first)}'s first planting costs ${money(need)} (${money(spend[first] - need)} more for the rest of the season, not covered by First day only)` : `${cap(first)} supplies cost ${money(need)}`}.${over ? ` Short by ${money(need - st.gold)}g.` : ''}</p>`);
    }
    return { rows, notes: notes.join('') };
  }

  // Expected harvest per crop and season over the whole farm: items, then per quality tier.
  let produceOpen = false;
  let lastProduce = new Map(); // farmProduce() of the last renderFarm, for the Offerings tab
  function farmProduce(all) {
    const by = new Map(); // crop id -> season -> produce() totals
    const add = (crop, season, v, tiles, r) => {
      if (!by.has(crop.id)) by.set(crop.id, { crop, s: {}, plan: r.procPlan });
      const e = by.get(crop.id).s;
      e[season] = (e[season] || [0, 0, 0, 0, 0, 0]).map((x, i) => x + v[i] * tiles);
    };
    for (const { sp, rows } of all) {
      for (const row of rows) {
        if (row.kind !== 'start' && row.kind !== 'cont') continue;
        add(row.r.crop, row.season, produce(row.r, row.season), sp.tiles, row.r);
        if (row.filler) add(row.filler.crop, row.season, produce(row.filler.r, row.season), sp.tiles, row.filler.r);
        for (const x of row.starters || []) add(x.crop, row.season, produce(x.r, row.season), sp.tiles, x.r);
      }
    }
    if (curSeed) for (const lot of curSeed.lots) for (const row of lot.rows) if (row.kind !== 'empty') add(row.r.crop, row.season, produce(row.r, row.season), lot.plots * row.r.itemsPerHarvest, row.r);
    return by;
  }
  function produceResults() {
    const { produceSales, produceSort, produceGroupBySeason: grouped, auto } = state.farm;
    const mins = minsOf(auto);
    const seasons = seasonsShown();
    const fmt = (n) => (n >= 10 ? money(n) : n ? n.toFixed(1) : '0');
    const priceMult = state.settings.cropPrice ? 1 + D.SKILLS.cropPrice : 1;
    const entries = [...lastProduce.values()].map(({ crop, s, plan }) => {
      const prices = C.produceSalePrices(crop.id, produceSales);
      const sales = Object.fromEntries(Object.entries(s).map(([season, v]) =>
        [season, prices.reduce((sum, price, i) => sum + price * v[i + 1], 0) * priceMult]));
      return { crop, s, plan, sales, peak: Math.max(0, ...Object.values(sales)) };
    });
    const orderBy = (season) => (a, b) => {
      const diff = season ? b.sales[season] - a.sales[season] : b.peak - a.peak;
      return (produceSort === 'sales' ? diff : 0) || a.crop.name.localeCompare(b.crop.name);
    };
    const row = ({ crop, s, plan, sales }, columns, duplicateOf) => {
      const repeat = duplicateOf ? ` <span class="hint" title="Also listed in ${cap(duplicateOf)}">*</span>` : '';
      return `<tr><th class="left" scope="row">${procLink(crop)}${repeat}</th><td class="left best-use">${bestUse(crop, plan)}</td>${columns.map((season) => {
        const v = s[season];
        if (!v) return '<td class="produce-items"></td><td class="produce-sales"></td>';
        const low = v.some((x, i) => mins[i] && x + 1e-9 < mins[i]);
        const thin = !low && v.some((x, i) => mins[i] && x + 1e-9 < safeMin(mins[i]));
        const quality = D.QUALITY_TIERS.map((q, i) => `${q.name}: ${fmt(v[i + 1])}`).join(' · ');
        return `<td class="produce-items${low ? ' neg' : thin ? ' thin' : ''}" title="${quality}${thin ? ' — Meets the minimum on average, but random quality may leave it short' : ''}">${fmt(v[0])}</td><td class="produce-sales">${money(sales[season])}g</td>`;
      }).join('')}</tr>`;
    };
    const headers = grouped ? '<th scope="col">Items</th><th scope="col">Sales</th>'
      : seasons.map((s) => `<th scope="col">${cap(s)} items</th><th scope="col">${cap(s)} sales</th>`).join('');
    const body = grouped ? seasons.map((season) => {
      const group = entries.filter(({ s }) => s[season]);
      if (!group.length) return '';
      return `<tbody><tr><th colspan="4" scope="rowgroup">${cap(season)}</th></tr>${group.sort(orderBy(season)).map((entry) => {
        const first = seasons.find((s) => entry.s[s]);
        return row(entry, [season], first === season ? null : first);
      }).join('')}</tbody>`;
    }).join('') : `<tbody>${entries.sort(orderBy()).map((entry) => row(entry, seasons)).join('')}</tbody>`;
    const note = grouped ? '* Also listed in an earlier season. Each row shows harvest and sales for that season only.'
      : produceSort === 'sales' ? 'Sorted by the highest sales in any one season, not the yearly total.' : '';
    return `${note ? `<p class="hint">${note}</p>` : ''}
      <div class="table-wrap"><table class="data narrow"><thead><tr><th class="left" scope="col">Crop</th><th class="left" scope="col" title="The most valuable product overall, regardless of sale rules">Best use</th>${headers}</tr></thead>${body}</table></div>`;
  }

  function produceTable() {
    if (!lastProduce.size) return '';
    const mins = minsOf(state.farm.auto);
    const { produceSales, produceSort, produceGroupBySeason } = state.farm;
    return `<details class="guide produce"${produceOpen ? ' open' : ''}><summary>Expected produce per crop</summary>
      <p class="hint">Items are the expected harvest, including finishers. Hover over a count for the quality breakdown.${mins.some(Boolean) ? ' Red: below your minimum. Orange: meets it on average but below the safety margin.' : ''}</p>
      <p class="hint">Estimated sales value the harvest from each season using the rules below, before costs and regardless of processing time or machine capacity. These rules don't change the farm's profit or funding estimates.</p>
      <div class="field-row" role="group" aria-label="Sale rules by quality">${D.QUALITY_TIERS.map(({ id, name }) => `<label class="field">${name}<select data-produce-sale="${id}">${options(C.PRODUCE_SALE_RULES, produceSales[id])}</select></label>`).join('')}</div>
      <div class="field-row"><label class="field">Sort by <select id="produceSort">${options(PRODUCE_SORTS, produceSort)}</select></label>
        <label class="check"><input type="checkbox" id="produceGroupBySeason"${produceGroupBySeason ? ' checked' : ''}> Group by season</label></div>
      <div id="produceResults">${produceResults()}</div></details>`;
  }

  // Link that opens the Processing tab showing just this item.
  const procLink = (item) => ((D.PROCESSING[item.id] || []).length
    ? `<a href="#" class="proc-link" data-proc-find="${esc(item.name)}" title="See how to process ${esc(item.name)}">${esc(item.name)}</a>` : esc(item.name));
  const bestUse = (crop, plan) => {
    const steps = plan ? plan.steps : [];
    if (!steps.length) return '<span class="hint">sell raw</span>';
    return steps.map((st) => `${esc(st.name.replace('{c}', crop.name))} <span class="proc-machine">(${esc(st.machine)})</span>`).join(' \u2192 ');
  };

  function cropHue(id) {
    let h = 7;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }
  const hueStyle = (crop) => `style="--hue:${cropHue(crop.id)}"`;

  // Diagram cell for one sprinkler in one season.
  function mapSeasonCell(sp, rows, season, pre = []) {
    const row = rows.find((r) => r.season === season);
    const mine = pre.filter((p) => p.sp === sp.id && p.season === season);
    const preload = mine.length ? `<div class="m-note switch">Day ${mine[0].day}: load ${esc(mine.map((p) => `${p.qty.toLocaleString()} ${p.label}`).join(', '))}</div><div class="m-days">${aheadFootnote(mine)}</div>` : '';
    if (row.kind === 'empty') return { body: `<div class="m-crop m-empty">empty</div>${preload}`, hue: '' };
    const r = row.r;
    const next = nextSeason(season);
    const parts = [];
    if (row.kind === 'cont') {
      parts.push(`<div class="m-note keep">Keep from ${cap(row.carry.start)}, no seeds</div>`);
    } else if (!r.harvestDays.length) {
      parts.push('<div class="m-note warn">Won\'t mature</div>');
    } else {
      const slots = slotList(sp, row, rows);
      parts.push(sp.sfh
        ? `<ol class="m-slots">${slots.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`
        : `<div class="m-note">Plant ${esc(slots.join(', '))}</div>`);
    }
    if (row.days.length) parts.push(`<div class="m-days">Harvest ${row.days.join(', ')}</div>`);
    row.starters.forEach((x, i) => parts.push(`<div class="m-note switch">Day ${row.starterDays[i]}: ${esc(x.crop.name)} harvested → ${esc((row.starters[i + 1] || { crop: r.crop }).crop.name)}</div>`));
    if (row.filler) parts.push(`<div class="m-note switch">Day ${row.free}: ${sp.sfh ? `slot ${(row.carry.starters || []).length + 2} ` : ''}→ ${esc(row.filler.crop.name)} <span class="m-days">(harvest ${row.fillerDays.join(', ')})</span></div>`);
    if (!row.isLast) parts.push(`<div class="m-note keep">Leave planted → ${cap(next)}</div>`);
    if (preload) parts.push(preload);
    parts.push(`<div class="m-profit ${signClass(row.profit)}">${money(row.profit)}</div>`);
    return { body: `<div class="m-crop">${chainName(row)}${row.kind === 'cont' ? ' <span class="m-tag">carried</span>' : ''}</div>${parts.join('')}`, hue: hueStyle(r.crop) };
  }

  // Whole-year view: one line per season.
  function mapYearCell(sp, rows) {
    const lines = rows.map((row) => {
      const ab = `<span class="m-s">${SEASON_ABBR[row.season]}</span>`;
      if (row.kind === 'empty') return `<div class="m-line m-empty">${ab} —</div>`;
      let txt = chainName(row);
      if (row.kind === 'cont') txt = `↳ ${txt}`;
      if (row.filler) txt += ` → ${esc(row.filler.crop.name)}`;
      if (!row.isLast) txt += ' ⟶';
      return `<div class="m-line" ${hueStyle(row.r.crop)}>${ab} ${txt}</div>`;
    });
    const year = rows.reduce((a, row) => a + row.profit, 0);
    return lines.join('') + `<div class="m-profit ${signClass(year)}">${money(year)}</div>`;
  }

  // Day-by-day map: the planting days of a season, and per sprinkler what goes in on the chosen day
  // (or, with rest, everything still needed from that day to the end of the season).
  function mapDays(all, season) {
    const raw = shoppingNeeds(all.filter((x) => x.rows));
    const pre = preloads(all, raw);
    const loaded = new Set(pre.map((p) => p.orig));
    const needs = raw.filter((n) => n.season === season && !loaded.has(n)).concat(pre.filter((p) => p.season === season));
    return { needs, days: [...new Set(needs.map((n) => n.day))].sort((a, b) => a - b) };
  }

  function mapDayCell(sp, rows, season, needs, day, rest) {
    const mine = needs.filter((n) => n.sp === sp.id && (rest ? n.day >= day : n.day === day));
    const row = rows.find((r) => r.season === season);
    if (!mine.length) {
      const now = row.kind === 'empty' ? null : row.filler && row.free != null && day >= row.free ? row.filler.crop
        : (row.starters.find((x, i) => day < row.starterDays[i]) || row).r.crop;
      const growing = now ? ` \u00b7 ${esc(now.name)} growing` : '';
      return { body: `<div class="m-note m-quiet">${rest ? 'Nothing more to buy' : 'Nothing to plant'}${growing}</div>`, hue: '', idle: true };
    }
    const items = new Map();
    for (const n of mine) {
      const it = items.get(n.key) || { label: n.label, qty: 0, cost: 0, first: n.day, seed: n.key.startsWith('seed:') ? 1 : 0 };
      it.qty += n.qty;
      it.cost += n.qty * n.unit;
      items.set(n.key, it);
    }
    const list = [...items.values()].sort((a, b) => (b.seed - a.seed) || (a.first - b.first));
    const crops = [...new Map(mine.map((n) => [n.crop.id, n.crop])).values()];
    const gold = list.reduce((a, it) => a + it.cost, 0);
    const covers = [...new Set(mine.map((n) => n.day))].sort((a, b) => a - b);
    const topUp = needs.some((n) => n.sp === sp.id && n.day < covers[0]);
    const how = sp.sfh ? (topUp ? 'Top up SFH' : 'Load SFH') : 'Plant';
    const body = `<div class="m-crop">${crops.map((c) => esc(c.name)).join(' \u2192 ')}</div>
      <div class="m-note">${how}:</div><ol class="m-slots">${list.map((it) => `<li>${it.qty.toLocaleString()} ${esc(it.label)}</li>`).join('')}</ol>
      ${rest ? `<div class="m-days">For day ${covers.join(', ')}</div>` : ''}
      ${mine.some((n) => n.ahead) ? `<div class="m-days">${aheadFootnote(mine)}</div>` : ''}
      <div class="m-profit">${money(gold)}</div>`;
    return { body, hue: hueStyle(crops[0]), idle: false };
  }

  // Map block for the seedling plots: one cell per lot (plots sharing their fruits), in the same views as the sprinklers.
  function seedMap(view, dd, day, rest) {
    const sd = curSeed;
    const cellOf = (lot) => {
      const { rows } = lot;
      let c;
      if (view === 'year') {
        const lines = rows.map((row) => {
          const ab = `<span class="m-s">${SEASON_ABBR[row.season]}</span>`;
          if (row.kind === 'empty') return `<div class="m-line m-empty">${ab} \u2014</div>`;
          return `<div class="m-line" ${hueStyle(row.r.crop)}>${ab} ${row.kind === 'cont' ? '\u21b3 ' : ''}${esc(row.r.crop.name)}${row.isLast && !row.nextYear ? '' : ' \u27f6'}</div>`;
        });
        const year = rows.reduce((a, row) => a + row.profit, 0);
        c = { body: lines.join('') + `<div class="m-profit ${signClass(year)}">${money(year)}</div>`, hue: '' };
      } else if (day != null) {
        c = mapDayCell(lot.sp, rows, view, dd.needs, day, rest);
      } else {
        const row = lot.of(view);
        if (row.kind === 'empty') c = { body: '<div class="m-crop m-empty">empty</div>', hue: '' };
        else {
          const { r } = row;
          const parts = [];
          if (row.kind === 'cont') parts.push(`<div class="m-note keep">Keep from ${cap(row.start)}, no seedlings</div>`);
          else {
            const items = [`${(r.seedsBought * lot.plots).toLocaleString()} ${r.crop.name} seedling${r.seedsBought * lot.plots === 1 ? '' : 's'}`];
            if (r.fertilizer.kind !== 'none') items.push(`${(r.fertilizerUsed * lot.plots * 4).toLocaleString()} ${r.fertilizer.name}`);
            parts.push(`<div class="m-note">Day ${r.day}: plant ${esc(items.join(', '))}</div>`);
          }
          if (row.days.length) parts.push(`<div class="m-days">Harvest ${row.days.join(', ')}</div>`);
          parts.push(row.bridge ? '<div class="m-note">Cut down after day 28 (filler)</div>' : row.nextYear ? `<div class="m-note keep">Leave planted \u2192 ${cap(nextSeason(view))} next year</div>` : row.isLast ? '<div class="m-note">Withers after day 28</div>' : `<div class="m-note keep">Leave planted \u2192 ${cap(nextSeason(view))}</div>`);
          parts.push(`<div class="m-profit ${signClass(row.profit)}">${money(row.profit)}</div>`);
          c = { body: `<div class="m-crop">${esc(r.crop.name)}${row.kind === 'cont' ? ' <span class="m-tag">carried</span>' : ''}</div>${parts.join('')}`, hue: hueStyle(r.crop) };
        }
      }
      return `<div class="m-cell m-seed${view === 'year' ? ' m-year' : ''}${view !== 'year' && !c.hue ? ' m-blank' : ''}${c.idle ? ' m-idle' : ''}" ${c.hue} data-goto="${lot.sp.id}" title="Click for the seedling plan">
        <div class="m-head"><b>${esc(lot.name)}</b><span>${lot.plots} \u00d7 2\u00d72</span></div>${c.body}</div>`;
    };
    const cols = Math.min(sd.lots.length, 4) || 1;
    const cells = [];
    sd.lots.forEach((lot, i) => { if (i % cols === 0) cells.push('<div></div>'); cells.push(cellOf(lot)); });
    return `<div class="map-group map-seed"><h4 class="m-group">Seedling plots: ${sd.plots} \u00d7 2\u00d72${sd.split ? `, split to grow every fruit` : ''}</h4><div class="map-wrap"><div class="farm-map" style="--cols: ${cols}">${cells.join('')}</div></div></div>`;
  }

  function renderMap(all) {
    const view = state.farm.view;
    const daily = state.farm.mapMode === 'daily' && view !== 'year';
    const dd = daily ? mapDays(all, view) : null;
    const pre = !daily && view !== 'year' ? preloads(all, shoppingNeeds(all.filter((x) => x.rows))) : [];
    const day = dd && dd.days.length ? (dd.days.includes(state.farm.mapDay) ? state.farm.mapDay : dd.days[0]) : null;
    const rest = state.farm.mapRest;
    const groups = state.farm.groups;
    const tabs = seasonsShown().concat(['year']).map((v) => `<button type="button" class="ghost small${v === view ? ' active' : ''}" data-map-view="${v}">${cap(v)}</button>`).join('');
    const grids = groups.map((grp, gi) => {
      const cells = ['<div class="m-corner"></div>'];
      for (let x = 0; x < grp.cols; x++) cells.push(`<div class="m-colh">${colLetter(x)}</div>`);
      all.filter(({ sp }) => sp.g === grp.id).forEach(({ sp, rows }) => {
        if (sp.x === 0) cells.push(`<div class="m-rowh">${sp.y + 1}</div>`);
        const toggle = `<button type="button" class="m-toggle" data-sp-toggle="${esc(sp.id)}" aria-pressed="${!sp.off}" title="${sp.off ? 'Turn this sprinkler back on' : 'Turn this sprinkler off (blocked or unused spot); the plan skips it'}" aria-label="Turn ${esc(sp.name)} ${sp.off ? 'on' : 'off'}">${sp.off ? 'off' : 'on'}</button>`;
        if (!rows) {
          cells.push(`<div class="m-cell m-off"><div class="m-head"><b>${esc(sp.name)}</b>${toggle}</div><div class="m-note m-quiet">Not used</div></div>`);
          return;
        }
        const c = view === 'year' ? { body: mapYearCell(sp, rows), hue: '' }
          : day != null ? mapDayCell(sp, rows, view, dd.needs, day, rest) : mapSeasonCell(sp, rows, view, pre);
        const type = `${sp.type}${sp.sfh ? ' · SFH' : ''}`;
        cells.push(`<div class="m-cell${view === 'year' ? ' m-year' : ''}${view !== 'year' && !c.hue ? ' m-blank' : ''}${c.idle ? ' m-idle' : ''}" ${c.hue} data-goto="${esc(sp.id)}" title="Click for details">
          <div class="m-head"><b>${esc(sp.name)}</b><span>${type}</span>${toggle}</div>${c.body}</div>`);
      });
      const t = D.SPRINKLERS.find((x) => x.id === grp.type);
      const offs = all.filter(({ sp }) => sp.g === grp.id && sp.off).length;
      const title = groups.length > 1 || offs ? `<h4 class="m-group">${groups.length > 1 ? `Group ${gi + 1}: ` : ''}${grp.cols}×${grp.rows} ${esc(t.name)}${offs ? `, ${offs} off` : ''}</h4>` : '';
      return `<div class="map-group">${title}<div class="map-wrap"><div class="farm-map" style="--cols: ${grp.cols}">${cells.join('')}</div></div></div>`;
    }).join('');
    const mode = `<span class="seg map-mode" role="group" aria-label="Map mode">${[['bulk', 'Bulk'], ['daily', 'Day by day']].map(([v, t]) => `<button type="button" class="ghost small${state.farm.mapMode === v ? ' active' : ''}" data-map-mode="${v}">${t}</button>`).join('')}</span>`;
    let dayBar = '';
    if (state.farm.mapMode === 'daily') {
      if (view === 'year') dayBar = '<div class="map-days"><span class="hint">Pick a season to see its planting days.</span></div>';
      else if (day == null) dayBar = '<div class="map-days"><span class="hint">Nothing is planted this season.</span></div>';
      else {
        const dayNeeds = dd.needs.filter((n) => (rest ? n.day >= day : n.day === day));
        const gold = dayNeeds.reduce((a, n) => a + n.qty * n.unit, 0);
        const b = buyDay(view, day);
        const shopNote = b !== day ? ` Shop ${closedReason(view, day) ? `is ${closedReason(view, day)}` : 'closed'} on day ${day}: buy on day ${b}.` : '';
        const n = new Set(dayNeeds.filter((x) => !isSeedSp(x.sp)).map((x) => x.sp)).size;
        const seedTxt = dayNeeds.some((x) => isSeedSp(x.sp)) ? ' + seedling plots' : '';
        dayBar = `<div class="map-days"><span class="day-tabs">${dd.days.map((d) => `<button type="button" class="ghost small${d === day ? ' active' : ''}" data-map-day="${d}">Day ${d}</button>`).join('')}</span>
          <button type="button" class="small ${rest ? 'primary' : 'soft'}" data-map-rest aria-pressed="${rest}" title="Flip between what is planted on day ${day} and everything still needed from day ${day} to the end of ${cap(view)}, to buy it all in one trip">${rest ? '\u2190 Just day ' + day : 'Bulk: this day to end of season \u2192'}</button>
          <span class="hint map-day-sum">${rest ? `Day ${day} to the end of ${cap(view)}` : `Day ${day} (${weekday(day)})`}: ${n} sprinkler${n === 1 ? '' : 's'}${seedTxt}, <b>${money(gold)}</b>.${shopNote}</span></div>`;
      }
    }
    return `<div class="map-bar"><strong>Farm map</strong> ${mode} ${tabs}<span class="hint">Click a sprinkler for details; its on/off switch turns it off for blocked or unused spots. SFH slots are listed left to right.</span></div>${dayBar}${grids}${curSeed ? seedMap(view, dd, day, rest) : ''}`;
  }

  function renderAuto() {
    const a = state.farm.auto;
    const groups = state.farm.groups;
    $('#autoFert').innerHTML = fertOptions(a.fertilizer, a.sfh, true);
    const types = D.SPRINKLERS.map((t) => [t.id, t.name]);
    const skillNote = (grp) => {
      if (!handSkills()) return '';
      const sps = state.farm.sprinklers.filter((sp) => sp.g === grp.id);
      const n = sps.filter((sp) => sp.sfh).length;
      if (!n) return '';
      return `<span class="hint skill-note">${n === sps.length ? 'Auto SFH' : `${n} of ${sps.length} use Auto SFH`}: ${handSkills()} doesn't apply${n === sps.length ? '' : ' to those'}.</span>`;
    };
    $('#farmGroups').innerHTML = groups.map((grp, gi) => `<div class="controls group-row" data-group="${esc(grp.id)}">
        <strong class="group-label">Group ${gi + 1}</strong>
        <span class="group-size"><input data-group-field="cols" type="number" min="1" max="${GRID_MAX}" value="${grp.cols}" aria-label="Columns" title="Sprinklers across (columns A, B, C…)">
        <span aria-hidden="true">&times;</span>
        <input data-group-field="rows" type="number" min="1" max="${GRID_MAX}" value="${grp.rows}" aria-label="Rows" title="Sprinklers down (rows 1, 2, 3…)"></span>
        <select data-group-field="type" aria-label="Sprinkler type">${options(types, grp.type)}</select>
        ${groups.length > 1 ? `<button type="button" class="ghost small" data-group-remove title="Remove this group" aria-label="Remove group ${gi + 1}">&times;</button>` : ''}
        ${skillNote(grp)}
      </div>`).join('');
    $('#btnAddGroup').disabled = groups.length >= GROUP_MAX;
    $('#autoSfh').checked = a.sfh;
    // Even harvests always grows every crop.
    $('#autoCover').checked = a.coverAll || a.goal === 'even';
    $('#autoCover').disabled = a.goal === 'even';
    $('#autoMinYield').checked = a.minYield;
    $('#autoFillAll').checked = a.fillAll;
    $('#autoFert').value = a.fertilizer;
    $('#autoGoal').value = a.goal;
    $('#autoValue').value = a.valueBy;
    $('#autoFillFrom').value = a.fillFrom;
    $('#minYieldOpts').hidden = !a.minYield;
    for (const k of MIN_KEYS) $(`#minYieldOpts [data-min="${k}"]`).value = a.min[k];
    const st = state.farm.start;
    $('#startMode').value = st.mode;
    $('#startSeason').innerHTML = seasonOptions(st.season);
    $('#startDay').value = st.day;
    $('#startWhen').hidden = st.mode !== 'fresh';
    $('#startFunding').hidden = st.mode !== 'fresh';
    $('#yearlyFunding').hidden = st.mode === 'fresh';
    $('#autoYearlyBreakEven').checked = a.yearlyBreakEven;
    $('#autoYearlySavings').checked = a.yearlySavings;
    $('#autoYearlySavings').disabled = !a.yearlyBreakEven;
    $('#startGold').value = st.gold;
    $('#startGoldFor').value = st.goldFor;
    $('#startPrebuy').checked = st.prebuy;
    $('#autoSelfFund').checked = a.selfFund;
    $('#autoCarry').checked = a.carry;
    $('#autoCarry').disabled = !a.selfFund;
    $('#autoSyncAsap').checked = a.syncAsap;
    const syncLine = $('#syncStatus');
    syncLine.hidden = !(a.syncAsap && syncInfo && st.mode === 'fresh');
    if (!syncLine.hidden) {
      const seq = planOrder();
      const i = syncInfo.from;
      const why = i > 0 && syncInfo.why[seq[i - 1]] ? `; ${cap(seq[i - 1])} can't because ${syncReason(seq[i - 1], syncInfo.why[seq[i - 1]])}` : '';
      syncLine.classList.toggle('neg', i >= 4);
      syncLine.textContent = i >= 4 ? `Doesn't match the yearly plan in the first year${why}.`
        : i === 0 ? `Matches the yearly plan from the start (${cap(seq[0])} day ${st.day}).`
        : `Matches the yearly plan from ${cap(seq[i])}${why}.`;
    }
    $('#autoNotes').innerHTML = planNotes.map((m) => `<p>${esc(m)}</p>`).join('');
    $('#autoNotes').hidden = !planNotes.length;
  }

  // Plans every sprinkler from the farm settings. Called on every change that affects the plan;
  // notes about what couldn't be fitted are shown in the Auto-plan card.
  let planNotes = [];
  let syncInfo = null; // fresh start: { from: index in planOrder() it matches the yearly plan from, why }
  function replan() {
    for (const sp of state.farm.sprinklers) if (sp.off) for (const s of D.SEASONS) Object.assign(sp.seasons[s], { cropId: '', fillerId: '', starters: [], span: false, cut: false });
    if (!activeSps().length) { planNotes = []; return; }
    const res = planFunded();
    const { skipped, short, poor, end, adjusted, profitFirst, held } = res;
    syncInfo = freshStart() ? { from: syncFrom(res), why: res.syncWhy || {} } : null;
  const sps = activeSps();
  const list = (pick) => D.SEASONS.map((s) => [s, pick(s)]).filter(([, v]) => v.length).map(([s, v]) => `${cap(s)}: ${v.join(', ')}`).join('; ');
  const fmt = (xs) => [...new Set(xs.map((x) => `${x.name} (${x.what})`))];
  const broke = (s) => poor[s].empty || poor[s].changed || poor[s].ramp || poor[s].over;
  const leftOut = list((s) => (broke(s) ? [] : skipped[s]));
  const under = list((s) => (broke(s) ? [] : fmt(short[s].filter((x) => !x.never))));
  const gold = list((s) => (broke(s) ? [
    poor[s].ramp && 'building up gold to reach the yearly cadence, so required crops and minimums wait',
    poor[s].over && 'cheapest crops on some sprinklers so none are left empty, even though the season before can\'t fully pay for them',
    poor[s].empty && `${poor[s].empty} sprinkler(s) left empty`,
    poor[s].changed && `${poor[s].changed} changed to other crops`,
    ...[...new Set(skipped[s].concat(poor[s].missing))].map((n) => `no ${n}`),
    (() => { const n = fmt(short[s].filter((x) => !x.never)).length; return n && `${n} crop(s) below their minimum`; })(),
  ].filter(Boolean) : []));
  const never = list((s) => fmt(short[s].filter((x) => x.never)));
  const msgs = [];
  if (leftOut || under) {
    const counts = new Map();
    for (const sp of sps) counts.set(sp.tiles, (counts.get(sp.tiles) || 0) + 1);
    const tiles = [...counts].sort((x, y) => y[1] - x[1])[0][0];
    const byMins = minsOf(state.farm.auto).some(Boolean);
    const need = minSprinklers(byMins ? tiles : 1);
    const size = byMins ? ` of ${tiles} tiles` : '';
    msgs.push(`Not enough sprinklers for this in any combination: you need at least ${need == null ? 'more than 4096' : need} sprinklers${size} (you have ${sps.length}).`);
    if (leftOut) msgs.push(`Left out: ${leftOut}.`);
    if (under) msgs.push(`Below the minimum (with the safety margin): ${under}.`);
  }
  const a = state.farm.auto;
  if (a.coverAll) {
    // Sequential crops let every crop fit on few sprinklers, but those few may not earn enough to pay for
    // the next season's supplies.
    const counts = new Map();
    for (const sp of sps) counts.set(sp.tiles, (counts.get(sp.tiles) || 0) + 1);
    const tiles = [...counts].sort((x, y) => y[1] - x[1])[0][0];
    const { pack, funded } = fundedMinSprinklers(tiles);
    // Fewest by growing days alone: every crop of the busiest season back to back from day 1 to day 28.
    const room = D.SEASON_DAYS - 1;
    const byDays = Math.max(...D.SEASONS.map((x) => Math.ceil(allowedCrops().filter((c) => plantable(c, x)).reduce((t, c) => t + c.growth, 0) / room)));
    // Only when there are fewer sprinklers than that.
    if (pack != null && (funded == null || funded > byDays) && (funded == null || sps.length < funded)) {
      const why = [
        pack > byDays && `regrowing crops always go last so none are pulled up, which takes ${pack}`,
        funded !== pack && `each season's profit only pays for the next season's supplies from ${funded == null ? 'more than 512' : funded}`,
      ].filter(Boolean).join(', and ');
      // A fixed fertilizer can cost more than it adds (e.g. on Winter's Snowdrop), which shrinks the profit
      // that has to pay for the next season.
      let fertNote = '';
      if (a.fertilizer !== 'best' && funded !== pack) {
        const fert = a.fertilizer;
        a.fertilizer = 'best';
        let alt;
        try { alt = fundedMinSprinklers(tiles).funded; } finally { a.fertilizer = fert; }
        if (alt != null && (funded == null || alt < funded)) fertNote = ` With Fertilizer set to Best (compare all), ${alt} would do.`;
      }
      msgs.push(`Fewest sprinklers of ${tiles} tiles to grow every crop with crops one after another and pay for each next season: ${funded == null ? 'more than 512' : funded} (you have ${sps.length}). By growing days alone ${byDays} would do, but ${why}.${fertNote}`);
    }
  }
  if (profitFirst) msgs.push('Prioritized profitable crops over crop coverage and minimums to reduce seasonal supply shortfalls.');
  else if (adjusted) msgs.push('Adjusted the yearly plan to reduce seasonal supply shortfalls without a starting gold limit.');
  if (held && held.length) {
    msgs.push(`So no season's profit goes negative after paying for the next season's supplies: ${held.map((h) => `${cap(h.season)} spends ${money(h.cost)} instead of ${money(h.free)}${h.by && !h.own ? ` (kept to what ${cap(h.by)}'s profit pays for, with crops carried into the next season)` : ' (held back for a better return)'}`).join('; ')}.`);
  }
  if (gold) msgs.push(`${freshStart() ? 'Fitted to your gold' : 'Crop changes for seasonal funding'}: ${gold}.`);
  const s0 = state.farm.start.season;
  if (freshStart() && state.farm.start.gold > 0 && poor[s0] && poor[s0].empty === sps.length) msgs.push(`Starting gold ${money(state.farm.start.gold)} can't pay for ${state.farm.start.goldFor === 'firstDay' ? `the first ${cap(s0)} planting` : `a whole ${cap(s0)}`} on even one sprinkler${state.farm.start.goldFor === 'firstDay' ? '' : ' (seeds and fertilizer for every replant are bought up front)'}.`);
  if (freshStart() && state.farm.auto.selfFund && end < -0.5) {
    msgs.push(`Not enough gold to reach the yearly cadence in the first year: short by about ${money(-end)} for the yearly plan's ${cap(state.farm.start.season)}.`);
  }
  if (syncInfo && syncInfo.from >= 4) {
    const seq = planOrder();
    const last = seq[3];
    msgs.push(`Not on the yearly schedule by next year: ${cap(last)} can't be planted like the yearly plan (Running for years)${syncInfo.why[last] ? ` because ${syncReason(last, syncInfo.why[last])}` : ''}, so next ${cap(seq[0])} won't carry straight on.`);
  }
  if (never) msgs.push(`Can't reach with your seed upgrade and fertilizer (no chance of that quality, or no harvest when started that season): ${never}.`);
  planNotes = msgs;
  }

  function bindFarm() {
    const farm = () => state.farm;
    // Plan changes re-plan every sprinkler; view changes (map tabs, shop options) only re-render.
    const changed = () => { replan(); persist(); renderFarm(); };
    const viewChanged = () => { persist(); renderFarm(); };
    const groupOf = (el) => {
      const row = el.closest('[data-group]');
      return row && farm().groups.find((g) => g.id === row.dataset.group);
    };
    $('#farmGroups').addEventListener('change', (e) => {
      const t = e.target;
      const grp = groupOf(t);
      if (!grp || !t.dataset.groupField) return;
      const field = t.dataset.groupField;
      if (field === 'type') grp.type = D.SPRINKLERS.find((x) => x.id === t.value).id;
      else grp[field] = clampInt(t.value, 1, GRID_MAX, grp[field]);
      syncGrid(farm());
      changed();
    });
    $('#farmGroups').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-group-remove]');
      const grp = btn && groupOf(btn);
      if (!grp) return;
      farm().groups = farm().groups.filter((g) => g !== grp);
      syncGrid(farm());
      changed();
    });
    $('#btnAddGroup').addEventListener('click', () => {
      if (farm().groups.length >= GROUP_MAX) return;
      farm().groups.push(defaultGroup('II'));
      syncGrid(farm());
      changed();
    });
    $('#autoSfh').addEventListener('change', () => {
      farm().auto.sfh = $('#autoSfh').checked;
      syncGrid(farm());
      changed();
    });
    $('#autoFert').addEventListener('change', () => {
      farm().auto.fertilizer = $('#autoFert').value;
      if (farm().auto.fertilizer !== 'best') for (const sp of farm().sprinklers) for (const s of D.SEASONS) sp.seasons[s].fertilizer = farm().auto.fertilizer;
      changed();
    });
    const onChange = (sel, fn) => $(sel).addEventListener('change', () => { fn($(sel)); changed(); });
    onChange('#autoGoal', (el) => { farm().auto.goal = el.value; });
    onChange('#autoValue', (el) => { farm().auto.valueBy = el.value; });
    onChange('#autoFillFrom', (el) => { farm().auto.fillFrom = el.value; });
    onChange('#autoCover', (el) => { farm().auto.coverAll = el.checked; });
    onChange('#autoFillAll', (el) => { farm().auto.fillAll = el.checked; });
    onChange('#autoMinYield', (el) => { farm().auto.minYield = el.checked; });
    onChange('#autoSelfFund', (el) => { farm().auto.selfFund = el.checked; });
    onChange('#autoYearlyBreakEven', (el) => { farm().auto.yearlyBreakEven = el.checked; });
    onChange('#autoYearlySavings', (el) => { farm().auto.yearlySavings = el.checked; });
    onChange('#autoCarry', (el) => { farm().auto.carry = el.checked; });
    onChange('#autoSyncAsap', (el) => { farm().auto.syncAsap = el.checked; });
    onChange('#startMode', (el) => { farm().start.mode = el.value; });
    onChange('#startSeason', (el) => { farm().start.season = el.value; });
    onChange('#startDay', (el) => { farm().start.day = clampInt(el.value, 1, D.SEASON_DAYS, 1); });
    onChange('#startGold', (el) => { farm().start.gold = clampInt(el.value, 0, 1e9, 0); });
    onChange('#startGoldFor', (el) => { farm().start.goldFor = el.value; });
    onChange('#startPrebuy', (el) => { farm().start.prebuy = el.checked; });
    $('#minYieldOpts').addEventListener('change', (e) => {
      const k = e.target.dataset.min;
      if (!k) return;
      farm().auto.min[k] = clampInt(e.target.value, 0, 100000, 0);
      changed();
    });
    const jump = $('#farmJump');
    const jumpSelect = $('#farmJumpSelect');
    function jumpTo(section, focus = false) {
      if (section === 'top') {
        const setup = $('#farmSetup');
        setup.open = true;
        if (focus) setup.querySelector('summary').focus({ preventScroll: true });
        $('#tab-farm').scrollIntoView({ block: 'start' });
        return;
      }
      const box = document.getElementById(section);
      // Open the section (or its first collapsed part) so the jump lands on something to read.
      const d = box.matches('details') ? box : box.querySelector('details');
      if (d && !d.open) d.open = true;
      if (focus) {
        const summary = d?.querySelector('summary');
        if (summary) summary.focus({ preventScroll: true });
        else {
          box.tabIndex = -1;
          box.focus({ preventScroll: true });
        }
      }
      box.scrollIntoView({ block: 'start' });
    }
    jump.querySelectorAll('[data-jump]').forEach((b) => {
      jumpSelect.add(new Option(b.textContent, b.dataset.jump));
    });
    jump.addEventListener('click', (e) => {
      const b = e.target.closest('[data-jump]');
      if (b) jumpTo(b.dataset.jump);
    });
    jumpSelect.addEventListener('change', () => {
      if (jumpSelect.value) jumpTo(jumpSelect.value, true);
      jumpSelect.selectedIndex = 0;
    });
    // Print: only the costs, season guide and shopping plan, opened and in light colors.
    let printRestore = null;
    const endPrint = () => {
      if (!printRestore) return;
      printRestore();
      printRestore = null;
    };
    $('#btnPrint').addEventListener('click', () => {
      endPrint();
      const parts = [...document.querySelectorAll('#farmGuide details, #farmShop details')];
      const wasOpen = parts.map((d) => d.open);
      const theme = document.documentElement.dataset.theme;
      parts.forEach((d) => { d.open = true; });
      document.body.classList.add('print-plan');
      document.documentElement.dataset.theme = 'light';
      printRestore = () => {
        document.body.classList.remove('print-plan');
        document.documentElement.dataset.theme = theme;
        parts.forEach((d, i) => { if (d.isConnected) d.open = wasOpen[i]; });
      };
      window.addEventListener('afterprint', endPrint, { once: true });
      window.print();
    });
    $('#farmProduce').addEventListener('toggle', (e) => {
      if (e.target.matches('details.produce')) produceOpen = e.target.open;
      if (e.target.matches('details.stations')) stationsOpen = e.target.open;
    }, true);
    $('#farmProduce').addEventListener('change', (e) => {
      const id = e.target.dataset.produceSale;
      if (id) farm().produceSales[id] = e.target.value;
      else if (e.target.id === 'produceSort') farm().produceSort = e.target.value;
      else if (e.target.id === 'produceGroupBySeason') farm().produceGroupBySeason = e.target.checked;
      else return;
      persist();
      $('#produceResults').innerHTML = produceResults();
    });
    $('#farmGuide').addEventListener('toggle', (e) => { guideOpen = e.target.open; }, true);
    $('#farmGuide').addEventListener('click', (e) => {
      const b = e.target.closest('[data-guide-mode]');
      if (b) { farm().guideMode = b.dataset.guideMode; viewChanged(); }
    });
    $('#farmShop').addEventListener('toggle', (e) => { if (e.target.matches('details')) shopOpenDetails = e.target.open; }, true);
    $('#farmToday').addEventListener('toggle', (e) => { if (e.target.matches('details')) todayOpen = e.target.open; }, true);
    $('#farmToday').addEventListener('click', (e) => {
      const b = e.target.closest('[data-today-step]');
      if (!b) return;
      const t = farm().today;
      let i = D.SEASONS.indexOf(t.season) * D.SEASON_DAYS + t.day - 1 + Number(b.dataset.todayStep);
      i = (i + D.SEASONS.length * D.SEASON_DAYS) % (D.SEASONS.length * D.SEASON_DAYS);
      t.season = D.SEASONS[Math.floor(i / D.SEASON_DAYS)];
      t.day = (i % D.SEASON_DAYS) + 1;
      viewChanged();
      $(`#farmToday [data-today-step="${b.dataset.todayStep}"]`)?.focus();
    });
    $('#farmToday').addEventListener('change', (e) => {
      if (e.target.id === 'todaySeason') farm().today.season = e.target.value;
      else if (e.target.id === 'todayDay') farm().today.day = clampInt(e.target.value, 1, D.SEASON_DAYS, 1);
      else return;
      viewChanged();
    });
    $('#farmShop').addEventListener('click', (e) => {
      const b = e.target.closest('[data-shop-view]');
      if (b) { farm().shop.view = b.dataset.shopView; viewChanged(); }
    });
    $('#farmShop').addEventListener('change', (e) => {
      if (e.target.id === 'shopComputer') farm().shop.computer = e.target.checked;
      else if (e.target.id === 'shopFestivals') farm().shop.festivalsClosed = e.target.checked;
      else return;
      viewChanged();
    });

    $('#farmMap').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-map-view]');
      if (tab) { farm().view = tab.dataset.mapView; viewChanged(); return; }
      const mode = e.target.closest('[data-map-mode]');
      if (mode) { farm().mapMode = mode.dataset.mapMode; viewChanged(); return; }
      const dayBtn = e.target.closest('[data-map-day]');
      if (dayBtn) { farm().mapDay = Number(dayBtn.dataset.mapDay); viewChanged(); return; }
      if (e.target.closest('[data-map-rest]')) { farm().mapRest = !farm().mapRest; viewChanged(); return; }
      const toggle = e.target.closest('[data-sp-toggle]');
      if (toggle) {
        const sp = farm().sprinklers.find((x) => x.id === toggle.dataset.spToggle);
        if (!sp) return;
        sp.off = !sp.off;
        changed();
        setStatus(`${sp.name} turned ${sp.off ? 'off' : 'on'}`);
        return;
      }
      const cell = e.target.closest('[data-goto]');
      if (!cell) return;
      if (isSeedSp(cell.dataset.goto)) {
        $('#fruitDetails').open = true;
        $('#fruitDetails').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      $('#farmDetails').open = true;
      const card = document.getElementById(`sp-${cell.dataset.goto}`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        card.classList.add('flash');
        setTimeout(() => card.classList.remove('flash'), 1200);
      }
    });
  }

  // ---------- Data reference ----------

  function renderReference() {
    const crops = [...D.PROCESS_ITEMS, ...D.FRUIT_TREES].sort((a, b) => a.name.localeCompare(b.name));
    $('#cropDataTable tbody').innerHTML = crops.map((c) => {
      const kind = c.seedling ? ' <span class="badge seedling">seedling</span>' : c.group === 'tree' ? ' <span class="badge">fruit tree</span>' : '';
      return `<tr><td>${esc(c.name)}${kind}</td><td>${c.seasons.map(cap).join(', ')}</td><td>${c.rank}</td>
        <td>${c.growth}</td><td>${c.regrow || '—'}</td><td>${c.yield || 1}</td><td>${money(c.seed)}g</td><td>${money(c.sell)}g</td></tr>`;
    }).join('');

    $('#fertTable tbody').innerHTML = D.FERTILIZERS.filter((f) => f.id !== 'none').map((base) => {
      const f = fertilizer(base.id);
      return `<tr><td>${esc(f.name)}</td><td class="left">Better quality odds</td><td>${money(f.cost)}g</td></tr>`;
    }).join('');

    const ferts = D.FERTILIZERS;
    const est = (u, f) => (D.QUALITY_ODDS_ESTIMATED[u] || []).includes(f);
    const estTitle = 'Estimate: the wiki has no fertilizer odds for this seed upgrade, so it is extrapolated from Silver seeds';
    $('#oddsTable thead').innerHTML = `<tr><th>Seed upgrade</th><th>Fertilizer</th>${D.QUALITY_TIERS.map((q) => `<th>${esc(q.name)}</th>`).join('')}</tr>`;
    $('#oddsTable tbody').innerHTML = D.SEED_UPGRADES.flatMap((u) => ferts.map((f, i) => {
      const e = est(u.id, f.id);
      return `<tr${i === 0 ? ' class="group-start"' : ''}${e ? ` class="estimated" title="${estTitle}"` : ''}>${i === 0 ? `<td rowspan="${ferts.length}">${esc(u.name)}</td>` : ''}<td class="left">${esc(f.name)}${e ? '*' : ''}</td>${D.QUALITY_ODDS[u.id][f.id].map((p) => `<td>${p}%</td>`).join('')}</tr>`;
    })).join('');
    $('#qualityTable thead').innerHTML = `<tr><th>Seed upgrade</th>${ferts.map((f) => `<th>${esc(f.name)}</th>`).join('')}</tr>`;
    $('#qualityTable tbody').innerHTML = D.SEED_UPGRADES.map((u) => `<tr><td>${esc(u.name)}</td>${ferts.map((f) => {
      const e = est(u.id, f.id);
      return `<td title="${e ? estTitle : ''}">×${(C.expectedPrice(1000, u.id, f.id) / 1000).toFixed(3)}${e ? '*' : ''}</td>`;
    }).join('')}</tr>`).join('');
  }

  // ---------- Processing ----------

  const chestPositions = new Map(D.CHEST_ITEM_ORDER.map((id, i) => [id, i]));
  const chestPosition = (crop) => chestPositions.get(crop.id) ?? chestPositions.size;

  // Find box: not saved. Text in quotes ("Corn") matches that item name exactly; otherwise any item whose
  // name or products contain the text. While it's set, the filters are ignored.
  let procFind = '';
  const procFindMatch = (c) => {
    const q = procFind.trim().toLowerCase();
    const exact = /^"(.*)"$/.exec(q);
    if (exact) return c.name.toLowerCase() === exact[1];
    return c.name.toLowerCase().includes(q)
      || (D.PROCESSING[c.id] || []).some((ch) => ch.some((st) => st.name.replace('{c}', c.name).toLowerCase().includes(q)));
  };
  function findInProcessing(name) {
    procFind = `"${name}"`;
    showTab('process');
    window.scrollTo(0, 0);
  }

  function renderProcess() {
    const p = state.process;
    const finding = procFind.trim() !== '';
    if ($('#procFind').value !== procFind) $('#procFind').value = procFind;
    $('#procFindNote').hidden = !finding;
    $('#procFindNote').innerHTML = finding ? 'Showing items matching <b>' + esc(procFind.trim()) + '</b>; the machine, season and item filters are ignored. <a href="#" data-proc-clear>Clear</a>' : '';
    $('#procQuality').innerHTML = options([['all', 'All qualities'], ...D.QUALITY_TIERS.map((q) => [q.id, q.name])], p.quality);
    $('#procSort').innerHTML = options(PROCESS_SORTS, p.sort);
    $('#procBestOnly').checked = p.bestOnly;
    const procCrops = procItems();
    renderChecklist('#procMachineFilter', 'Machines', PROCESS_MACHINE_ENTRIES, p.hideMachines);
    renderChecklist('#procSeasonFilter', 'Seasons', D.SEASONS.map((s) => [s, cap(s)]), p.hideSeasons);
    for (const g of D.PROCESS_GROUPS) {
      renderChecklist(procFilterId(g), g.name, procEntries(g), p.hideCrops);
    }
    const tiers = D.QUALITY_TIERS.filter((q) => p.quality === 'all' || q.id === p.quality);
    const crops = procCrops.filter((c) => (finding ? procFindMatch(c) : !p.hideCrops.includes(c.id) && c.seasons.some((s) => !p.hideSeasons.includes(s)))).map((crop) => {
      const rows = [];
      for (const q of tiers) {
        const chains = C.processChains(crop.id, q.mult).filter((ch) => finding || ch.steps.some((st) => !p.hideMachines.includes(st.machine)));
        const qRows = chains.map((ch) => {
          const last = ch.steps[ch.steps.length - 1];
          return { q, ch, total: last.price - ch.raw, pct: (last.price / ch.raw - 1) * 100 };
        });
        // Best path only: the matching chain whose final product sells for the most at this quality.
        rows.push(...(p.bestOnly && qRows.length ? [qRows.reduce((a, b) => (b.total > a.total ? b : a))] : qRows));
      }
      return { crop, rows, pct: Math.max(...rows.map((r) => r.pct)), gold: Math.max(...rows.map((r) => r.total)) };
    }).filter((x) => x.rows.length);
    const by = {
      name: () => 0,
      pct: (a, b) => b.pct - a.pct,
      gold: (a, b) => b.gold - a.gold,
      chest: (a, b) => chestPosition(a.crop) - chestPosition(b.crop),
    }[p.sort];
    crops.sort((a, b) => by(a, b) || a.crop.name.localeCompare(b.crop.name));
    const depth = Math.max(1, ...crops.flatMap((x) => x.rows.map((r) => r.ch.steps.length)));
    const head = Array.from({ length: depth }, (_, i) => `<th class="left">Step ${i + 1}</th><th>Value</th><th>Gain</th>`).join('');
    $('#procTable thead').innerHTML = `<tr><th class="left">Crop</th><th class="left">Quality</th><th>Sell</th>${head}<th>Total gain</th></tr>`;
    const gain = (g, pct) => `<span class="${signClass(g)}">${g >= 0 ? '+' : ''}${money(g)} (${pct >= 0 ? '+' : ''}${Math.round(pct)}%)</span>`;
    $('#procTable tbody').innerHTML = crops.map(({ crop, rows }) => rows.map((r, i) => {
      const steps = Array.from({ length: depth }, (_, k) => {
        const st = r.ch.steps[k];
        return st
          ? `<td class="left" title="${esc(st.machine + (st.note ? ` - ${st.note}` : ''))}">${esc(st.name)} <span class="proc-machine">(${esc(st.machine)})</span></td><td>${money(st.price)}</td><td>${gain(st.gain, st.pct)}</td>`
          : '<td></td><td></td><td></td>';
      }).join('');
      return `<tr class="${i === 0 ? 'proc-first' : ''}"><td class="left">${i === 0 ? esc(crop.name) + (procTag(crop) ? ` <span class="proc-machine">${procTag(crop).trim()}</span>` : '') : ''}</td><td class="left">${esc(r.q.name)}</td>
        <td>${money(Math.round(r.ch.raw))}</td>${steps}<td>${gain(r.total, r.pct)}</td></tr>`;
    }).join('')).join('') || `<tr><td class="left" colspan="${4 + depth * 3}">No items match the filters.</td></tr>`;
  }

  // Processing tab items with at least one product, optionally of one group (crops, forageables, ...).
  const procItems = (g) => (g ? g.items : D.PROCESS_TAB_ITEMS).filter((c) => (D.PROCESSING[c.id] || []).length)
    .sort((a, b) => a.name.localeCompare(b.name));
  const procGroupOf = (c) => D.PROCESS_GROUPS.find((g) => g.items.includes(c));
  const procTag = (c) => (c.seedling ? ' (seedling)' : c.animal ? ` (${c.animal.toLowerCase()})` : procGroupOf(c).tag ? ` (${procGroupOf(c).tag})` : '');
  const procFilterId = (g) => `#proc${cap(g.id)}Filter`;
  // Filter entries [key, label, item ids]: one per item, except animal products, which are listed by animal.
  const procEntries = (g) => {
    const items = procItems(g);
    if (!items.some((c) => c.animal)) return items.map((c) => [c.id, c.name, [c.id]]);
    const animals = [...new Set(items.map((c) => c.animal))].sort((a, b) => a.localeCompare(b));
    return animals.map((a) => [`animal:${a}`, a, items.filter((c) => c.animal === a).map((c) => c.id)]);
  };

  // Excel-style filter: a dropdown with All / None and one checkbox per entry. Entries are [key, label, ids?]; an
  // entry with ids covers those items and is ticked while any of them shows. `hidden` lists unticked item ids.
  function renderChecklist(sel, label, entries, hidden) {
    const box = $(sel);
    const items = entries.map(([id, text, ids]) => [id, text, ids || [id]]);
    const isShown = (ids) => ids.some((x) => !hidden.includes(x));
    const shown = items.filter(([, , ids]) => isShown(ids)).length;
    const summary = shown === items.length ? 'All' : shown === 0 ? 'None' : `${shown} of ${items.length}`;
    const open = box.querySelector('details')?.open ? ' open' : '';
    const scroll = box.querySelector('.check-list')?.scrollTop || 0;
    const tick = (v, text, on, cls) => `<label class="${cls || ''}"><input type="checkbox" data-check="${esc(v)}"${on ? ' checked' : ''}> ${esc(text)}</label>`;
    box.innerHTML = `<details${open}><summary>${esc(label)}: ${summary}</summary><div class="check-pop">
      ${tick('__all', '(All)', shown === items.length, 'check-all')}${tick('__none', '(None)', shown === 0, 'check-all')}
      <div class="check-list">${items.map(([id, text, ids]) => tick(id, text, isShown(ids))).join('')}</div></div></details>`;
    box.querySelector('.check-list').scrollTop = scroll;
  }

  // `entries` returns the list's [key, label, ids?] entries, as given to renderChecklist.
  function bindChecklist(sel, entries, key) {
    $(sel).addEventListener('change', (e) => {
      const v = e.target.dataset.check;
      if (!v) return;
      const p = state.process;
      const all = entries().map(([id, , ids]) => [id, ids || [id]]);
      // (All)/(None) only change this list's items; other lists sharing the key keep theirs.
      const mine = v === '__all' || v === '__none' ? all.flatMap(([, ids]) => ids) : (all.find(([id]) => id === v) || [v, [v]])[1];
      const rest = p[key].filter((x) => !mine.includes(x));
      p[key] = (v === '__none') === e.target.checked ? rest.concat(mine) : rest;
      persist();
      renderProcess();
    });
  }

  function bindProcess() {
    $('#procQuality').addEventListener('change', (e) => { state.process.quality = e.target.value; persist(); renderProcess(); });
    $('#procSort').addEventListener('change', (e) => { state.process.sort = e.target.value; persist(); renderProcess(); });
    $('#procBestOnly').addEventListener('change', (e) => { state.process.bestOnly = e.target.checked; persist(); renderProcess(); });
    $('#procFind').addEventListener('input', (e) => { procFind = e.target.value; renderProcess(); });
    $('#procFindNote').addEventListener('click', (e) => {
      if (!e.target.closest('[data-proc-clear]')) return;
      e.preventDefault();
      procFind = '';
      renderProcess();
    });
    // Crop names elsewhere link here.
    document.addEventListener('click', (e) => {
      const a = e.target.closest('[data-proc-find]');
      if (!a) return;
      e.preventDefault();
      findInProcessing(a.dataset.procFind);
    });
    bindChecklist('#procMachineFilter', () => PROCESS_MACHINE_ENTRIES, 'hideMachines');
    bindChecklist('#procSeasonFilter', () => D.SEASONS.map((x) => [x]), 'hideSeasons');
    for (const g of D.PROCESS_GROUPS) bindChecklist(procFilterId(g), () => procEntries(g), 'hideCrops');
    document.addEventListener('click', (e) => {
      for (const d of document.querySelectorAll('.check-filter details[open]')) if (!d.contains(e.target)) d.open = false;
    });
  }

  // ---------- Saved farms ----------
  // Each saved farm is the whole state (settings, sprinklers), e.g. one per game.

  function renderSaves() {
    const saves = getSaves();
    const names = Object.keys(saves).sort((a, b) => a.localeCompare(b));
    $('#savedFarms').innerHTML = names.length
      ? options(names.map((n) => [n, `${n} (${new Date(saves[n].savedAt).toLocaleDateString()}${versionOf(saves[n].state) > STATE_VERSION ? ', newer version' : ''})`]), state.name)
      : '<option value="">No saved farms</option>';
    for (const id of ['#btnSave', '#btnLoad', '#btnDelete', '#savedFarms']) $(id).disabled = !storageOk;
    $('#btnLoad').disabled = $('#btnDelete').disabled = !storageOk || !names.length;
  }

  // Data from a newer version may hold settings this page doesn't know; they'd be dropped.
  const newerOk = (raw, what) => versionOf(raw) <= STATE_VERSION
    || confirm(`${what} was made by a newer version of the planner (save format v${versionOf(raw)}; this page reads up to v${STATE_VERSION}). Settings this page doesn't know will be lost. Load it anyway?`);

  function loadState(raw, msg) {
    const from = versionOf(raw);
    state = readState(raw);
    if (raw && typeof raw === 'object' && from < STATE_VERSION) msg += ` (upgraded from save format v${from})`;
    persist();
    renderAll();
    setStatus(msg);
  }

  // Light/dark theme: kept per browser (not in saved farms). index.html applies it before the first draw.
  const KEY_THEME = `${KEY_PREFIX}.theme`;
  function bindTheme() {
    const btn = $('#btnTheme');
    const show = () => {
      const dark = document.documentElement.dataset.theme === 'dark';
      btn.textContent = dark ? 'Light mode' : 'Dark mode';
      btn.setAttribute('aria-pressed', String(dark));
    };
    btn.addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = t;
      try { localStorage.setItem(KEY_THEME, t); } catch (e) { /* storage blocked: this visit only */ }
      show();
    });
    show();
  }

  function bindSaves() {
    $('#btnSave').addEventListener('click', () => {
      state.name = $('#farmName').value.trim().slice(0, 60) || 'My farm';
      const saves = getSaves();
      if (saves[state.name] && !confirm(`Overwrite saved farm "${state.name}"?`)) return;
      saves[state.name] = { savedAt: new Date().toISOString(), version: STATE_VERSION, state };
      if (writeJson(KEY_SAVES, saves)) {
        persist();
        renderSaves();
        setStatus(`Saved "${state.name}"`);
      }
    });
    $('#btnLoad').addEventListener('click', () => {
      const name = $('#savedFarms').value;
      const entry = getSaves()[name];
      if (!entry) return;
      if (!confirm(`Load "${name}"? Unsaved changes to the current farm will be lost.`) || !newerOk(entry.state, `"${name}"`)) return;
      loadState(entry.state, `Loaded "${name}"`);
    });
    $('#btnDelete').addEventListener('click', () => {
      const name = $('#savedFarms').value;
      const saves = getSaves();
      if (!saves[name] || !confirm(`Delete saved farm "${name}"?`)) return;
      delete saves[name];
      writeJson(KEY_SAVES, saves);
      renderSaves();
      setStatus(`Deleted "${name}"`);
    });
    $('#btnNew').addEventListener('click', () => {
      if (!confirm('Start a new farm with default settings? Unsaved changes to the current farm will be lost.')) return;
      const fresh = defaultState();
      fresh.name = 'New farm';
      loadState(fresh, 'Started a new farm');
    });
    $('#btnExport').addEventListener('click', () => {
      const data = JSON.stringify(Object.assign({}, state, { app: APP_ID, version: STATE_VERSION, exportedAt: new Date().toISOString() }), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${state.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'farm'}.coral-farm.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setStatus('Exported farm file');
    });
    $('#fileImport').addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        let raw;
        try {
          raw = JSON.parse(reader.result);
        } catch (err) {
          setStatus('Import failed: not a valid JSON file', true);
          return;
        }
        if (!raw || raw.app !== APP_ID) {
          setStatus('Import failed: not a Coral Island Crop Planner file', true);
          return;
        }
        if (!newerOk(raw, `"${raw.name || file.name}"`)) return;
        loadState(raw, `Imported "${raw.name || file.name}"`);
      };
      reader.onerror = () => setStatus('Import failed: could not read file', true);
      reader.readAsText(file);
    });
    $('#btnShare').addEventListener('click', async () => {
      const url = `${location.href.split('#')[0]}#farm=${await encodeShare(state)}`;
      try {
        await navigator.clipboard.writeText(url);
        setStatus('Copied a share link for this farm');
      } catch (e) {
        prompt('Copy this link to share the farm:', url);
      }
    });
    window.addEventListener('hashchange', loadShared);
  }

  // Share links: the farm as JSON in the URL hash (#farm=...), deflated when the browser can ('z' prefix,
  // else 'j'), in base64url. The hash never reaches a server.
  const b64url = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  async function encodeShare(s) {
    const bytes = new TextEncoder().encode(JSON.stringify(Object.assign({}, s, { app: APP_ID, version: STATE_VERSION })));
    if (typeof CompressionStream === 'function') {
      try { return `z${b64url(await pipe(bytes, new CompressionStream('deflate-raw')))}`; } catch (e) { /* fall back to plain */ }
    }
    return `j${b64url(bytes)}`;
  }
  async function decodeShare(code) {
    const bytes = unb64url(code.slice(1));
    const json = code[0] === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
    return JSON.parse(new TextDecoder().decode(json));
  }
  async function loadShared() {
    const m = /^#farm=([zj][\w-]+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.href.split('#')[0]);
    let raw;
    try {
      raw = await decodeShare(m[1]);
    } catch (e) {
      setStatus('Share link failed: the link is damaged or incomplete', true);
      return;
    }
    if (!raw || raw.app !== APP_ID) {
      setStatus('Share link failed: not a Coral Island Crop Planner farm', true);
      return;
    }
    const name = raw.name || 'Shared farm';
    if (!confirm(`Open the shared farm "${name}"? Unsaved changes to the current farm will be lost.`) || !newerOk(raw, `"${name}"`)) return;
    loadState(raw, `Opened shared farm "${name}"`);
  }

  // ---------- Greenhouse, offerings & giant crops ----------

  // Every land crop and fruit plant planted on Spring 1 in the year-round greenhouse, scored with each
  // fertilizer Sam sells at the town rank; the best by later-year profit is kept. Later years: regrowing
  // crops just keep producing (no seeds), single-harvest crops repeat their replant cycle.
  function greenhouseRows() {
    const set = state.settings;
    const days = D.GREENHOUSE.days;
    const ferts = D.FERTILIZERS.filter((f) => !f.shopRank || C.rankAllows(f.shopRank, set.rank));
    return D.CROPS.concat(D.SEEDLING_FRUITS).map((crop) => {
      const plot = crop.plotTiles || 1;
      const yearRound = Object.assign({}, crop, { seasons: D.SEASONS.slice() });
      const opts = { season: 'spring', day: 1, tiles: 1, maxSeasons: D.SEASONS.length, replant: true, reapplyFertilizer: set.reapplyFertilizer,
        seedUpgrade: crop.seedling ? set.seedlingUpgrade : set.seedUpgrade, qualitySkill: set.qualitySkill, doubleCrop: set.doubleCrop, cropPrice: set.cropPrice };
      const best = ferts.map((f) => {
        const fert = fertilizer(f.id);
        const r = C.simulate(yearRound, Object.assign({}, opts, { fertilizer: fert }));
        const perHarvest = (r.itemsPerHarvest * r.pricePerItem) / plot;
        const later = crop.regrow ? (days / crop.regrow) * perHarvest
          : (days / crop.growth) * (perHarvest - crop.seed / plot - (set.reapplyFertilizer ? fert.cost : 0));
        return { r, fert, year1: r.perTile.profit, later };
      }).reduce((a, b) => (b.later > a.later + 1e-9 ? b : a));
      return Object.assign({ crop, locked: !C.rankAllows(crop.rank, set.rank) }, best);
    }).sort((a, b) => b.later - a.later || a.crop.name.localeCompare(b.crop.name));
  }

  // Fruit trees in the greenhouse fruit all year (3 fruits every 4 days once grown, after 28 days). They
  // need no water or fertilizer; quality uses the Sapling upgrade. `later` is per tree.
  function ghTreeRows() {
    const set = state.settings;
    const yieldMult = set.doubleCrop ? 1 + D.SKILLS.doubleCrop : 1;
    const valueMult = yieldMult * (set.cropPrice ? 1 + D.SKILLS.cropPrice : 1);
    return D.FRUIT_TREES.map((t) => {
      const pricePerItem = C.expectedPrice(t.sell, set.saplingUpgrade, 'none', set.qualitySkill) * valueMult;
      const harvestDays = [];
      for (let d = t.growth + 1; d <= D.GREENHOUSE.days; d += t.regrow) harvestDays.push(d);
      return { crop: t, tree: true, locked: !C.rankAllows(t.rank, set.rank), fert: { id: 'none', name: 'None' },
        r: { itemsPerHarvest: t.yield, pricePerItem, yieldMult, harvestDays },
        year1: harvestDays.length * t.yield * pricePerItem - t.seed, later: (D.GREENHOUSE.days / t.regrow) * t.yield * pricePerItem };
    });
  }

  // Fewest sprinklers that water every greenhouse tile. A sprinkler waters the (2r+1)-wide square around
  // it, so each side needs ceil(14 / (2r+1)) of them (the corners are too far apart to share one):
  // 4 Sprinkler III, 9 Sprinkler II or 25 Sprinkler I, spread evenly. Reserved tree bands need no water.
  const GH_SIZE = 14;
  function ghSprinklers(type, top = 0, bottom = GH_SIZE, interplant = false, mirrorX = false, mirrorY = false) {
    const sp = D.SPRINKLERS.find((s) => s.id === type) || D.SPRINKLERS[D.SPRINKLERS.length - 1];
    const r = (Math.sqrt(sp.tiles + 1) - 1) / 2;
    const spread = (len, from) => {
      const n = Math.ceil(len / (2 * r + 1));
      return Array.from({ length: n }, (_, i) => from + (n > 1 ? r + Math.round((i * (len - 1 - 2 * r)) / (n - 1)) : Math.min(r, Math.floor((len - 1) / 2))));
    };
    // Keep full square coverage but put sprinkler columns off the tree grid.
    const mirrored = { I: [1, 3, 5, 8, 10, 12], II: [1, 5, 8, 12], III: [3, 10] }[sp.id];
    const xs = mirrorX ? mirrored
      : interplant ? { I: [1, 4, 7, 10, 13], II: [2, 7, 11], III: [4, 10] }[sp.id] : spread(GH_SIZE, 0);
    const ys = mirrorY && bottom - top === GH_SIZE ? mirrored : spread(mirrorY ? (bottom - top) / 2 : bottom - top, top);
    if (mirrorY && bottom - top !== GH_SIZE) ys.push(...ys.map((y) => GH_SIZE - 1 - y).reverse());
    return { sp, r, at: ys.flatMap((y) => xs.map((x) => [x, y])) };
  }

  // Fruit trees (wiki "Fruit tree" and "Greenhouse"): a growing tree needs nothing in the 5x5 square around
  // it; the squares of neighbouring trees may overlap, but no tree may stand in another's, and the greenhouse
  // wall and border don't count. So trees stand 3 tiles apart from the wall inwards: 5 a row, in rows of
  // 3 tiles that hold only trees. Up to 5 rows (25 trees) fit.
  const GH_TREE_GAP = 3;
  const GH_TREE_ROW = Math.floor((GH_SIZE - 1) / GH_TREE_GAP) + 1;
  const GH_TREE_ROWS = GH_TREE_ROW;
  const GH_TREE_TILES = (GH_TREE_GAP * GH_SIZE) / GH_TREE_ROW;
  const ghKind = (x) => (x.tree ? 'tree' : x.crop.seedling ? 'fruit' : 'crop');
  const ghBig = (x) => !x.tree && (x.crop.plotTiles || 1) > 1;
  // Profit per tile in later years: fruit trees count the tiles their row takes per tree.
  const ghPerTile = (x) => (x.tree ? x.later / GH_TREE_TILES : x.later);
  const ghAllowed = (x) => !x.locked && state.greenhouse.kinds[ghKind(x)] && !state.greenhouse.exclude.includes(x.crop.id);
  const ghAllRows = () => greenhouseRows().concat(ghTreeRows()).sort((a, b) => ghPerTile(b) - ghPerTile(a) || a.crop.name.localeCompare(b.crop.name));

  // Expected items per plant per day once a crop is growing (Double Crop included).
  const ghRate = (x) => (x.r.itemsPerHarvest * (x.r.yieldMult || 1)) / (x.crop.regrow || x.crop.growth);

  const GH_MIRRORED_TREES = [0, 4, 9, 13];
  function ghMirrorPattern(mirrorX, mirrorY, width = 1) {
    const last = GH_SIZE - width;
    const left = (x) => mirrorX ? Math.min(x, last - x) : x;
    const front = (y) => mirrorY ? Math.min(y, last - y) : y;
    // Visit reflected positions together; opposite corners form a half-turn pair.
    const side = (x, y) => x === left(x) ? (y === front(y) ? 0 : 3) : (y === front(y) ? 2 : 1);
    const key = ([x, y]) => front(y) * GH_SIZE + left(x);
    return { key, order: (a, b) => key(a) - key(b) || side(...a) - side(...b) };
  }

  function ghRepeatPlants(entries, grid, tilePattern, plotPattern) {
    for (const kind of GH_KINDS) {
      const group = entries.filter((e) => ghKind(e.x) === kind);
      if (group.length < 2) continue;
      const { key, order } = kind === 'fruit' ? plotPattern : tilePattern;
      const patches = new Map();
      for (const plant of group.flatMap((e) => e.plants).sort((a, b) => order(a[0], b[0]))) {
        const id = key(plant[0]);
        if (!patches.has(id)) patches.set(id, []);
        patches.get(id).push(plant);
      }
      const targets = group.map((e) => e.plants.length);
      for (const e of group) e.plants = [];
      const remaining = (i) => targets[i] - group[i].plants.length;
      const assign = (i, plants) => {
        group[i].plants.push(...plants);
        for (const plant of plants) for (const [x, y] of plant) grid[y][x] = group[i].x.crop.id;
      };
      let next = 0;
      const leftovers = [];
      // Fill the most complete repeats first so isolated tiles don't consume their crop quota.
      for (const patch of [...patches.values()].sort((a, b) => b.length - a.length)) {
        let i = next;
        while (remaining(i) < patch.length) {
          i = (i + 1) % group.length;
          if (i === next) break;
        }
        if (remaining(i) < patch.length) leftovers.push(...patch);
        else {
          assign(i, patch);
          next = (i + 1) % group.length;
        }
      }
      let start = 0;
      for (let i = 0; i < group.length; i++) {
        const end = start + remaining(i);
        assign(i, leftovers.slice(start, end));
        start = end;
      }
    }
  }

  // One layout with `k` rows of trees. Fruit plants take whole free 2x2 blocks; other crops take free
  // tiles. Blocks are filled two rows at a time, snaking left and right, so each crop forms one patch.
  // `req` items (trees, then fruit plants, then crops) come first, then `fill`:
  // best (the best allowed tree in the free tree spots, the best allowed watered crop elsewhere, and the
  // best single-tile crop in the gaps fruit plants can't use), item (one crop), even (one of each allowed
  // crop in turn until nothing more fits) or none.
  function ghLayout(k, req, fill, allowed, wet, fillsTrees, treeReq, mirrorX = false, mirrorY = false) {
    const gh = state.greenhouse;
    const symmetric = mirrorX || mirrorY;
    const interplant = gh.treesFirst && k > 0;
    const treeRows = Array.from({ length: mirrorY ? k / 2 : k }, (_, r) =>
      mirrorY && interplant ? GH_MIRRORED_TREES[r] : r * GH_TREE_GAP);
    if (mirrorY) treeRows.push(...treeRows.map((y) => GH_SIZE - 1 - y));
    const top = interplant ? 0 : Math.min(GH_SIZE, GH_TREE_GAP * (mirrorY ? k / 2 : k));
    const bottom = mirrorY ? GH_SIZE - top : GH_SIZE;
    const sprk = ghSprinklers(gh.sprinkler, top, wet ? bottom : top, interplant, mirrorX, mirrorY);
    const grid = Array.from({ length: GH_SIZE }, (_, y) => Array(GH_SIZE).fill(y < top || y >= bottom ? '.' : null));
    for (const [x, y] of sprk.at) grid[y][x] = '*';
    // Four tree columns can mirror exactly on an even-width floor; five cannot.
    const treeCols = mirrorX ? GH_MIRRORED_TREES : Array.from({ length: GH_TREE_ROW }, (_, c) => c * GH_TREE_GAP);
    const slots = treeRows.flatMap((y) => treeCols.map((x) => [x, y]));
    const tilePattern = ghMirrorPattern(mirrorX, mirrorY);
    const plotPattern = ghMirrorPattern(mirrorX, mirrorY, 2);
    if (symmetric) slots.sort(tilePattern.order);
    if (interplant) {
      if (!fillsTrees) slots.splice(treeReq);
      for (const [x, y] of slots) grid[y][x] = '.';
    }
    const half = GH_SIZE / 2;
    const blocks = [];
    for (let by = top, row = 0; by < bottom; by += 2, row++) {
      for (let i = 0; i < half; i++) {
        const bx = row % 2 ? half - 1 - i : i;
        blocks.push([[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => [bx * 2 + dx, by + dy]).filter(([, y]) => y < bottom));
      }
    }
    const free = ([x, y]) => grid[y][x] === null;
    const tiles = blocks.flat();
    if (symmetric) {
      tiles.sort(tilePattern.order);
      blocks.sort((a, b) => plotPattern.order(a[0], b[0]));
    }
    const shiftedBlocks = interplant ? Array.from({ length: GH_SIZE - 1 }, (_, y) =>
      Array.from({ length: GH_SIZE - 1 }, (_, x) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]])).flat() : [];
    if (symmetric) shiftedBlocks.sort((a, b) => plotPattern.order(a[0], b[0]));
    const fruitBlocks = blocks.concat(shiftedBlocks);
    const entries = new Map();
    const entry = (x) => { if (!entries.has(x)) entries.set(x, { x, plants: [], target: null }); return entries.get(x); };
    const placeOne = (x) => {
      if (x.tree) {
        const s = slots.find(([sx, sy]) => grid[sy][sx] === '.');
        if (!s) return false;
        grid[s[1]][s[0]] = x.crop.id;
        entry(x).plants.push([s]);
        return true;
      }
      if (!wet) return false;
      const big = ghBig(x);
      const t = big ? null : tiles.find(free);
      const plot = big ? fruitBlocks.find((b) => b.length === 4 && b.every(free)) : t && [t];
      if (!plot) return false;
      for (const [tx, ty] of plot) grid[ty][tx] = x.crop.id;
      entry(x).plants.push(plot);
      return true;
    };
    const placeMany = (x, n) => { let got = 0; while (got < n && placeOne(x)) got++; return got; };
    const order = (x) => (x.tree ? 0 : ghBig(x) ? 1 : 2);
    const short = [];
    for (const q of req.slice().sort((a, b) => order(a.x) - order(b.x))) {
      const got = placeMany(q.x, q.count);
      if (q.target != null) entry(q.x).target = (entry(q.x).target || 0) + q.target;
      if (got < q.count) short.push({ x: q.x, want: q.count, got });
    }
    const bestOf = (f) => allowed.filter(f).sort((a, b) => ghPerTile(b) - ghPerTile(a))[0];
    const single = bestOf((x) => !x.tree && !ghBig(x));
    if (fill.type === 'best') {
      const tree = bestOf((x) => x.tree);
      if (tree) placeMany(tree, Infinity);
      const wetBest = bestOf((x) => !x.tree);
      if (wetBest) placeMany(wetBest, Infinity);
      if (single) placeMany(single, Infinity);
    } else if (fill.type === 'item') {
      placeMany(fill.x, Infinity);
      if (ghBig(fill.x) && single) placeMany(single, Infinity);
    } else if (fill.type === 'even') {
      const items = allowed.slice().sort((a, b) => order(a) - order(b) || ghPerTile(b) - ghPerTile(a));
      for (let placed = true; placed;) {
        placed = false;
        for (const x of items) if (placeOne(x)) placed = true;
      }
    }
    const list = [...entries.values()].filter((e) => e.plants.length);
    if (symmetric) ghRepeatPlants(list, grid, tilePattern, plotPattern);
    const wait = interplant ? Math.max(0, ...list.filter((e) => e.x.tree).map((e) => e.x.crop.growth)) : 0;
    for (const e of list) {
      const n = e.plants.length;
      const days = gh.stagger && !e.x.tree ? Math.min(n, e.x.crop.regrow || e.x.crop.growth) : 1;
      e.days = days;
      e.plantDay = e.plants.map((_, i) => Math.floor((i * days) / n) + 1 + (e.x.tree ? 0 : wait));
      e.tiles = n * (e.x.tree ? 1 : e.x.crop.plotTiles || 1);
      e.perSeason = n * ghRate(e.x) * D.SEASON_DAYS;
      e.gold = e.x.later * e.tiles;
    }
    const trees = list.filter((e) => e.x.tree).reduce((t, e) => t + e.plants.length, 0);
    const used = list.reduce((t, e) => t + (e.x.tree ? 0 : e.tiles), 0);
    return { top, bottom, sprk, grid, entries: list, short, trees, used, wait, gold: list.reduce((t, e) => t + e.gold, 0),
      count: (x) => (entries.has(x) ? entries.get(x).plants.length : 0), soil: (bottom - top) * GH_SIZE - sprk.at.length - (interplant ? trees : 0) };
  }

  function ghAsymmetry(plan) {
    const features = new Set(['*', ...plan.entries.filter((e) => e.x.tree).map((e) => e.x.crop.id)]);
    const cell = (x, y) => {
      const value = plan.grid[y][x];
      return value === '.' && y >= plan.top && y < plan.bottom ? null : value;
    };
    const diff = (a, b) => a === b ? 0 : features.has(a) !== features.has(b) || a === '*' || b === '*' ? 4 : 1;
    let across = 0, along = 0, turn = 0;
    for (let y = 0; y < GH_SIZE; y++) for (let x = 0; x < GH_SIZE; x++) {
      const a = cell(x, y);
      if (x < GH_SIZE / 2) across += diff(a, cell(GH_SIZE - 1 - x, y));
      if (y < GH_SIZE / 2) {
        along += diff(a, cell(x, GH_SIZE - 1 - y));
        turn += diff(a, cell(GH_SIZE - 1 - x, GH_SIZE - 1 - y));
      }
    }
    return { across, along, turn };
  }

  // Works out what to ask the layout for from the goal, then tries each number of tree rows and keeps the
  // best: everything asked for fits first, then (Even mix) the most of the scarcest crop, then the most gold.
  function ghPlan(all) {
    const gh = state.greenhouse;
    const byId = new Map(all.map((x) => [x.crop.id, x]));
    const allowed = all.filter(ghAllowed);
    const notes = [];
    let req = [];
    let fill = { type: 'best' };
    if (gh.goal === 'supply') {
      for (const s of gh.supply) {
        const x = byId.get(s.id);
        if (x) req.push({ x, count: Math.ceil(s.perSeason / (D.SEASON_DAYS * ghRate(x)) - 1e-9), target: s.perSeason });
      }
      const fx = byId.get(gh.fill);
      fill = gh.fill === 'none' ? { type: 'none' } : fx ? { type: 'item', x: fx } : { type: 'best' };
    } else if (gh.goal === 'each') req = allowed.map((x) => ({ x, count: 1 }));
    else if (gh.goal === 'even') fill = { type: 'even' };
    if (gh.goal !== 'supply' && !allowed.length) notes.push('Nothing is allowed in the greenhouse: tick a kind of plant above, or a crop in the ranking.');
    const fillsTrees = (fill.type === 'best' || fill.type === 'even') ? allowed.some((x) => x.tree) : fill.type === 'item' && fill.x.tree;
    const fillsWet = (fill.type === 'best' || fill.type === 'even') ? allowed.some((x) => !x.tree) : fill.type === 'item' && !fill.x.tree;
    const wet = fillsWet || req.some((q) => !q.x.tree);
    const treeReq = req.filter((q) => q.x.tree).reduce((t, q) => t + q.count, 0);
    const kMin = Math.min(GH_TREE_ROWS, Math.ceil(treeReq / GH_TREE_ROW));
    const kMax = fillsTrees ? GH_TREE_ROWS : kMin;
    const missing = (L) => L.short.reduce((t, s) => t + s.want - s.got, 0);
    const scarce = (L) => (gh.goal === 'even' && allowed.length ? Math.min(...allowed.map((x) => L.count(x))) : 0);
    let best = null;
    for (let k = kMin; k <= kMax; k++) {
      const L = ghLayout(k, req, fill, allowed, wet, fillsTrees, treeReq);
      if (!best || (missing(L) !== missing(best) ? missing(L) < missing(best) : scarce(L) !== scarce(best) ? scarce(L) > scarce(best) : L.gold > best.gold + 1e-6)) best = L;
    }
    let symmetryNote = '';
    let symmetryWarning = false;
    const { symmetryX, symmetryY } = gh;
    if (symmetryX || symmetryY) {
      const baseline = best;
      let imbalance = ghAsymmetry(best);
      const score = ({ across, along, turn }) => symmetryX && symmetryY
        ? across + along + Math.max(across, along) + turn / 2 : symmetryX ? across : along;
      let bestScore = score(imbalance);
      const shortByCrop = new Map(baseline.short.map(({ x, want, got }) => [x, want - got]));
      const modes = symmetryX && symmetryY ? [[true, true], [true, false], [false, true]] : [[symmetryX, symmetryY]];
      for (const [mirrorX, mirrorY] of modes) {
        const columns = mirrorX ? GH_MIRRORED_TREES.length : GH_TREE_ROW;
        const step = mirrorY ? 2 : 1;
        const rows = GH_TREE_ROWS - GH_TREE_ROWS % step;
        const first = Math.min(rows, step * Math.ceil(treeReq / (columns * step)));
        for (let k = first; k <= (fillsTrees ? rows : first); k += step) {
          const L = ghLayout(k, req, fill, allowed, wet, fillsTrees, treeReq, mirrorX, mirrorY);
          if ((baseline.trees && !L.trees) || (baseline.used && !L.used) || scarce(L) < scarce(baseline)
            || L.short.some(({ x, want, got }) => want - got > (shortByCrop.get(x) || 0))) continue;
          const candidate = ghAsymmetry(L);
          const candidateScore = score(candidate);
          if (candidateScore < bestScore || (candidateScore === bestScore && L.gold > best.gold + 1e-6)) {
            best = L;
            imbalance = candidate;
            bestScore = candidateScore;
          }
        }
      }
      const symmetryCost = baseline.gold - best.gold;
      symmetryWarning = symmetryCost > Math.abs(baseline.gold) * 0.05;
      const description = !imbalance.across && !imbalance.along ? 'Mirrored left-right and front-back.'
        : !imbalance.across ? 'Mirrored left-right.' : !imbalance.along ? 'Mirrored front-back.'
          : !imbalance.turn ? 'Symmetric under a half turn.' : 'Using a more balanced layout.';
      symmetryNote = best === baseline ? (!bestScore ? description : 'Kept the standard layout: no more balanced layout met the planting goals.')
        : symmetryWarning
          ? `${description} Symmetry costs ${money(symmetryCost)}g per year${baseline.gold ? ` (${(100 * symmetryCost / Math.abs(baseline.gold)).toFixed(1)}% less projected profit)` : ''} compared with the standard layout.`
          : description;
    }
    best.symmetryNote = symmetryNote;
    best.symmetryWarning = symmetryWarning;
    for (const s of best.short) {
      const unit = s.x.tree ? 'tree' : ghBig(s.x) ? 'plant' : 'tile';
      notes.push(`Not enough room for ${s.x.crop.name}: it needs ${s.want} ${unit}${s.want === 1 ? '' : 's'} and gets ${s.got}.`);
    }
    best.notes = notes;
    best.noSingle = !allowed.some((x) => !x.tree && !ghBig(x));
    return best;
  }

  function ghDiagram(plan) {
    const { sprk, entries, top, bottom } = plan;
    const cells = [];
    for (let y = 0; y < GH_SIZE; y++) for (let x = 0; x < GH_SIZE; x++) cells.push(`<rect class="${y < top || y >= bottom ? 'gh-clear' : 'gh-soil'}" x="${x}" y="${y}" width="1" height="1"/>`);
    const plants = entries.flatMap((e) => e.plants.map((tiles, i) => {
      const xs = tiles.map((t) => t[0]);
      const ys = tiles.map((t) => t[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const w = Math.max(...xs) - x + 1;
      const h = Math.max(...ys) - y + 1;
      const day = e.plantDay[i];
      if (e.x.tree) {
        return `<g class="gh-plant gh-tree" data-crop="${esc(e.x.crop.id)}" data-x="${x}" data-y="${y}"><title>${esc(e.x.crop.name)} tree (no water; nothing within 2 tiles while it grows)</title>
          <circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.62" fill="hsl(${cropHue(e.x.crop.id)} 45% 52%)"/></g>`;
      }
      return `<g class="gh-plant" data-crop="${esc(e.x.crop.id)}" data-day="${day}"><title>${esc(e.x.crop.name)}${e.days > 1 || day > 1 ? `, plant on day ${day}` : ''}</title>
        <rect x="${x + 0.05}" y="${y + 0.05}" width="${w - 0.1}" height="${h - 0.1}" rx="${w > 1 ? 0.35 : 0.15}" fill="hsl(${cropHue(e.x.crop.id)} 55% 72%)"/>${e.days > 1 ? `<text x="${x + w / 2}" y="${y + h / 2 + 0.16}">${day}</text>` : ''}</g>`;
    }));
    const r = sprk.r;
    const cover = sprk.at.map(([x, y]) => `<rect class="gh-cover" x="${Math.max(0, x - r)}" y="${Math.max(top, y - r)}" width="${Math.min(GH_SIZE, x + r + 1) - Math.max(0, x - r)}" height="${Math.min(bottom, y + r + 1) - Math.max(top, y - r)}"/>`);
    const sprinklers = sprk.at.map(([x, y]) => `<g class="gh-sprinkler" data-x="${x}" data-y="${y}"><title>${esc(sprk.sp.name)}</title><rect x="${x}" y="${y}" width="1" height="1"/><circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.28"/></g>`);
    return `<svg id="ghMap" class="gh-map" viewBox="-0.2 -0.2 ${GH_SIZE + 0.4} ${GH_SIZE + 0.4}" role="img" aria-label="Greenhouse layout: ${GH_SIZE} by ${GH_SIZE} tiles with ${sprk.at.length} sprinklers">
      <rect class="gh-frame" x="-0.2" y="-0.2" width="${GH_SIZE + 0.4}" height="${GH_SIZE + 0.4}" rx="0.3"/>${cells.join('')}${plants.join('')}${cover.join('')}${sprinklers.join('')}</svg>`;
  }

  function renderGhPlan(all) {
    const gh = state.greenhouse;
    const plan = ghPlan(all);
    const fmt = (n) => (n >= 10 ? money(n) : n.toFixed(1));
    const empty = plan.soil - plan.used;
    const table = plan.entries.map((e) => {
      const { crop } = e.x;
      const n = e.plants.length;
      const plot = crop.plotTiles || 1;
      const off = D.SEASONS.filter((s) => !crop.seasons.includes(s));
      const tilesCell = e.x.tree ? `${n} <span class="hint">tree${n === 1 ? '' : 's'}</span>`
        : `${e.tiles}${plot > 1 ? ` <span class="hint">(${n} plant${n === 1 ? '' : 's'})</span>` : ''}`;
      const perDay = Math.ceil(n / e.days);
      const firstDay = e.plantDay[0];
      const how = e.x.tree ? 'Plant on day 1' : e.days > 1 ? `About ${perDay} ${plot > 1 ? 'plant' : 'tile'}${perDay > 1 ? 's' : ''} a day on days ${firstDay}–${firstDay + e.days - 1}` : `All on day ${firstDay}`;
      const then = e.x.tree ? `fruits from day ${crop.growth + 1}, then every ${crop.regrow} days all year; no water or fertilizer`
        : crop.regrow ? `harvest every ${crop.regrow} days, for good` : `replant each harvest (every ${crop.growth} days)`;
      const target = e.target != null ? `<div class="hint">wanted ${fmt(e.target)}</div>` : '';
      return `<tr data-crop="${esc(crop.id)}"><td class="left"><span class="gh-swatch${e.x.tree ? ' gh-swatch-tree' : ''}" style="background:hsl(${cropHue(crop.id)} ${e.x.tree ? '45% 52%' : '55% 72%'})"></span>${procLink(crop)}${e.x.tree ? ' <span class="hint">tree</span>' : ''}</td>
        <td>${tilesCell}</td><td class="left">${how}, then ${then}${e.x.fert.id === 'none' ? '' : `; ${esc(e.x.fert.name)}`}</td>
        <td>${fmt(e.perSeason)}${target}<div class="hint">${fmt(e.perSeason / D.SEASON_DAYS)}/day</div></td>
        <td class="${signClass(e.gold)}">${money(e.gold)}</td><td class="left">${off.length ? off.map(cap).join(', ') : '<span class="hint">grows outdoors all year</span>'}</td></tr>`;
    }).join('');
    const notes = plan.notes.concat(empty > 0 ? [`${empty} tile${empty > 1 ? 's are' : ' is'} left empty${plan.noSingle && plan.used ? ' (too small for a 2×2 fruit plant; allow a crop to use them)' : ''}.`] : []);
    const water = plan.sprk.at.length
      ? `${plan.sprk.at.length} ${esc(plan.sprk.sp.name)} cover all ${plan.soil} plantable soil tiles.`
      : plan.top < GH_SIZE ? 'Nothing planned needs water, so no sprinklers.' : '';
    const treeBands = plan.bottom < GH_SIZE ? `the first and last ${plan.top} rows` : `the top ${plan.top} rows`;
    const treeNote = plan.wait
      ? ` Plant the ${plan.trees} fruit tree${plan.trees === 1 ? '' : 's'} on day 1. Keep the area within 2 tiles of each sapling clear until the trees mature.${plan.sprk.at.length ? ` Then install sprinklers and plant in the gaps from day ${plan.wait + 1}. The layout shows the finished greenhouse.` : ''}`
      : plan.trees ? ` The ${plan.trees} fruit tree${plan.trees > 1 ? 's' : ''} occupy ${treeBands}: nothing may stand within 2 tiles of a growing tree, though trees' squares may overlap, so they stand at least 3 tiles apart. Trees need no water.` : '';
    $('#ghPlan').innerHTML = `<p class="hint gh-summary">${water}${treeNote} Planned: <b>${money(plan.gold)}g</b> a year once everything is growing.</p>
      ${plan.symmetryNote ? `<p class="hint${plan.symmetryWarning ? ' neg' : ''} gh-symmetry-note">${plan.symmetryNote}</p>` : ''}
      ${notes.map((n) => `<p class="hint neg">${esc(n)}</p>`).join('')}
      <div class="gh-layout">${ghDiagram(plan)}
        <div class="table-wrap"><table id="ghPlanTable" class="data"><thead><tr><th class="left">Crop</th><th>Tiles</th><th class="left">Planting</th>
          <th title="Expected items per 28 days once growing, any quality">Items/season</th><th title="Profit in each later year">Gold/year</th>
          <th class="left" title="Seasons it doesn't grow outdoors, when the greenhouse is your only supply">Off-season outdoors</th></tr></thead><tbody>${table}</tbody></table></div></div>
      <p class="hint">${plan.sprk.at.length ? 'Dashed squares show each sprinkler\'s reach.' : ''}${gh.stagger && plan.entries.some((e) => e.days > 1) ? ' Numbers are the day to plant each tile, counted from the day you start: planting a share each day means some is ready to harvest every day.' : ''}</p>`;
  }

  const ghLabel = (x) => `${x.crop.name}${x.tree ? ' (fruit tree)' : x.crop.seedling ? ' (fruit plant)' : ''}${x.locked ? ` (rank ${x.crop.rank})` : ''}`;

  function renderGhSupply(all) {
    const gh = state.greenhouse;
    const box = $('#ghSupply');
    box.hidden = gh.goal !== 'supply';
    if (box.hidden) { box.innerHTML = ''; return; }
    const opts = (sel) => options(all.slice().sort((a, b) => a.crop.name.localeCompare(b.crop.name)).map((x) => [x.crop.id,
      `${ghLabel(x)}, outdoors ${x.crop.seasons.map(cap).join('/')}`]), sel);
    box.innerHTML = `<div class="gh-supply">${gh.supply.map((s, i) => `<div class="gh-supply-row">
        <label>Crop <select data-gh-crop="${i}">${opts(s.id)}</select></label>
        <label title="Items you want each 28-day season, any quality">Items per season <input data-gh-qty="${i}" type="number" min="1" max="99999" step="1" value="${s.perSeason}"></label>
        <button type="button" class="soft small" data-gh-remove="${i}" aria-label="Remove ${esc((ghCropById(s.id) || {}).name || '')}">Remove</button></div>`).join('')}
      ${gh.supply.length < GH_MAX_SUPPLY ? '<button id="ghAdd" type="button" class="soft">Add a crop</button>' : ''}
      ${gh.supply.length ? '' : '<p class="hint">Add the crops you want all year, e.g. an off-season crop you need for cooking, gifts or offerings. These are grown even if they aren\'t allowed below; the rest is filled from the allowed crops.</p>'}</div>`;
  }

  function renderGreenhouse() {
    const gh = state.greenhouse;
    const all = ghAllRows();
    $('#ghGoal').innerHTML = options([['gold', 'Most gold'], ['each', 'Most gold, at least one of each'], ['even', 'Even mix'],
      ['supply', 'Steady supply of chosen crops']], gh.goal);
    $('#ghSprinkler').innerHTML = options(D.SPRINKLERS.slice().reverse().map((s) => [s.id, s.name]), gh.sprinkler);
    $('#ghFill').innerHTML = options([['best', 'Most profitable allowed crop'], ['none', 'Nothing']]
      .concat(all.filter((x) => !x.locked).sort((a, b) => a.crop.name.localeCompare(b.crop.name)).map((x) => [x.crop.id, ghLabel(x)])), gh.fill);
    $('#ghFillWrap').hidden = gh.goal !== 'supply';
    $('#ghStagger').checked = gh.stagger;
    $('#ghTreesFirst').checked = gh.treesFirst;
    $('#ghSymmetryX').checked = gh.symmetryX;
    $('#ghSymmetryY').checked = gh.symmetryY;
    $('#ghShowLocked').checked = gh.showLocked;
    document.querySelectorAll('#tab-greenhouse [data-gh-kind]').forEach((el) => { el.checked = gh.kinds[el.dataset.ghKind]; });
    renderGhSupply(all);
    renderGhPlan(all);
    const soil = GH_SIZE * GH_SIZE - ghSprinklers(gh.sprinkler).at.length;
    const kindName = { crop: 'Crops', fruit: 'Fruit plants', tree: 'Fruit trees' };
    $('#ghTable tbody').innerHTML = all.filter((x) => gh.showLocked || !x.locked).map((x) => {
      const { crop, locked, fert, r, year1, later } = x;
      const per = x.tree ? GH_TREE_TILES : 1;
      const whole = x.tree ? later * GH_TREE_ROW * GH_TREE_ROWS : later * soil;
      const sold = x.tree ? ['any'] : D.SHOP_SEED_SEASON[crop.id] ? [D.SHOP_SEED_SEASON[crop.id]] : crop.seasons;
      const kindOn = gh.kinds[ghKind(x)];
      const allow = !locked && kindOn && !gh.exclude.includes(crop.id);
      const badge = x.tree ? ' <span class="badge">fruit tree</span>' : crop.seedling ? ' <span class="badge seedling">seedling</span>' : '';
      const repeat = x.tree ? ` <span class="hint">from day ${crop.growth + 1}, every ${crop.regrow}d</span>` : crop.regrow ? ` <span class="hint">then every ${crop.regrow}d</span>` : '';
      return `<tr class="${locked ? 'locked' : ''}${allow ? '' : ' gh-off'}" data-crop="${esc(crop.id)}"><td>${procLink(crop)}${badge}</td>
        <td>${sold.map(cap).join(', ')}</td><td>${crop.rank}</td><td>${esc(fert.name)}</td><td>${r.harvestDays.length}${repeat}</td>
        <td class="${signClass(year1)}">${money(year1 / per)}</td><td class="${signClass(later)}">${money(later / per)}</td><td class="${signClass(later)}">${money(whole)}</td>
        <td><input type="checkbox" data-gh-allow="${esc(crop.id)}" ${!gh.exclude.includes(crop.id) ? 'checked' : ''} ${locked || !kindOn ? 'disabled' : ''}
          aria-label="Allow ${esc(crop.name)}" title="${locked ? `Needs town rank ${crop.rank}` : kindOn ? 'Untick to keep it out of the plan' : `${kindName[ghKind(x)]} are turned off above`}"></td></tr>`;
    }).join('');
  }

  function bindGreenhouse() {
    const tab = $('#tab-greenhouse');
    const gh = () => state.greenhouse;
    const done = () => { persist(); renderGreenhouse(); };
    tab.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'ghGoal') gh().goal = GH_GOALS.includes(t.value) ? t.value : 'gold';
      else if (t.id === 'ghSprinkler') gh().sprinkler = t.value;
      else if (t.id === 'ghFill') gh().fill = t.value;
      else if (t.id === 'ghStagger') gh().stagger = t.checked;
      else if (t.id === 'ghTreesFirst') gh().treesFirst = t.checked;
      else if (t.id === 'ghSymmetryX') gh().symmetryX = t.checked;
      else if (t.id === 'ghSymmetryY') gh().symmetryY = t.checked;
      else if (t.id === 'ghShowLocked') gh().showLocked = t.checked;
      else if (t.dataset.ghKind) gh().kinds[t.dataset.ghKind] = t.checked;
      else if (t.dataset.ghAllow) {
        const ex = new Set(gh().exclude);
        if (t.checked) ex.delete(t.dataset.ghAllow); else ex.add(t.dataset.ghAllow);
        gh().exclude = [...ex];
      } else if (t.dataset.ghCrop != null) gh().supply[+t.dataset.ghCrop].id = t.value;
      else if (t.dataset.ghQty != null) gh().supply[+t.dataset.ghQty].perSeason = clampInt(t.value, 1, 99999, 100);
      else return;
      done();
    });
    tab.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.id === 'ghAdd') {
        const used = new Set(gh().supply.map((s) => s.id));
        const all = ghAllRows();
        const next = all.find((x) => !x.locked && !used.has(x.crop.id) && x.crop.seasons.length < D.SEASONS.length);
        gh().supply.push({ id: (next || all[0]).crop.id, perSeason: 100 });
      } else if (t.dataset.ghRemove != null) gh().supply.splice(+t.dataset.ghRemove, 1);
      else return;
      done();
    });
  }
  // Expected items of a quality or better that the current plan harvests in a year.
  const QUALITY_INDEX = Object.fromEntries(D.QUALITY_TIERS.map((q, i) => [q.id, i + 1]));
  function plannedAtLeast(id, quality) {
    const e = lastProduce.get(id);
    if (!e) return 0;
    const from = QUALITY_INDEX[quality] || 1;
    return Object.values(e.s).reduce((sum, v) => sum + v.slice(from).reduce((a, b) => a + b, 0), 0);
  }
  const itemName = (it) => it.name || (D.PROCESS_ITEMS_BY_ID[it.id] || {}).name || it.id;

  function renderOfferings() {
    const done = new Set(state.offerings.done);
    $('#offerList').innerHTML = D.OFFERINGS.map((o) => {
      const keys = o.items.map((_, i) => `${o.id}:${i}`);
      const n = keys.filter((k) => done.has(k)).length;
      const need = o.need || o.items.length;
      const complete = n >= need;
      const rows = o.items.map((it, i) => {
        const key = keys[i];
        const plannable = it.id && (D.CROPS_BY_ID[it.id] || D.SEEDLING_FRUITS.some((f) => f.id === it.id));
        const planned = plannable ? plannedAtLeast(it.id, it.quality) : null;
        const cls = planned == null ? '' : planned + 1e-9 >= it.qty ? 'pos' : 'neg';
        const plan = planned == null ? '<span class="hint">not planned</span>' : planned >= 10 ? money(planned) : planned.toFixed(1);
        const q = it.quality === 'basic' ? 'Normal' : cap(it.quality);
        const label = it.id && D.PROCESS_ITEMS_BY_ID[it.id] ? procLink(D.PROCESS_ITEMS_BY_ID[it.id]) : esc(itemName(it));
        return `<tr class="${done.has(key) ? 'offered' : ''}"><td><label class="check"><input type="checkbox" data-offer="${esc(key)}"${done.has(key) ? ' checked' : ''}> <span class="sr-only">Offered</span></label></td>
          <td class="left">${label}</td><td>${it.qty}</td><td>${q}</td><td class="${cls}">${plan}</td></tr>`;
      }).join('');
      return `<section class="offering${complete ? ' complete' : ''}" data-offering="${esc(o.id)}"><h3>${esc(o.altar)}: ${esc(o.name)} <span class="hint">${n} of ${need}${o.need ? ` (any ${o.need} of ${o.items.length})` : ''}${complete ? ' — done' : ''} · reward: ${esc(o.reward)}</span></h3>
        <div class="table-wrap"><table class="data narrow"><thead><tr><th>Offered</th><th class="left">Item</th><th>Qty</th><th>Quality</th><th title="Expected items at this quality or better that your My farm plan harvests in a year">This plan</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
    }).join('');
  }

  function bindOfferings() {
    $('#offerList').addEventListener('change', (e) => {
      const key = e.target.dataset.offer;
      if (!key) return;
      const done = new Set(state.offerings.done);
      if (e.target.checked) done.add(key); else done.delete(key);
      state.offerings.done = [...done];
      persist();
      renderOfferings();
    });
  }

  function renderGiants() {
    const g = D.GIANT_CROPS;
    const avg = (g.min + g.max) / 2;
    $('#giantTable tbody').innerHTML = g.ids.map((id) => D.CROPS_BY_ID[id]).filter(Boolean).map((c) => {
      const giant = avg * c.sell;
      const normal = 9 * C.expectedPrice(c.sell, state.settings.seedUpgrade, 'none', state.settings.qualitySkill);
      return `<tr><td>${procLink(c)}</td><td>${c.seasons.map(cap).join(', ')}</td><td>${money(giant)}g</td><td>${money(normal)}g</td><td class="${signClass(giant - normal)}">${giant >= normal ? '+' : ''}${money(giant - normal)}g</td></tr>`;
    }).join('');
  }

  // ---------- Field layout ----------

  const LAYOUT_KEY = `${KEY_PREFIX}.layout`;
  // The farm outline follows the Steam guide's hoe count (86 wide). Its heights (41 left, 59 total,
  // 30 right) fix the bands at 29/12/18 rows, so its widths give 4,212 tiles (+1 odd corner tile).
  // Its stated total of 4,293 doesn't match its own measurements, so treat it as an upper estimate.
  // Marks sit just outside the field: [x, y, w, h] in tiles, measured from the 76-wide community map
  // and shifted 10 columns right (the Steam guide's extra columns are on the left).
  const FARM_WATER = [[2, -1, 11, 1], [68, 18, 1, 4], [6, 41, 11, 1]];
  // Community maps mark the south gate 5 wide (bottom-band columns 39-43 of 51), but in game
  // a 2-wide path centres on it, so it is an even 4; the minimap puts it right of that marker.
  const FARM_GATES = [[39, -1, 5, 1], [-1, 7, 1, 3], [68, 3, 1, 5], [64, 59, 4, 1]];
  const FARM_EXTRA = 10;
  const FARM_W = 76 + FARM_EXTRA;
  const FARM_H = 59;
  const FARM_FRAME = 6;
  let layoutRes = null;
  let layoutAreas = []; // boxes drawn on the farm map: { x, y, w, h, cut }

  function farmBands() {
    const e = FARM_EXTRA;
    return [
      { x: 0, y: 0, w: 68 + e, h: 29 },
      { x: 0, y: 29, w: 76 + e, h: 12 },
      { x: 25 + e, y: 41, w: 51, h: 18 },
    ];
  }

  function farmMarks(list) {
    const e = FARM_EXTRA;
    return list.map(([x, y, w, h]) => ({ x: x < 0 ? x : x + e, y, w, h }));
  }

  function farmBoxParts({ x, y, w, h, cut }) {
    return farmBands().flatMap((b) => {
      const left = Math.max(x, b.x), top = Math.max(y, b.y);
      const width = Math.min(x + w, b.x + b.w) - left;
      const height = Math.min(y + h, b.y + b.h) - top;
      return width > 0 && height > 0 ? [{ x: left, y: top, w: width, h: height, cut }] : [];
    });
  }

  function farmRectangleOrigin(w, h) {
    const bands = farmBands();
    for (const { y } of bands) {
      if (y + h > FARM_H) break;
      const rows = bands.filter((b) => b.y >= y && b.y < y + h);
      const x = Math.max(...rows.map((b) => b.x));
      if (rows.every((b) => x + w <= b.x + b.w)) return { x, y };
    }
    return null;
  }

  function layoutFits(res) {
    return res.groups.length <= GROUP_MAX && res.groups.every((g) => g.cols <= GRID_MAX && g.rows <= GRID_MAX);
  }

  function drawFarmPlan(plan, res, preview) {
    const { x, y } = preview || res;
    const { width, height, groups, scarecrows } = res;
    const rectangle = preview ? `<rect class="lay-farm-area" x="${x}" y="${y}" width="${width}" height="${height}"/>` : '';
    plan.innerHTML = rectangle + groups.map((g, i) => {
      const r = CILayout.RADIUS[g.type], d = 2 * r + 1;
      const blocks = g.ys.map((top, row) => g.xs.map((left, col) =>
        `<rect class="coverage${(row + col) % 2 ? ' alt' : ''}" x="${x + left}" y="${y + top}" width="${d}" height="${d}"/>`).join('')).join('');
      const sprinklers = g.ys.map((top, row) => g.xs.map((left, col) => {
        const cx = x + left + r + .5, cy = y + top + r + .5;
        return row === 0 && col === 0
          ? `<circle class="sp badge" cx="${cx}" cy="${cy}" r=".78"/><text x="${cx}" y="${cy}">${i + 1}</text>`
          : `<rect class="sp" x="${cx - .36}" y="${cy - .36}" width=".72" height=".72" rx=".12"/>`;
      }).join('')).join('');
      return `<g class="t${g.type}">${blocks}${sprinklers}</g>`;
    }).join('') + scarecrows.map(([sx, sy]) =>
      `<circle class="sc" cx="${x + sx + .5}" cy="${y + sy + .5}" r=".4"/>`).join('');
  }

  function renderLayout() {
    if (!$('#tab-layout').classList.contains('active')) return;
    const out = $('#layResult');
    const plan = $('#layFarmPlan');
    const planLegend = $('#layFarmPlanLegend');
    plan.replaceChildren();
    planLegend.hidden = true;
    const W = clampInt($('#layW').value, 3, 120, 40);
    const H = clampInt($('#layH').value, 3, 120, 31);
    const types = [...document.querySelectorAll('#layTypes input:checked')].map((i) => i.value);
    const scare = Number($('#layScare').value);
    const need = minSprinklers(1);
    $('#layMin').placeholder = need == null ? '' : String(need);
    const min = $('#layMin').value === '' ? need || 0 : clampInt($('#layMin').value, 0, 999, 0);
    const groupLimit = $('#layMaxGroups');
    const maxGroups = groupLimit.value === '' ? undefined : groupLimit.valueAsNumber;
    layoutRes = null;
    if (!groupLimit.validity.valid || (maxGroups !== undefined && !Number.isSafeInteger(maxGroups))) {
      out.innerHTML = '<div class="plan-notes"><p>Enter a positive whole number for Max. groups, or leave it blank for no limit.</p></div>';
      return;
    }
    if (!types.length) { out.innerHTML = '<div class="plan-notes"><p>Pick at least one sprinkler type.</p></div>'; return; }
    const boxes = layoutAreas.flatMap(farmBoxParts);
    const shaped = boxes.length > 0;
    const solveWithLimit = (limit) => {
      const options = { types, scarecrow: scare, minSprinklers: min, maxGroups: limit };
      return shaped ? CILayout.solveArea(boxes, options) : CILayout.solve(W, H, options);
    };
    const baseline = solveWithLimit(maxGroups);
    if (!baseline) {
      out.innerHTML = `<div class="plan-notes"><p>No layout found for ${shaped ? 'the selected area' : `a ${W}&times;${H} field`} with these settings. Try a bigger ${shaped ? 'area' : 'field'}, a bigger scarecrow or smaller sprinklers${maxGroups === undefined ? '' : ', or raise the group limit'}.</p></div>`;
      return;
    }
    const preferFewer = $('#layPreferFewer').checked;
    const res = preferFewer ? CILayout.preferFewerGroups(baseline, solveWithLimit) : baseline;
    layoutRes = res;
    const preview = shaped ? null : farmRectangleOrigin(W, H);
    if (shaped || preview) {
      drawFarmPlan(plan, res, preview);
      $('#layFarmPreviewLabel').hidden = shaped;
      planLegend.hidden = false;
    }
    const fieldTiles = shaped ? res.area : W * H;
    const notes = [];
    if (!shaped && !preview) notes.push('This rectangle does not fit on the current farm outline, so it cannot be drawn on the map.');
    if (preferFewer && res !== baseline) {
      notes.push(`Reduced groups from ${baseline.groups.length} to ${res.groups.length}, keeping ${(100 * res.tiles / baseline.tiles).toFixed(1)}% of the usual plan's crop tiles.`);
    }
    const typedMin = $('#layMin').value !== '';
    if (typedMin && need != null && min !== need) {
      notes.push(`Min. sprinklers is set to ${min}; auto-plan needs ${need} to grow every crop with your current settings. Clear the box to use ${need}.`);
    }
    if (!res.enough) {
      notes.push(typedMin
        ? `This layout has ${res.sprinklers} sprinklers, fewer than the ${min} you entered in Min. sprinklers; try a bigger field${maxGroups === undefined ? '' : ' or a higher group limit'}.`
        : `This layout has ${res.sprinklers} sprinklers, but ${min} are needed to grow every crop type. Some crops will be left out; try a bigger field${maxGroups === undefined ? '' : ' or a higher group limit'}.`);
    }
    const fits = layoutFits(res);
    if (!fits) notes.push(`My farm holds up to ${GROUP_MAX} groups of at most ${GRID_MAX}&times;${GRID_MAX}, so this layout can't be copied there.`);
    const byType = {};
    for (const g of res.groups) byType[g.type] = (byType[g.type] || 0) + g.cols * g.rows;
    const typeText = Object.entries(byType).map(([t, n]) => `${n} &times; Sprinkler ${t}`).join(', ');
    const groups = res.groups.map((g) => `<li>Sprinkler ${g.type}: ${g.cols} &times; ${g.rows}</li>`).join('');
    out.innerHTML = `
      <p><strong>${res.tiles.toLocaleString()}</strong> crop tiles of ${fieldTiles.toLocaleString()} &middot; ${res.sprinklers} sprinklers (${typeText}) &middot; ${res.scarecrows.length} scarecrows${shaped && res.pieces > 1 ? ` &middot; area split into ${res.pieces} rectangles` : ''}</p>
      ${notes.length ? `<div class="plan-notes">${notes.map((n) => `<p>${n}</p>`).join('')}</div>` : ''}
      <ol class="lay-groups">${groups}</ol>
      <p><button id="btnLayApply" type="button"${fits ? '' : ' disabled'} title="Replace the sprinkler groups on My farm with these (columns &times; rows)">Use these groups on My farm</button></p>`;
  }

  function bindLayout() {
    const ids = ['layW', 'layH', 'layScare', 'layMin', 'layMaxGroups'];
    const map = $('#layFarmMap');
    const drawButton = $('#layDraw');
    const selection = $('#layFarmSelection');
    const status = $('#layFarmStatus');
    const clear = $('#layFarmClear');
    const undo = $('#layFarmUndo');
    const areaLayer = $('#layFarmArea');
    const width = $('#layW');
    const height = $('#layH');
    let drag = null;

    function drawFarm() {
      const W = FARM_W;
      const mapWidth = W + 2 * FARM_FRAME, mapHeight = FARM_H + 2 * FARM_FRAME;
      const rects = (list, cls) => list.map(({ x, y, w, h }) =>
        `<rect${cls ? ` class="${cls}"` : ''} x="${x}" y="${y}" width="${w}" height="${h}"><title>${cls === 'lay-farm-water' ? 'Water' : cls ? 'Entrance' : ''}</title></rect>`).join('');
      map.setAttribute('viewBox', `${-FARM_FRAME} ${-FARM_FRAME} ${mapWidth} ${mapHeight}`);
      $('#layFarmBands').innerHTML = farmBands().map(({ x, y, w, h }) =>
        `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('');
      $('#layFarmMarks').innerHTML = rects(farmMarks(FARM_WATER), 'lay-farm-water') + rects(farmMarks(FARM_GATES), 'lay-farm-gate');
      $('#layFarmInstructions').textContent = `Drag across the ${W}\u00d759 farm tile map to add boxes, or Shift-drag to cut tiles out. Only farm tiles inside each box count. To preview a rectangle instead, enter Width and Height below. Blue edges are water; brown edges are entrances.`;
    }

    function showArea(box, cut = false) {
      selection.setAttribute('visibility', box ? 'visible' : 'hidden');
      selection.classList.toggle('cut', cut);
      if (box) {
        selection.setAttribute('x', box.x);
        selection.setAttribute('y', box.y);
        selection.setAttribute('width', box.w);
        selection.setAttribute('height', box.h);
      }
    }

    function showSelection(message, resize = false) {
      showArea(null);
      const m = CILayout.areaMask(layoutAreas.flatMap(farmBoxParts));
      let runs = '';
      if (m) {
        if (resize) {
          width.value = m.width;
          height.value = m.height;
        }
        for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width;) {
          if (!m.mask[y * m.width + x]) { x++; continue; }
          const a = x;
          while (x < m.width && m.mask[y * m.width + x]) x++;
          runs += `<rect x="${m.x + a}" y="${m.y + y}" width="${x - a}" height="1"/>`;
        }
      }
      areaLayer.innerHTML = runs;
      clear.disabled = !layoutAreas.length;
      undo.disabled = !layoutAreas.length;
      const cuts = layoutAreas.filter((b) => b.cut).length;
      status.textContent = message || (!m ? 'No area selected.'
        : layoutAreas.length === 1 && m.area === m.width * m.height
          ? `Selected ${m.width} \u00d7 ${m.height} tiles at column ${m.x + 1}, row ${m.y + 1}.`
          : `Selected ${m.area.toLocaleString()} tiles from ${layoutAreas.length - cuts} box${layoutAreas.length - cuts > 1 ? 'es' : ''}${cuts ? ` minus ${cuts} cut${cuts > 1 ? 's' : ''}` : ''}, within ${m.width} \u00d7 ${m.height} tiles.`);
    }

    function saveLayout() {
      const saved = Object.fromEntries(ids.map((id) => [id, $(`#${id}`).value]));
      saved.types = [...document.querySelectorAll('#layTypes input:checked')].map((i) => i.value);
      saved.preferFewer = $('#layPreferFewer').checked;
      saved.areas = layoutAreas;
      try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(saved)); } catch (err) { /* ignore */ }
    }

    try {
      const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
      if (saved) {
        for (const id of ids) if (saved[id] != null) $(`#${id}`).value = saved[id];
        $('#layPreferFewer').checked = saved.preferFewer === true;
        if (Array.isArray(saved.types)) document.querySelectorAll('#layTypes input').forEach((i) => { i.checked = saved.types.includes(i.value); });
        const boxes = Array.isArray(saved.areas) ? saved.areas : saved.area ? [saved.area] : [];
        if (boxes.length && boxes.every((b) => b && [b.x, b.y, b.w, b.h].every(Number.isSafeInteger) && b.w > 0 && b.h > 0)) {
          const m = CILayout.areaMask(boxes.flatMap(farmBoxParts));
          if (m && m.width === width.valueAsNumber && m.height === height.valueAsNumber) {
            layoutAreas = boxes.map(({ x, y, w, h, cut }) => ({ x, y, w, h, cut: !!cut }));
          }
        }
      }
    } catch (e) { /* ignore */ }
    drawFarm();
    showSelection();

    function mapTile(e) {
      const bounds = map.getBoundingClientRect();
      const view = map.viewBox.baseVal;
      const W = FARM_W;
      return {
        x: Math.min(W, Math.max(-1, Math.floor(view.x + view.width * (e.clientX - bounds.left) / bounds.width))),
        y: Math.min(FARM_H, Math.max(-1, Math.floor(view.y + view.height * (e.clientY - bounds.top) / bounds.height))),
      };
    }

    function draggedArea(e) {
      const end = mapTile(e);
      return {
        x: Math.min(drag.start.x, end.x), y: Math.min(drag.start.y, end.y),
        w: Math.abs(drag.start.x - end.x) + 1, h: Math.abs(drag.start.y - end.y) + 1,
      };
    }

    drawButton.addEventListener('click', () => {
      const drawing = drawButton.getAttribute('aria-pressed') === 'true';
      drawButton.setAttribute('aria-pressed', String(!drawing));
    });
    map.addEventListener('pointerdown', (e) => {
      if (drag || e.button !== 0) return;
      if (narrowScreen.matches && drawButton.getAttribute('aria-pressed') !== 'true') return;
      drag = { id: e.pointerId, start: mapTile(e), cut: e.shiftKey };
      map.setPointerCapture(e.pointerId);
      showArea(draggedArea(e), drag.cut);
    });
    map.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      showArea(draggedArea(e), drag.cut);
    });
    map.addEventListener('pointerup', (e) => {
      if (drag?.id !== e.pointerId) return;
      const box = draggedArea(e);
      const cut = drag.cut;
      drag = null;
      if (!farmBoxParts(box).length) {
        showSelection('This box contains no farm tiles. The layout was not changed.');
        return;
      }
      if (cut && !layoutAreas.length) {
        showSelection('Shift-drag cuts tiles out of a selection; draw a box first.');
        return;
      }
      layoutAreas = [...layoutAreas, { ...box, cut }];
      showSelection(undefined, true);
      saveLayout();
      renderLayout();
    });
    map.addEventListener('lostpointercapture', (e) => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      showSelection();
    });
    clear.addEventListener('click', () => {
      layoutAreas = [];
      showSelection();
      saveLayout();
      renderLayout();
    });
    undo.addEventListener('click', () => {
      layoutAreas = layoutAreas.slice(0, -1);
      if (!layoutAreas.some((b) => !b.cut)) layoutAreas = [];
      showSelection(undefined, true);
      saveLayout();
      renderLayout();
    });
    $('#tab-layout').addEventListener('change', (e) => {
      if (!e.target.closest('.field-row')) return;
      if (e.target === width || e.target === height) {
        layoutAreas = [];
        showSelection();
      }
      saveLayout();
      renderLayout();
    });
    $('#layResult').addEventListener('click', (e) => {
      if (!e.target.closest('#btnLayApply') || !layoutRes || !layoutFits(layoutRes)) return;
      state.farm.groups = layoutRes.groups.map((g) => defaultGroup(g.type, g.cols, g.rows));
      syncGrid(state.farm);
      replan();
      persist();
      renderFarm();
      setStatus(`My farm now has ${layoutRes.sprinklers} sprinklers in ${layoutRes.groups.length} group${layoutRes.groups.length > 1 ? 's' : ''} from the field layout`);
    });
  }

  // ---------- Tabs & boot ----------

  function showTab(name) {
    document.querySelectorAll('.tabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === name);
      b.setAttribute('aria-selected', String(b.dataset.tab === name));
    });
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
    try { sessionStorage.setItem(`${KEY_PREFIX}.tab`, name); } catch (e) { /* ignore */ }
    if (name === 'layout') renderLayout();
    if (name === 'process') renderProcess();
  }

  // Settings, loads and imports all change the plan, so the farm is re-planned here.
  function renderData() {
    replan();
    persist();
    renderFarm();
    renderTrees();
    renderGiants();
    renderGreenhouse();
    renderProcess();
    renderLayout();
  }

  function renderAll() {
    renderSettings();
    renderData();
    renderSaves();
  }

  document.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) showTab(b.dataset.tab);
  });

  const responsiveDetails = document.querySelectorAll('.responsive-details');
  function syncResponsiveDetails() {
    responsiveDetails.forEach((d) => { d.open = !narrowScreen.matches; });
  }
  narrowScreen.addEventListener('change', syncResponsiveDetails);
  syncResponsiveDetails();

  bindSettings();
  bindFarm();
  bindFruit();
  bindProcess();
  bindLayout();
  bindSaves();
  bindGreenhouse();
  bindOfferings();
  bindTheme();
  renderReference();
  renderAll();
  let initialTab = 'farm';
  try { initialTab = sessionStorage.getItem(`${KEY_PREFIX}.tab`) || 'farm'; } catch (e) { /* ignore */ }
  if (!document.getElementById(`tab-${initialTab}`)) initialTab = 'farm';
  showTab(initialTab);
  if (!storageOk) setStatus('Browser storage is unavailable here. Use Export/Import file to keep your farms.', true);
  loadShared();
})();
