(function () {
  'use strict';

  const D = window.CIData;
  const C = window.CICalc;

  const APP_ID = 'coral-island-crop-planner';
  const STATE_VERSION = 1;
  const KEY_CURRENT = 'coralIslandPlanner.current';
  const KEY_SAVES = 'coralIslandPlanner.saves';

  const $ = (sel) => document.querySelector(sel);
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

  // Sort keys for the Compare table.
  const SORTERS = {
    name: (x) => x.crop.name,
    rank: (x) => D.RANKS.indexOf(x.crop.rank),
    growth: (x) => x.r.growth,
    regrow: (x) => x.r.regrow,
    harvests: (x) => x.r.harvestDays.length,
    firstHarvest: (x) => (x.r.harvestDays.length ? x.r.harvestDays[0] : Infinity),
    seeds: (x) => x.r.seedsBought,
    cost: (x) => x.r.cost,
    revenue: (x) => x.r.revenue,
    profit: (x) => x.r.profit,
    profitPerDay: (x) => x.r.profitPerDay,
    delta: (x) => x.delta,
  };

  // ---------- State ----------

  function defaultFertilizers() {
    return Object.fromEntries(D.FERTILIZERS.map((f) => [f.id, { cost: f.cost, speed: f.speed }]));
  }

  function defaultState() {
    const s = {
      app: APP_ID,
      version: STATE_VERSION,
      name: 'My plan',
      settings: { rank: 'F', seedUpgrade: 'basic', replant: true, reapplyFertilizer: true, allowFlash: true, qualitySkill: false, farmTiles: 0 },
      compare: { season: 'spring', day: 1, tiles: 1, fertilizer: 'none', showLocked: false, sortKey: 'profitPerDay', sortDir: -1 },
      fertilizers: defaultFertilizers(),
      plantings: [],
      farm: { groups: [defaultGroup()], sprinklers: [], auto: defaultAuto(), start: defaultStart(), shop: defaultShop(), view: 'spring' },
    };
    syncGrid(s.farm);
    return s;
  }

  // goal: layout mode (see GOALS). min: per crop per season expected items for the 'minYield' mode.
  function defaultAuto() {
    return { sfh: true, fertilizer: 'none', goal: 'profit', coverAll: true, min: { any: 0, gold: 0, osmium: 0 } };
  }

  const GOALS = ['profit', 'labor', 'roi', 'minYield', 'even'];
  const MIN_KEYS = ['any', 'gold', 'osmium'];
  const MIN_LABEL = { any: 'items', gold: 'gold or better', osmium: 'osmium' };

  // 'running': the farm has run for years (steady-state year). 'fresh': nothing is in the ground
  // before `season` day `day` (new farm or rebuilt layout), so nothing carries into that season.
  function defaultStart() {
    return { mode: 'running', season: 'spring', day: 1 };
  }

  // computer: Sturdy computer orders arrive within seconds regardless of shop hours.
  function defaultShop() {
    return { computer: false, festivalsClosed: true };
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
          out.push(sp);
        }
      }
    });
    farm.sprinklers = out;
  }

  function defaultSprinkler(type, name) {
    const t = D.SPRINKLERS.find((x) => x.id === type) || D.SPRINKLERS[2];
    return {
      id: newId(), name, type: t.id, tiles: t.tiles, sfh: true, g: '', x: 0, y: 0,
      seasons: Object.fromEntries(D.SEASONS.map((s) => [s, { cropId: '', fertilizer: 'none', fillerId: '' }])),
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
    const rs = raw.seasons || {};
    for (const s of D.SEASONS) {
      const v = rs[s] || {};
      const crop = D.CROPS_BY_ID[v.cropId];
      if (crop && crop.seasons.includes(s)) sp.seasons[s].cropId = v.cropId;
      if (D.FERTILIZERS.some((f) => f.id === v.fertilizer)) sp.seasons[s].fertilizer = v.fertilizer;
      if (D.CROPS_BY_ID[v.fillerId]) sp.seasons[s].fillerId = v.fillerId;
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
    for (const k of ['replant', 'reapplyFertilizer', 'allowFlash', 'qualitySkill']) if (typeof rs[k] === 'boolean') s.settings[k] = rs[k];
    s.settings.farmTiles = clampInt(rs.farmTiles, 0, 100000, 0);

    const rc = raw.compare || {};
    if (D.SEASONS.includes(rc.season)) s.compare.season = rc.season;
    s.compare.day = clampInt(rc.day, 1, D.SEASON_DAYS, 1);
    s.compare.tiles = clampInt(rc.tiles, 1, 100000, 1);
    if (D.FERTILIZERS.some((f) => f.id === rc.fertilizer)) s.compare.fertilizer = rc.fertilizer;
    if (typeof rc.showLocked === 'boolean') s.compare.showLocked = rc.showLocked;
    if (typeof rc.sortKey === 'string' && SORTERS[rc.sortKey]) s.compare.sortKey = rc.sortKey;
    if (rc.sortDir === 1 || rc.sortDir === -1) s.compare.sortDir = rc.sortDir;

    const rf = raw.fertilizers || {};
    for (const f of D.FERTILIZERS) {
      const v = rf[f.id];
      if (!v || f.id === 'none') continue;
      if (Number.isFinite(v.cost) && v.cost >= 0) s.fertilizers[f.id].cost = v.cost;
      if (f.kind === 'speed' && Number.isFinite(v.speed) && v.speed >= 0 && v.speed < 1) s.fertilizers[f.id].speed = v.speed;
    }

    if (Array.isArray(raw.plantings)) {
      s.plantings = raw.plantings
        .filter((p) => p && D.CROPS_BY_ID[p.cropId] && D.SEASONS.includes(p.season))
        .map((p) => ({
          id: typeof p.id === 'string' ? p.id : newId(),
          season: p.season,
          day: clampInt(p.day, 1, D.SEASON_DAYS, 1),
          cropId: p.cropId,
          tiles: clampInt(p.tiles, 1, 100000, 1),
          fertilizer: D.FERTILIZERS.some((f) => f.id === p.fertilizer) ? p.fertilizer : 'none',
        }));
    }
    const rfarm = raw.farm || {};
    const ra = rfarm.auto || {};
    if (typeof ra.sfh === 'boolean') s.farm.auto.sfh = ra.sfh;
    if (typeof ra.coverAll === 'boolean') s.farm.auto.coverAll = ra.coverAll;
    if (ra.fertilizer === 'best' || D.FERTILIZERS.some((f) => f.id === ra.fertilizer)) s.farm.auto.fertilizer = ra.fertilizer;
    if (GOALS.includes(ra.goal)) s.farm.auto.goal = ra.goal;
    for (const k of MIN_KEYS) s.farm.auto.min[k] = clampInt((ra.min || {})[k], 0, 100000, 0);
    if (MAP_VIEWS.includes(rfarm.view)) s.farm.view = rfarm.view;
    const rst = rfarm.start || {};
    if (rst.mode === 'running' || rst.mode === 'fresh') s.farm.start.mode = rst.mode;
    if (D.SEASONS.includes(rst.season)) s.farm.start.season = rst.season;
    s.farm.start.day = clampInt(rst.day, 1, D.SEASON_DAYS, 1);
    const rshop = rfarm.shop || {};
    for (const k of ['computer', 'festivalsClosed']) if (typeof rshop[k] === 'boolean') s.farm.shop[k] = rshop[k];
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
    enforceFlash(s);
    return s;
  }

  // Flash only gives a random chance to speed up each growth stage, so an SFH load (fixed seed counts)
  // can't be planned with it: Flash is never used on SFH sprinklers, nor anywhere when it's not allowed.
  // A tile holds one fertilizer, so Flash and quality fertilizer can't be combined.
  const isFlash = (id) => (D.FERTILIZERS.find((f) => f.id === id) || {}).kind === 'speed';
  const fertAllowed = (id, sfh, settings = state.settings) => !isFlash(id) || (settings.allowFlash && !sfh);
  function enforceFlash(s = state) {
    const fix = (id, sfh) => (fertAllowed(id, sfh, s.settings) ? id : 'none');
    for (const sp of s.farm.sprinklers) for (const season of D.SEASONS) sp.seasons[season].fertilizer = fix(sp.seasons[season].fertilizer, sp.sfh);
    s.farm.auto.fertilizer = fix(s.farm.auto.fertilizer, s.farm.auto.sfh);
    s.compare.fertilizer = fix(s.compare.fertilizer, false);
    for (const p of s.plantings) p.fertilizer = fix(p.fertilizer, false);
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
  const persist = () => writeJson(KEY_CURRENT, state);

  let statusTimer;
  function setStatus(msg, sticky) {
    const el = $('#status');
    el.textContent = msg;
    clearTimeout(statusTimer);
    if (!sticky) statusTimer = setTimeout(() => { el.textContent = ''; }, 3500);
  }

  // ---------- Helpers ----------

  let state = normalizeState(readJson(KEY_CURRENT, null));

  function fertilizer(id) {
    const base = D.FERTILIZERS.find((f) => f.id === id) || D.FERTILIZERS[0];
    const over = state.fertilizers[base.id] || {};
    return { id: base.id, name: base.name, kind: base.kind, cost: over.cost ?? base.cost, speed: over.speed ?? base.speed };
  }

  function simulate(crop, season, day, tiles, fertId) {
    return C.simulate(crop, {
      season, day, tiles,
      fertilizer: fertilizer(fertId),
      seedUpgrade: state.settings.seedUpgrade,
      replant: state.settings.replant,
      reapplyFertilizer: state.settings.reapplyFertilizer,
      qualitySkill: state.settings.qualitySkill,
    });
  }

  const options = (items, selected) => items.map(([v, label]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const seasonOptions = (sel) => options(D.SEASONS.map((s) => [s, cap(s)]), sel);
  const fertOptions = (sel, sfh = false, best = false) => options(
    (best ? [['best', 'Best (compare all)']] : []).concat(D.FERTILIZERS.filter((f) => fertAllowed(f.id, sfh)).map((f) => [f.id, f.name])),
    sel,
  );
  const cropOptions = (season, sel) => options(
    D.CROPS.filter((c) => c.seasons.includes(season)).map((c) => [c.id, c.name + (C.rankAllows(c.rank, state.settings.rank) ? '' : ` (rank ${c.rank})`)]),
    sel,
  );
  const harvestText = (r) => {
    if (!r.harvests.length) return '';
    const parts = [];
    let cur = null;
    for (const h of r.harvests) {
      if (!cur || cur.season !== h.season) parts.push(cur = { season: h.season, days: [] });
      cur.days.push(h.day);
    }
    return parts.map((p) => `${SEASON_ABBR[p.season]} ${p.days.join(', ')}`).join(' · ');
  };
  const signClass = (n) => (n < 0 ? 'neg' : n > 0 ? 'pos' : '');

  // ---------- Settings ----------

  function renderSettings() {
    $('#planName').value = state.name;
    $('#setRank').innerHTML = options(D.RANKS.map((r) => [r, r]), state.settings.rank);
    $('#setSeedUpgrade').innerHTML = options(D.SEED_UPGRADES.map((u) => [u.id, u.name]), state.settings.seedUpgrade);
    $('#setReplant').checked = state.settings.replant;
    $('#setReapply').checked = state.settings.reapplyFertilizer;
    $('#setAllowFlash').checked = state.settings.allowFlash;
    $('#setQualitySkill').checked = state.settings.qualitySkill;
    $('#setFarmTiles').value = state.settings.farmTiles;
  }

  function bindSettings() {
    const on = (sel, fn) => $(sel).addEventListener('change', (e) => { fn(e.target); persist(); renderData(); });
    on('#setRank', (t) => { state.settings.rank = t.value; });
    on('#setSeedUpgrade', (t) => { state.settings.seedUpgrade = t.value; });
    on('#setReplant', (t) => { state.settings.replant = t.checked; });
    on('#setReapply', (t) => { state.settings.reapplyFertilizer = t.checked; });
    on('#setAllowFlash', (t) => { state.settings.allowFlash = t.checked; enforceFlash(); });
    on('#setQualitySkill', (t) => { state.settings.qualitySkill = t.checked; });
    on('#setFarmTiles', (t) => { state.settings.farmTiles = clampInt(t.value, 0, 100000, 0); t.value = state.settings.farmTiles; });
    $('#planName').addEventListener('change', (e) => { state.name = e.target.value.trim().slice(0, 60) || 'My plan'; e.target.value = state.name; persist(); });
  }

  // ---------- Compare ----------

  function renderCompare() {
    const c = state.compare;
    $('#cmpSeason').innerHTML = seasonOptions(c.season);
    $('#cmpDay').value = c.day;
    $('#cmpTiles').value = c.tiles;
    $('#cmpFert').innerHTML = fertOptions(c.fertilizer);
    $('#cmpShowLocked').checked = c.showLocked;

    const rows = D.CROPS.filter((crop) => crop.seasons.includes(c.season)).map((crop) => {
      const r = simulate(crop, c.season, c.day, c.tiles, c.fertilizer);
      const base = c.fertilizer === 'none' ? r : simulate(crop, c.season, c.day, c.tiles, 'none');
      return { crop, r, delta: r.profit - base.profit, locked: !C.rankAllows(crop.rank, state.settings.rank) };
    }).filter((x) => c.showLocked || !x.locked);

    const key = SORTERS[c.sortKey] ? c.sortKey : 'profitPerDay';
    const get = SORTERS[key];
    rows.sort((a, b) => {
      const va = get(a), vb = get(b);
      const cmp = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return cmp * c.sortDir || a.crop.name.localeCompare(b.crop.name);
    });

    document.querySelectorAll('#compareTable th[data-sort]').forEach((th) => {
      th.classList.toggle('sorted-asc', th.dataset.sort === key && c.sortDir === 1);
      th.classList.toggle('sorted-desc', th.dataset.sort === key && c.sortDir === -1);
    });

    $('#compareTable tbody').innerHTML = rows.map(({ crop, r, delta, locked }) => {
      const multi = crop.seasons.length > 1 ? `<span class="badge" title="Grows in ${crop.seasons.map(cap).join(' and ')}">${crop.seasons.map((s) => SEASON_ABBR[s]).join('+')}</span>` : '';
      const none = !r.harvestDays.length;
      return `<tr class="${locked ? 'locked' : ''}">
        <td>${esc(crop.name)} <span class="badge">${esc(crop.type)}</span>${multi}${none ? '<span class="badge warn">won\'t mature</span>' : ''}</td>
        <td>${crop.rank}</td>
        <td>${r.growth}</td>
        <td>${r.regrow || '—'}</td>
        <td>${r.harvestDays.length}</td>
        <td>${none ? '—' : `${SEASON_ABBR[r.harvests[0].season]} ${r.harvests[0].day}`}</td>
        <td>${r.seedsBought}</td>
        <td>${money(r.cost)}</td>
        <td>${money(r.revenue)}</td>
        <td class="${signClass(r.profit)}">${money(r.profit)}</td>
        <td class="${signClass(r.profitPerDay)}">${r.profitPerDay.toFixed(2)}</td>
        <td class="${signClass(delta)}">${c.fertilizer === 'none' ? '—' : (delta > 0 ? '+' : '') + money(delta)}</td>
        <td><button type="button" class="small" data-add="${crop.id}" title="Add to My plan">+ Plan</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="13">No crops available. Try another season or tick "Show crops above my rank".</td></tr>';
  }

  function bindCompare() {
    const on = (sel, fn) => $(sel).addEventListener('change', (e) => { fn(e.target); persist(); renderCompare(); });
    on('#cmpSeason', (t) => { state.compare.season = t.value; });
    on('#cmpDay', (t) => { state.compare.day = clampInt(t.value, 1, D.SEASON_DAYS, 1); });
    on('#cmpTiles', (t) => { state.compare.tiles = clampInt(t.value, 1, 100000, 1); });
    on('#cmpFert', (t) => { state.compare.fertilizer = t.value; });
    on('#cmpShowLocked', (t) => { state.compare.showLocked = t.checked; });

    $('#compareTable thead').addEventListener('click', (e) => {
      const th = e.target.closest('th[data-sort]');
      if (!th) return;
      const k = th.dataset.sort;
      if (state.compare.sortKey === k) state.compare.sortDir *= -1;
      else { state.compare.sortKey = k; state.compare.sortDir = k === 'name' || k === 'rank' ? 1 : -1; }
      persist();
      renderCompare();
    });

    $('#compareTable tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-add]');
      if (!btn) return;
      const c = state.compare;
      state.plantings.push({ id: newId(), season: c.season, day: c.day, cropId: btn.dataset.add, tiles: c.tiles, fertilizer: c.fertilizer });
      persist();
      renderPlan();
      setStatus(`Added ${D.CROPS_BY_ID[btn.dataset.add].name} to plan`);
    });
  }

  // ---------- Farm (sprinklers) ----------

  const allowedCrops = () => D.CROPS.filter((c) => C.rankAllows(c.rank, state.settings.rank));

  // Auto SFH replants and fertilizes every fresh seed, so those are always on for SFH sprinklers.
  function farmOpts(sp, fertId) {
    return {
      tiles: sp.tiles,
      fertilizer: fertilizer(fertId),
      seedUpgrade: state.settings.seedUpgrade,
      replant: sp.sfh || state.settings.replant,
      reapplyFertilizer: sp.sfh || state.settings.reapplyFertilizer,
      qualitySkill: !sp.sfh && state.settings.qualitySkill,
      noWrap: true,
    };
  }

  // Fresh starts: seasons before the start are not planned and the start season begins on the start day.
  const freshStart = () => state.farm.start.mode === 'fresh';
  const isActive = (season) => !freshStart() || D.SEASONS.indexOf(season) >= D.SEASONS.indexOf(state.farm.start.season);
  const firstDay = (season) => (freshStart() && season === state.farm.start.season ? state.farm.start.day : 1);
  const startLabel = () => `${cap(state.farm.start.season)} day ${state.farm.start.day}`;

  // Scores a crop started on the first day of `season`. Visits = days you must act: one SFH load per crop
  // (finisher seeds go in at the same time), or every plant/harvest day when tending by hand.
  function candidate(crop, season, opts, sfh) {
    const r = C.simulate(crop, Object.assign({ season, day: firstDay(season) }, opts));
    if (!r.harvestDays.length) return null;
    const filler = C.fillerOptions(r, allowedCrops(), opts)[0] || null;
    const gold = r.profit + (filler ? filler.r.profit : 0);
    const acts = (x) => new Set(x.plantDays.concat(x.harvestDays)).size;
    const visits = sfh ? 1 : acts(r) + (filler ? acts(filler.r) : 0);
    const cost = r.cost + (filler ? filler.r.cost : 0);
    const goal = state.farm.auto.goal;
    const score = goal === 'labor' ? gold / visits : goal === 'roi' ? gold / Math.max(1, cost) : gold / r.seasons.length;
    return { crop, r, filler, gold, visits, score };
  }

  // Expected produce per tile of a run in one season: [items, gold or better, osmium].
  function produce(r, season) {
    r.produce = r.produce || {};
    if (!r.produce[season]) {
      const n = r.harvests.filter((h) => h.season === season).length;
      const o = r.qualityOdds || [0, 0, 0, 0, 0];
      r.produce[season] = [n, (n * (o[3] + o[4])) / 100, (n * o[4]) / 100];
    }
    return r.produce[season];
  }

  // Produce of a crop pick (main crop and its finisher) in one season, per tile.
  const pickProduce = (p, season) => [[p.crop.id, produce(p.r, season)]].concat(p.filler ? [[p.filler.crop.id, produce(p.filler.r, season)]] : []);

  // Candidates for a season, best first; each carries the fertilizer it was scored with (`fert`).
  // fertId 'best' scores every allowed fertilizer per crop (quality vs Flash: profit already includes the
  // fertilizer cost, the quality odds and the extra harvests from faster growth) and keeps the best.
  // With minimums (`mins`, minimum yields mode), fertilizers that can reach every wanted minimum
  // (e.g. osmium needs quality fertilizer with low seed upgrades) are preferred.
  function candidates(sp, season, fertId, mins = []) {
    const ferts = fertId === 'best' ? D.FERTILIZERS.filter((f) => fertAllowed(f.id, sp.sfh)).map((f) => f.id) : [fertId];
    const reaches = (x) => mins.every((m, i) => !m || produce(x.r, season)[i] > 0);
    return allowedCrops()
      .filter((c) => c.seasons.includes(season))
      .map((c) => {
        const vs = ferts.map((f) => {
          const x = candidate(c, season, farmOpts(sp, f), sp.sfh);
          if (x) x.fert = f;
          return x;
        }).filter(Boolean);
        const ok = vs.filter(reaches);
        const pool = ok.length ? ok : vs;
        const pick = pool.sort((a, b) => b.score - a.score)[0];
        // Fallback for a sprinkler that can't take Flash (an SFH sprinkler on a mostly manual farm).
        if (pick) pick.altFert = (pool.find((x) => !isFlash(x.fert)) || { fert: 'none' }).fert;
        return pick;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
  }

  function bestFor(sp, season, fertId) {
    return candidates(sp, season, fertId)[0] || null;
  }

  // Fills crops into the grid, one season at a time. Picks are made first, then sorted weakest first
  // onto the free sprinklers (smallest first, then from the far corner backwards), so the best crop
  // forms one block from A1.
  // - Grow every crop: each crop not already growing gets one sprinkler.
  // - Most gold with minimum yields: each crop gets sprinklers until its expected produce this season
  //   (including crops carried over) reaches the minimums.
  // - Even produce: every free sprinkler goes to the crop with the fewest expected items so far.
  // - Otherwise the rest get the best crop. Multi-season crops block later seasons, so when crops are
  //   required, the fill crop is the best one whose carry-over still leaves room for later seasons.
  // Returns per season: skipped (crops with no sprinkler) and short ({ name, what, never }) when a
  // minimum is not reached; never = no sprinkler count can reach it (e.g. no osmium odds).
  function autoPlan(sps = state.farm.sprinklers) {
    const a = state.farm.auto;
    const mode = a.goal;
    const mins = MIN_KEYS.map((k) => (mode === 'minYield' ? a.min[k] : 0));
    const wantMin = mins.some(Boolean);
    const cover = a.coverAll || mode === 'even';
    for (const sp of sps) for (const s of D.SEASONS) Object.assign(sp.seasons[s], { cropId: '', fillerId: '' });
    const order = new Map(sps.map((sp, i) => [sp.id, i]));
    const avgTiles = sps.reduce((t, sp) => t + sp.tiles, 0) / Math.max(1, sps.length);
    const busy = new Map(); // sprinkler id -> { seasons, cropId, pick } for carried crops
    const skipped = {};
    const short = {};
    const candsBy = {};
    for (const season of D.SEASONS) candsBy[season] = isActive(season) ? candidates({ tiles: 1, sfh: a.sfh }, season, a.fertilizer, mins) : [];
    // Sprinklers a crop needs in a season when nothing of it is growing yet.
    const needOf = (c, s, tiles) => {
      let k = cover ? 1 : 0;
      const per = produce(c.r, s);
      mins.forEach((m, i) => { if (m && per[i]) k = Math.max(k, Math.ceil(m / (per[i] * tiles))); });
      return k;
    };
    for (const season of D.SEASONS) {
      skipped[season] = [];
      short[season] = [];
      if (!isActive(season)) continue;
      const carried = sps.filter((sp) => busy.has(sp.id) && busy.get(sp.id).seasons.includes(season));
      const growing = new Set(carried.map((sp) => busy.get(sp.id).cropId));
      const free = sps.filter((sp) => !carried.includes(sp)).sort((p, q) => p.tiles - q.tiles || order.get(q.id) - order.get(p.id));
      const cands = candsBy[season];
      free.forEach((sp) => busy.delete(sp.id));
      if (!cands.length || !free.length) continue;

      const have = new Map(); // crop id -> expected produce this season
      const addYield = (p, tiles) => {
        for (const [id, v] of pickProduce(p, season)) {
          const h = have.get(id) || [0, 0, 0];
          have.set(id, h.map((x, i) => x + v[i] * tiles));
        }
      };
      for (const sp of carried) addYield(busy.get(sp.id).pick, sp.tiles);
      const lacking = (x) => {
        const h = have.get(x.crop.id) || [0, 0, 0];
        const per = produce(x.r, season);
        return mins.some((m, i) => m > h[i] + 1e-9 && per[i] > 0);
      };

      // Sprinklers and crops already committed to each later season.
      const later = D.SEASONS.slice(D.SEASONS.indexOf(season) + 1).filter(isActive);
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
      const take = (x) => { picks.push(x); addYield(x, estTiles); commit(x.r.seasons.slice(1), x.crop.id); };

      let must = cover ? cands.filter((x) => !growing.has(x.crop.id)) : [];
      if (must.length > free.length) {
        skipped[season] = must.slice(free.length).map((x) => x.crop.name);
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
      while (picks.length < free.length) {
        take(!cover && !wantMin ? cands[0] : cands.find(fits) || cands.find((c) => c.r.seasons.length === 1) || cands[0]);
      }

      picks.sort((x, y) => x.score - y.score);
      have.clear();
      for (const sp of carried) addYield(busy.get(sp.id).pick, sp.tiles);
      free.forEach((sp, i) => {
        const p = picks[i];
        const cfg = sp.seasons[season];
        cfg.cropId = p.crop.id;
        cfg.fertilizer = fertAllowed(p.fert, sp.sfh) ? p.fert : p.altFert;
        cfg.fillerId = p.filler ? p.filler.crop.id : '';
        busy.set(sp.id, { seasons: p.r.seasons.slice(1), cropId: p.crop.id, pick: p });
        addYield(p, sp.tiles);
      });
      if (wantMin) {
        for (const x of cands) {
          const h = have.get(x.crop.id) || [0, 0, 0];
          const per = produce(x.r, season);
          MIN_KEYS.forEach((k, i) => {
            if (mins[i] > h[i] + 1e-9) short[season].push({ name: x.crop.name, what: MIN_LABEL[k], never: !per[i] });
          });
        }
      }
    }
    return { skipped, short };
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

  // One row per season: 'start' (crop planted this season), 'cont' (multi-season crop carried
  // over), 'empty', or 'before' (ahead of a fresh start). Profit is split by the season it happens in.
  function computeSprinkler(sp) {
    const rows = [];
    let carry = null;
    for (const season of D.SEASONS) {
      if (!isActive(season)) {
        rows.push({ season, kind: 'before', profit: 0 });
        continue;
      }
      if (carry && carry.r.seasons.includes(season)) {
        rows.push(Object.assign({ season, kind: 'cont' }, sliceRow(sp, carry, season)));
        continue;
      }
      carry = null;
      const cfg = sp.seasons[season];
      const crop = D.CROPS_BY_ID[cfg.cropId];
      if (!crop || !crop.seasons.includes(season)) {
        rows.push({ season, kind: 'empty', profit: 0 });
        continue;
      }
      const opts = farmOpts(sp, cfg.fertilizer);
      carry = { start: season, cfg, opts, r: C.simulate(crop, Object.assign({ season, day: firstDay(season) }, opts)) };
      rows.push(Object.assign({ season, kind: 'start' }, sliceRow(sp, carry, season)));
    }
    for (const row of rows) {
      row.setup = row.kind === 'start' ? setupCost(sp, row, rows) : 0;
      if (row.kind === 'start') Object.assign(row, firstPlanting(sp, row, rows));
    }
    return rows;
  }

  // Cheapest way to get started: seeds and fertilizer for the first planting only. The rest (replants,
  // finisher) can be bought before it is needed; nextBuy is the earliest such day in the same season.
  function firstPlanting(sp, row, rows) {
    const { r } = row.carry;
    if (!r.plantDays.length) return { minSetup: 0, nextBuy: null };
    const fert = r.fertilizer.kind !== 'none' ? r.fertilizer.cost : 0;
    const days = [];
    if (r.plantDays.length > 1) days.push(C.toSeasonDay(r.seasons, r.plantDays[1]));
    const last = rows.find((x) => x.carry === row.carry && x.isLast);
    const f = last && last.filler;
    if (f && f.r.plantDays.length) days.push(C.toSeasonDay(f.r.seasons, f.r.plantDays[0]));
    const same = days.filter((d) => d.season === row.season).map((d) => d.day);
    return { minSetup: (r.crop.seed + fert) * sp.tiles, nextBuy: same.length ? Math.min(...same) : null };
  }

  function sliceRow(sp, carry, season) {
    const { r, cfg, opts } = carry;
    const part = C.seasonBreakdown(r)[season];
    const isLast = r.seasons[r.seasons.length - 1] === season;
    const fillers = isLast ? C.fillerOptions(r, allowedCrops(), opts) : [];
    const free = isLast ? C.freeDay(r) : null;
    const filler = fillers.find((f) => f.crop.id === cfg.fillerId) || null;
    const days = r.harvests.filter((h) => h.season === season).map((h) => h.day);
    return {
      carry, r, part, fillers, filler, isLast, free: free == null ? null : C.toSeasonDay(r.seasons, free).day,
      days, fillerDays: filler ? filler.r.harvests.map((h) => h.day) : [],
      profit: part.profit * sp.tiles + (filler ? filler.r.profit : 0),
      cost: part.cost * sp.tiles + (filler ? filler.r.cost : 0),
    };
  }

  // Gold spent on the crop's first day. An SFH is loaded with everything for the crop's life plus its
  // finisher; by hand you only buy the first planting then.
  function setupCost(sp, row, rows) {
    const { r } = row.carry;
    if (!r.plantDays.length) return 0;
    if (sp.sfh) {
      const last = rows.find((x) => x.carry === row.carry && x.isLast);
      return r.cost + (last && last.filler ? last.filler.r.cost : 0);
    }
    const fert = r.fertilizer.kind !== 'none' ? r.fertilizer.cost : 0;
    return (r.crop.seed + fert) * sp.tiles;
  }

  // SFH slot contents, left to right. The SFH uses the leftmost seeds first, so the main crop's exact
  // seed count goes first and the finisher next; it switches when the main seeds run out.
  function slotList(sp, row, rows) {
    const { r, cfg } = row.carry;
    const last = rows.find((x) => x.carry === row.carry && x.isLast);
    const f = last && last.filler;
    const slots = [`${r.seedsBought * sp.tiles} ${r.crop.name} seeds`];
    if (f) slots.push(`${f.r.seedsBought * sp.tiles} ${f.crop.name} seeds`);
    const ferts = (r.fertilizerUsed + (f ? f.r.fertilizerUsed : 0)) * sp.tiles;
    if (ferts) slots.push(`${ferts} ${fertilizer(cfg.fertilizer).name}`);
    return slots;
  }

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
      return allowedCrops().some((c) => c.seasons.includes(row.season)) ? '' : '<span class="hint">No crops for this season at your town rank</span>';
    }
    if (!row.r.harvestDays.length) return '';
    if (!row.isLast) return '<span class="hint">Keeps growing into next season</span>';
    if (row.free == null) return '<span class="hint">Uses the whole season</span>';
    const cfgSeason = row.carry.start;
    const best = row.fillers[0];
    const sel = row.filler ? row.filler.crop.id : '';
    const opts = [['', `None (empty from day ${row.free})`]].concat(
      row.fillers.map((f, i) => [f.crop.id, `${f.crop.name}: +${money(f.r.profit)}${i === 0 ? ' (best)' : ''}`]),
    );
    let tip = '';
    if (row.filler) {
      const f = row.filler;
      const how = sp.sfh
        ? `Slot 1 holds exactly ${row.carry.r.seedsBought * sp.tiles} ${esc(row.r.crop.name)} seeds and slot 2 holds ${f.r.seedsBought * sp.tiles} ${esc(f.crop.name)} seeds. When slot 1 runs out on day ${row.free}, the SFH switches to ${esc(f.crop.name)} by itself.`
        : `Plant ${f.r.seedsBought * sp.tiles} ${esc(f.crop.name)} seeds on day ${row.free}.`;
      tip = `<div class="hint">${how} Harvest: day ${row.fillerDays.join(', ')}</div>`;
    } else if (best) {
      tip = `<div class="hint">💡 Try ${esc(best.crop.name)} for days ${row.free}–28 (+${money(best.r.profit)})</div>`;
    } else {
      tip = `<div class="hint">Nothing matures in ${D.SEASON_DAYS - row.free} days</div>`;
    }
    return `<select data-sp-field="fillerId" data-season="${cfgSeason}" ${row.fillers.length ? '' : 'disabled'}>${options(opts, sel)}</select>${tip}`;
  }

  // Season-by-season to-do list built from the sprinkler rows: what to keep, what to load on day 1,
  // mid-season switches, what carries into the next season, and crops not grown anywhere.
  let guideOpen = true;
  function renderGuide(all) {
    if (!all.length) return '';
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
    const cards = D.SEASONS.map((season, si) => {
      if (!isActive(season)) {
        return `<div class="guide-season before"><h4>${cap(season)}</h4><ul><li class="hint">Before your fresh start (${startLabel()}). Plan this season next year with "Farm running for years".</li></ul></div>`;
      }
      const next = D.SEASONS[si + 1];
      const items = all.map(({ sp, rows }) => ({ sp, rows, row: rows.find((r) => r.season === season) }));
      const lines = [];
      const day0 = firstDay(season);
      if (freshStart() && season === state.farm.start.season) {
        lines.push(`<li class="g-start"><span class="g-tag">Start</span> Fresh start on day ${day0}: nothing carries in from ${si ? cap(D.SEASONS[si - 1]) : 'last year'}; all crops go in on day ${day0}.</li>`);
      }

      for (const g of group(items.filter((x) => x.row.kind === 'cont'), (x) => `${x.row.r.crop.id}|${x.row.carry.start}`)) {
        const row = g[0].row;
        const more = !row.isLast && next ? ` It keeps going into ${cap(next)}.` : '';
        lines.push(`<li class="g-keep"><span class="g-tag keep">Keep</span> <b>${esc(row.r.crop.name)}</b> from ${cap(row.carry.start)} in ${count(g.length)} (${names(g)}). Don't clear it; no seeds needed.${more}
          <div class="hint">Harvest: day ${row.days.join(', ') || '—'}</div></li>`);
      }

      const starts = items.filter((x) => x.row.kind === 'start' && x.row.r.harvestDays.length);
      for (const g of group(starts, (x) => {
        const last = x.rows.find((r) => r.carry === x.row.carry && r.isLast);
        return [x.row.r.crop.id, x.row.carry.cfg.fertilizer, last && last.filler ? last.filler.crop.id : '', x.sp.tiles, x.sp.sfh].join('|');
      }).sort((a, b) => b[0].sp.tiles * b.length - a[0].sp.tiles * a.length)) {
        const { sp, row, rows } = g[0];
        const carries = row.r.seasons.length > 1 ? ` <span class="g-tag carry">carries into ${cap(row.r.seasons[1])}</span>` : '';
        const how = sp.sfh ? `SFH slots, left to right${g.length > 1 ? ' (each)' : ''}:` : `${g.length > 1 ? 'Each: plant' : 'Plant'}`;
        lines.push(`<li class="g-plant"><span class="g-tag">Day ${day0}</span> <b>${esc(row.r.crop.name)}</b> in ${count(g.length)} (${names(g)})${carries}
          <div class="g-load">${how} ${loadText(sp, row, rows)}</div>
          <div class="hint">Harvest: day ${row.days.join(', ')}${sp.sfh ? '' : '; replant on harvest days'}.</div></li>`);
      }

      for (const g of group(items.filter((x) => x.row.kind !== 'empty' && x.row.isLast && x.row.filler), (x) => `${x.row.r.crop.id}|${x.row.filler.crop.id}|${x.row.free}|${x.sp.sfh}`)) {
        const { sp, row } = g[0];
        const f = row.filler;
        const what = sp.sfh
          ? `slot 1 (${esc(row.r.crop.name)}) is now empty, so the SFH plants <b>${esc(f.crop.name)}</b> from slot 2 by itself after the harvest.`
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

      const grown = new Set();
      items.forEach((x) => {
        if (x.row.kind !== 'empty' && x.row.r.harvestDays.length) grown.add(x.row.r.crop.id);
        if (x.row.filler) grown.add(x.row.filler.crop.id);
      });
      const missing = allowedCrops().filter((c) => c.seasons.includes(season) && !grown.has(c.id)).map((c) => c.name);
      if (missing.length) lines.push(`<li class="g-missing"><span class="g-tag idle">Not grown</span> ${esc(missing.join(', '))}</li>`);

      const setupG = items.reduce((a, x) => a + (x.row.setup || 0), 0);
      const spendG = items.reduce((a, x) => a + (x.row.cost || 0), 0);
      const costLine = `<div class="g-cost">Buy on day ${day0}: <b>${money(setupG)}</b> · season total cost: ${money(spendG)}</div>`;
      return `<div class="guide-season"><h4>${cap(season)}</h4>${costLine}<ul>${lines.join('') || '<li class="hint">Nothing planned</li>'}</ul></div>`;
    }).join('');
    return `<details class="guide"${guideOpen ? ' open' : ''}><summary>Season guide: what to do and when</summary><div class="guide-grid">${cards}</div></details>`;
  }

  // ---------- Shopping plan ----------
  // Sam's General Store: day 1 of every season is a Monday, closed Wednesdays. Festival days are
  // treated as closed when festivalsClosed is on (the safe assumption).
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const ORDER_MAX_TYPES = 20; // Sturdy computer: up to 20 different items per online order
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

  function closedReason(season, day) {
    if (weekday(day) === 'Wed') return 'closed Wednesdays';
    return state.farm.shop.festivalsClosed && FESTIVAL_DAYS[season].includes(day) ? 'festival day' : '';
  }

  // What has to be bought for each planting day (main crop replants and finishers alike).
  function shoppingNeeds(all) {
    const needs = [];
    const add = (season, day, key, label, qty, unit) => { if (qty > 0) needs.push({ season, day, key, label, qty, unit }); };
    const addResult = (r, tiles) => {
      const fert = r.fertilizer;
      r.plantDays.forEach((d, i) => {
        const at = C.toSeasonDay(r.seasons, d);
        add(at.season, at.day, `seed:${r.crop.id}`, `${r.crop.name} seeds`, tiles, r.crop.seed);
        if (fert.kind !== 'none' && (i === 0 || r.reapply)) add(at.season, at.day, `fert:${fert.id}`, fert.name, tiles, fert.cost);
      });
    };
    for (const { sp, rows } of all) {
      for (const row of rows) {
        if (row.kind !== 'start' || !row.r.plantDays.length) continue;
        addResult(row.carry.r, sp.tiles);
        const last = rows.find((x) => x.carry === row.carry && x.isLast);
        if (last && last.filler) addResult(last.filler.r, sp.tiles);
      }
    }
    return needs;
  }

  let shopOpenDetails = true;
  function renderShop(all) {
    if (!all.length) return '';
    const shop = state.farm.shop;
    const anySfh = all.some(({ sp }) => sp.sfh);
    const cards = () => {
      const needs = shoppingNeeds(all);
      return D.SEASONS.filter(isActive).map((season) => {
      const trips = new Map(); // buy day -> { items: Map(key -> {label, qty, cost}), forDays: Set }
      for (const n of needs.filter((x) => x.season === season)) {
        const b = buyDay(season, n.day);
        if (!trips.has(b)) trips.set(b, { items: new Map(), forDays: new Set() });
        const t = trips.get(b);
        if (n.day !== b) t.forDays.add(n.day);
        const it = t.items.get(n.key) || { label: n.label, qty: 0, cost: 0 };
        it.qty += n.qty;
        it.cost += n.qty * n.unit;
        t.items.set(n.key, it);
      }
      const seasonTotal = needs.filter((x) => x.season === season).reduce((a, n) => a + n.qty * n.unit, 0);
      const sorted = [...trips.entries()].sort((a, b) => a[0] - b[0]);
      const cell = (it) => (it ? `${it.qty.toLocaleString()} <span class="hint">(${money(it.cost)})</span>` : '');
      const ordersHint = (n) => (shop.computer && n > ORDER_MAX_TYPES ? `${n} item types: an online order holds up to ${ORDER_MAX_TYPES}, so place ${Math.ceil(n / ORDER_MAX_TYPES)} orders.` : '');
      const rowsHtml = sorted.map(([day, t], i) => {
        // Bulk = this day's items plus everything bought on later days this season.
        const bulk = new Map();
        for (const [, later] of sorted.slice(i)) {
          for (const [k, it] of later.items) {
            const b = bulk.get(k) || { label: it.label, qty: 0, cost: 0 };
            b.qty += it.qty;
            b.cost += it.cost;
            bulk.set(k, b);
          }
        }
        const keys = [...bulk.keys()].sort((a, b) => bulk.get(b).cost - bulk.get(a).cost);
        const total = [...t.items.values()].reduce((a, it) => a + it.cost, 0);
        const rest = [...bulk.values()].reduce((a, it) => a + it.cost, 0);
        const ahead = [...t.forDays].sort((a, b) => a - b).map((d) => `day ${d} (${closedReason(season, d)})`);
        const notes = [
          ahead.length ? `Includes what you need on ${ahead.join(', ')}; the shop is closed then.` : '',
          ordersHint(t.items.size) && `This day: ${ordersHint(t.items.size)}`,
          ordersHint(keys.length) && `Bulk: ${ordersHint(keys.length)}`,
        ].filter((x) => x);
        const span = keys.length + 1 + (notes.length ? 1 : 0);
        const itemRows = keys.map((k, j) => `<tr class="${j === 0 ? 'day-first' : ''}">${j === 0 ? `<td class="left nowrap day-cell" rowspan="${span}"><b>Day ${day}</b> ${weekday(day)}</td>` : ''}
          <td class="left">${esc(bulk.get(k).label)}</td><td>${cell(t.items.get(k))}</td><td>${cell(bulk.get(k))}</td></tr>`).join('');
        const totalRow = `<tr class="day-total"><td class="left">Gold</td><td><strong>${money(total)}</strong></td><td><strong>${money(rest)}</strong></td></tr>`;
        const noteRow = notes.length ? `<tr><td colspan="3" class="left hint">${notes.join('<br>')}</td></tr>` : '';
        return itemRows + totalRow + noteRow;
      }).join('');
      const body = rowsHtml
        ? `<table class="data shop-table"><thead><tr><th class="left">Buy on</th><th class="left">Item</th><th title="What to buy on this day: count (gold)">This day</th><th title="Everything still needed this season, bought in one go on this day, including this day's items: count (gold). With an SFH you can load it all into the slots then">Bulk: rest of season</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
        : '<p class="hint">Nothing to buy</p>';
      return `<div class="guide-season"><h4>${cap(season)}</h4><div class="g-cost">Season shopping total: <b>${money(seasonTotal)}</b></div>${body}</div>`;
      }).join('');
    };
    const closedTip = Object.entries(FESTIVAL_DAYS).map(([s, d]) => `${cap(s)} ${d.join(', ')}`).join('; ');
    return `<details class="guide shop"${shopOpenDetails ? ' open' : ''}><summary>Shopping plan: what to buy each day</summary>
      <div class="controls shop-controls">
        <label title="With a Sturdy computer you order from Sam's online at any time, including Wednesdays and festival days. The delivery bird brings it to your mailbox within seconds. Each order holds up to ${ORDER_MAX_TYPES} different items"><input id="shopComputer" type="checkbox"${shop.computer ? ' checked' : ''}> I have a Sturdy computer (order online any day)</label>
        <label title="Festival days: ${closedTip}"><input id="shopFestivals" type="checkbox"${shop.festivalsClosed ? ' checked' : ''}${shop.computer ? ' disabled' : ''}> Avoid festival days</label>
        <span class="hint">Sam's General Store: day 1 is a Monday; closed Wednesdays (days 3, 10, 17, 24). Seeds are only sold in season, so nothing is bought before its season starts.</span>
      </div>
      <p class="hint">Each day lists only what that day needs. <b>Bulk: rest of season</b> is the gold to buy everything still needed this season in one go that day, including that day's items. ${anySfh ? 'With an SFH you can then load it all into the slots and skip the later trips. ' : ''}On the first day it is the whole season.</p>
      <div class="guide-grid">${cards()}</div></details>`;
  }

  function renderFarm() {
    const sps = state.farm.sprinklers;
    renderAuto();

    const all = sps.map((sp) => ({ sp, rows: computeSprinkler(sp) }));
    const totals = Object.fromEntries(D.SEASONS.map((s) => [s, 0]));
    const html = all.map(({ sp, rows }) => {
      rows.forEach((row) => { totals[row.season] += row.profit; });
      const year = rows.reduce((a, row) => a + row.profit, 0);
      const body = rows.map((row) => {
        if (row.kind === 'before') {
          return `<tr class="before"><td class="season-cell">${cap(row.season)}</td><td class="left hint" colspan="7">Before your fresh start (${startLabel()})</td></tr>`;
        }
        const cfg = sp.seasons[row.season];
        let crop, fert;
        if (row.kind === 'cont') {
          crop = `<span class="cont">${esc(row.r.crop.name)} <span class="badge">from ${cap(row.carry.start)}</span></span>`;
          fert = esc(fertilizer(row.carry.cfg.fertilizer).name);
        } else {
          const crops = options([['', '— empty —']], cfg.cropId) + cropOptions(row.season, cfg.cropId);
          const c = D.CROPS_BY_ID[cfg.cropId];
          const flags = c && !C.rankAllows(c.rank, state.settings.rank) ? `<span class="badge warn">needs rank ${c.rank}</span>` : '';
          crop = `<select data-sp-field="cropId" data-season="${row.season}">${crops}</select>${flags}`;
          fert = `<select data-sp-field="fertilizer" data-season="${row.season}">${fertOptions(cfg.fertilizer, sp.sfh)}</select>`;
        }
        const harvest = row.kind === 'empty' ? '' : `${row.part.harvests}${row.days.length ? ` <span class="days">day ${row.days.join(', ')}</span>` : ''}`;
        const best = row.kind === 'cont' ? '' : `<button type="button" class="ghost small" data-sp-best="${row.season}" title="Pick the most profitable crop (and finisher) for this season">Best</button>`;
        return `<tr class="${row.kind}">
          <td class="season-cell">${cap(row.season)}${firstDay(row.season) > 1 ? `<div class="hint">from day ${firstDay(row.season)}</div>` : ''}</td>
          <td class="left">${crop}</td>
          <td>${fert}</td>
          <td class="left">${harvest}</td>
          <td class="left">${loadText(sp, row, rows)}${row.setup ? `<div class="hint">Cost on day ${firstDay(row.season)}: ${money(row.setup)}</div>` : ''}</td>
          <td class="left filler">${fillerCell(sp, row)}</td>
          <td class="${signClass(row.profit)}">${row.kind === 'empty' ? '' : money(row.profit)}</td>
          <td>${best}</td>
        </tr>`;
      }).join('');
      return `<div class="sprinkler" data-sp="${esc(sp.id)}" id="sp-${esc(sp.id)}">
        <div class="sp-head">
          <strong class="sp-label">${esc(sp.name)}</strong>
          <select data-sp-field="type" aria-label="Sprinkler type">${options(D.SPRINKLERS.map((t) => [t.id, t.name]), sp.type)}</select>
          <label title="Watered tiles you actually plant (fewer if something blocks the area)">Tiles <input data-sp-field="tiles" type="number" min="1" max="80" value="${sp.tiles}"></label>
          <label title="Auto SFH plants, fertilizes and harvests every morning"><input data-sp-field="sfh" type="checkbox"${sp.sfh ? ' checked' : ''}> Auto SFH</label>
          ${sp.sfh && state.settings.qualitySkill ? '<span class="hint skill-note" title="SFH harvests don\'t trigger skills">Quality Crop skill not applied</span>' : ''}
          ${!sp.sfh && D.SEASONS.some((s) => sp.seasons[s].cropId && isFlash(sp.seasons[s].fertilizer)) ? '<span class="hint flash-note" title="Flash only gives a chance to speed up each growth stage, so actual harvest days can come earlier or later than planned">Flash: harvest days are estimates</span>' : ''}
          <span class="grow"></span>
          <span class="sp-year">Year: <strong class="${signClass(year)}">${money(year)}</strong></span>
          <button type="button" class="small" data-sp-action="bestAll" title="Pick the best crop for every season">Best for all seasons</button>
        </div>
        <div class="table-wrap"><table class="data farm">
          <thead><tr><th>Season</th><th>Crop</th><th>Fertilizer</th><th>Harvests</th><th>Load for season</th><th>Last days of season</th><th>Profit</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
      </div>`;
    }).join('');
    $('#farmList').innerHTML = html;

    const tiles = sps.reduce((a, sp) => a + sp.tiles, 0);
    const year = D.SEASONS.reduce((a, s) => a + totals[s], 0);
    const sum = (season, key) => all.reduce((a, { rows }) => a + (rows.find((r) => r.season === season)[key] || 0), 0);
    const setup = Object.fromEntries(D.SEASONS.map((s) => [s, sum(s, 'setup')]));
    const minSetup = Object.fromEntries(D.SEASONS.map((s) => [s, sum(s, 'minSetup')]));
    const nextBuy = Object.fromEntries(D.SEASONS.map((s) => {
      const d = all.map(({ rows }) => rows.find((r) => r.season === s).nextBuy).filter((x) => x);
      return [s, d.length ? Math.min(...d) : null];
    }));
    const spend = Object.fromEntries(D.SEASONS.map((s) => [s, sum(s, 'cost')]));
    const yearOf = (m) => D.SEASONS.reduce((a, s) => a + m[s], 0);
    const first = D.SEASONS.find(isActive);
    const cells = (m, fmt) => D.SEASONS.map((s) => (isActive(s) ? fmt(s, m[s]) : '<td class="hint">—</td>')).join('');
    $('#farmSummary').innerHTML = sps.length
      ? `<p class="first-day">${sps.length} sprinklers, ${tiles} tiles. <b>Gold needed on ${cap(first)} day ${firstDay(first)}${freshStart() ? ' (your start)' : ''}: ${money(setup[first])}</b>
          ${minSetup[first] < setup[first] ? `<br>Low on gold? The minimum is <b>${money(minSetup[first])}</b>. That pays for the first planting on every sprinkler; buy the rest${nextBuy[first] ? ` by day ${nextBuy[first]}, when the first replant or finisher is due` : ' later'}.` : ''}</p>
        <table class="data narrow farm-costs"><thead><tr><th></th>${D.SEASONS.map((s) => `<th>${cap(s)}</th>`).join('')}<th>Year</th></tr></thead>
        <tbody>
          <tr><th class="left" title="Seeds and fertilizer bought on the first day of the season. With an SFH that is everything loaded into its slots for the crop, including the finisher">Setup on first day</th>${cells(setup, (s, v) => `<td>${money(v)}<div class="hint">day ${firstDay(s)}</div></td>`)}<td>${money(yearOf(setup))}</td></tr>
          <tr><th class="left" title="Only the seeds and fertilizer for the first planting on every sprinkler. Load the SFH with just that, then top it up before the next replant or finisher">Minimum on first day</th>${cells(minSetup, (s, v) => `<td>${money(v)}${nextBuy[s] ? `<div class="hint">rest by day ${nextBuy[s]}</div>` : ''}</td>`)}<td>${money(yearOf(minSetup))}</td></tr>
          <tr><th class="left" title="All seeds and fertilizer used during the season (main crop replants and finishers included)">Total cost</th>${cells(spend, (s, v) => `<td>${money(v)}</td>`)}<td><strong>${money(yearOf(spend))}</strong></td></tr>
          <tr><th class="left">Profit</th>${cells(totals, (s, v) => `<td class="${signClass(v)}">${money(v)}</td>`)}<td class="${signClass(year)}"><strong>${money(year)}</strong></td></tr>
        </tbody></table>${produceTable(all)}`
      : '';
    $('#farmGuide').innerHTML = renderGuide(all);
    $('#farmShop').innerHTML = renderShop(all);
    $('#farmMap').innerHTML = renderMap(all);
  }

  // Expected harvest per crop and season over the whole farm: items, gold or better, osmium.
  let produceOpen = false;
  function produceTable(all) {
    const by = new Map(); // crop id -> season -> [items, gold+, osmium]
    const add = (crop, season, v, tiles) => {
      if (!by.has(crop.id)) by.set(crop.id, { crop, s: {} });
      const e = by.get(crop.id).s;
      e[season] = (e[season] || [0, 0, 0]).map((x, i) => x + v[i] * tiles);
    };
    for (const { sp, rows } of all) {
      for (const row of rows) {
        if (row.kind !== 'start' && row.kind !== 'cont') continue;
        add(row.r.crop, row.season, produce(row.r, row.season), sp.tiles);
        if (row.filler) add(row.filler.crop, row.season, produce(row.filler.r, row.season), sp.tiles);
      }
    }
    if (!by.size) return '';
    const a = state.farm.auto;
    const mins = MIN_KEYS.map((k) => (a.goal === 'minYield' ? a.min[k] : 0));
    const seasons = D.SEASONS.filter(isActive);
    const fmt = (n) => (n >= 10 ? money(n) : n ? n.toFixed(1) : '0');
    const rowsHtml = [...by.values()].sort((x, y) => x.crop.name.localeCompare(y.crop.name)).map(({ crop, s }) => `<tr><th class="left">${esc(crop.name)}</th>${seasons.map((season) => {
      const v = s[season];
      if (!v) return '<td></td>';
      const low = v.some((x, i) => mins[i] && x + 1e-9 < mins[i]);
      return `<td class="${low ? 'neg' : ''}">${fmt(v[0])} <span class="hint">· ${fmt(v[1])} · ${fmt(v[2])}</span></td>`;
    }).join('')}</tr>`).join('');
    return `<details class="guide produce"${produceOpen ? ' open' : ''}><summary>Expected produce per crop</summary>
      <p class="hint">Expected items harvested each season · of those, gold quality or better · osmium. Quality odds come from your seed upgrade, fertilizer and (hand harvest only) the Quality Crop skill.${mins.some(Boolean) ? ' Red: below your minimum.' : ''} Finishers are included.</p>
      <table class="data narrow"><thead><tr><th class="left">Crop</th>${seasons.map((s) => `<th>${cap(s)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></details>`;
  }

  function cropHue(id) {
    let h = 7;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }
  const hueStyle = (crop) => `style="--hue:${cropHue(crop.id)}"`;

  // Diagram cell for one sprinkler in one season.
  function mapSeasonCell(sp, rows, season) {
    const row = rows.find((r) => r.season === season);
    if (row.kind === 'before') return { body: '<div class="m-crop m-empty">before start</div>', hue: '' };
    if (row.kind === 'empty') return { body: '<div class="m-crop m-empty">empty</div>', hue: '' };
    const r = row.r;
    const next = D.SEASONS[D.SEASONS.indexOf(season) + 1];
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
    if (row.filler) parts.push(`<div class="m-note switch">Day ${row.free}: ${sp.sfh ? 'slot 2 ' : ''}→ ${esc(row.filler.crop.name)} <span class="m-days">(harvest ${row.fillerDays.join(', ')})</span></div>`);
    if (!row.isLast && next) parts.push(`<div class="m-note keep">Leave planted → ${cap(next)}</div>`);
    parts.push(`<div class="m-profit ${signClass(row.profit)}">${money(row.profit)}</div>`);
    return { body: `<div class="m-crop">${esc(r.crop.name)}${row.kind === 'cont' ? ' <span class="m-tag">carried</span>' : ''}</div>${parts.join('')}`, hue: hueStyle(r.crop) };
  }

  // Whole-year view: one line per season.
  function mapYearCell(sp, rows) {
    const lines = rows.map((row) => {
      const ab = `<span class="m-s">${SEASON_ABBR[row.season]}</span>`;
      if (row.kind === 'before') return `<div class="m-line m-empty">${ab} not started</div>`;
      if (row.kind === 'empty') return `<div class="m-line m-empty">${ab} —</div>`;
      let txt = esc(row.r.crop.name);
      if (row.kind === 'cont') txt = `↳ ${txt}`;
      if (row.filler) txt += ` → ${esc(row.filler.crop.name)}`;
      if (!row.isLast) txt += ' ⟶';
      return `<div class="m-line" ${hueStyle(row.r.crop)}>${ab} ${txt}</div>`;
    });
    const year = rows.reduce((a, row) => a + row.profit, 0);
    return lines.join('') + `<div class="m-profit ${signClass(year)}">${money(year)}</div>`;
  }

  function renderMap(all) {
    const view = state.farm.view;
    const groups = state.farm.groups;
    const tabs = MAP_VIEWS.map((v) => `<button type="button" class="ghost small${v === view ? ' active' : ''}" data-map-view="${v}">${cap(v)}</button>`).join('');
    const grids = groups.map((grp, gi) => {
      const cells = ['<div class="m-corner"></div>'];
      for (let x = 0; x < grp.cols; x++) cells.push(`<div class="m-colh">${colLetter(x)}</div>`);
      all.filter(({ sp }) => sp.g === grp.id).forEach(({ sp, rows }) => {
        if (sp.x === 0) cells.push(`<div class="m-rowh">${sp.y + 1}</div>`);
        const c = view === 'year' ? { body: mapYearCell(sp, rows), hue: '' } : mapSeasonCell(sp, rows, view);
        const type = `${sp.type}${sp.tiles !== D.SPRINKLERS.find((t) => t.id === sp.type).tiles ? ` · ${sp.tiles}t` : ''}${sp.sfh ? ' · SFH' : ''}`;
        cells.push(`<div class="m-cell${view === 'year' ? ' m-year' : ''}${view !== 'year' && !c.hue ? ' m-blank' : ''}" ${c.hue} data-goto="${esc(sp.id)}" title="Click for details">
          <div class="m-head"><b>${esc(sp.name)}</b><span>${type}</span></div>${c.body}</div>`);
      });
      const t = D.SPRINKLERS.find((x) => x.id === grp.type);
      const title = groups.length > 1 ? `<h4 class="m-group">Group ${gi + 1}: ${grp.cols}×${grp.rows} ${esc(t.name)}</h4>` : '';
      return `<div class="map-group">${title}<div class="map-wrap"><div class="farm-map" style="grid-template-columns: 22px repeat(${grp.cols}, minmax(170px, 250px))">${cells.join('')}</div></div></div>`;
    }).join('');
    return `<div class="map-bar"><strong>Farm map</strong> ${tabs}<span class="hint">Click a sprinkler to edit it. SFH slots are listed left to right.</span></div>${grids}`;
  }

  function renderAuto() {
    const a = state.farm.auto;
    const groups = state.farm.groups;
    $('#autoFert').innerHTML = fertOptions(a.fertilizer, a.sfh, true);
    const types = D.SPRINKLERS.map((t) => [t.id, t.name]);
    const skillNote = (grp) => {
      if (!state.settings.qualitySkill) return '';
      const sps = state.farm.sprinklers.filter((sp) => sp.g === grp.id);
      const n = sps.filter((sp) => sp.sfh).length;
      if (!n) return '';
      return `<span class="hint skill-note">${n === sps.length ? 'Auto SFH' : `${n} of ${sps.length} use Auto SFH`}: Quality Crop skill doesn't apply to SFH harvests${n === sps.length ? ' here' : ' on those'}.</span>`;
    };
    $('#farmGroups').innerHTML = groups.map((grp, gi) => `<div class="controls group-row" data-group="${esc(grp.id)}">
        <strong class="group-label">Group ${gi + 1}</strong>
        <label title="Sprinklers across (columns A, B, C…)">Columns <input data-group-field="cols" type="number" min="1" max="${GRID_MAX}" value="${grp.cols}"></label>
        <label title="Sprinklers down (rows 1, 2, 3…)">Rows <input data-group-field="rows" type="number" min="1" max="${GRID_MAX}" value="${grp.rows}"></label>
        <label>Type <select data-group-field="type">${options(types, grp.type)}</select></label>
        ${groups.length > 1 ? `<button type="button" class="ghost small" data-group-remove title="Remove this group">Remove</button>` : ''}
        ${skillNote(grp)}
      </div>`).join('');
    $('#btnAddGroup').disabled = groups.length >= GROUP_MAX;
    $('#autoSfh').checked = a.sfh;
    $('#autoCover').checked = a.coverAll;
    $('#autoFert').value = a.fertilizer;
    $('#autoFlashNote').hidden = a.sfh || !(isFlash(a.fertilizer) || (a.fertilizer === 'best' && state.settings.allowFlash));
    $('#autoFlashNote').textContent = a.fertilizer === 'best'
      ? 'Best compares quality fertilizer and Flash. Flash speed-ups are random, so harvest days with Flash are estimates'
      : 'Flash speed-ups are random, so harvest days are estimates';
    $('#autoGoal').value = a.goal;
    $('#minYieldOpts').hidden = a.goal !== 'minYield';
    for (const k of MIN_KEYS) $(`#minYieldOpts [data-min="${k}"]`).value = a.min[k];
    const st = state.farm.start;
    $('#startMode').value = st.mode;
    $('#startSeason').innerHTML = seasonOptions(st.season);
    $('#startDay').value = st.day;
    $('#startWhen').hidden = st.mode !== 'fresh';
  }

  function applyBest(sp, season) {
    const cfg = sp.seasons[season];
    const best = bestFor(sp, season, state.farm.auto.fertilizer === 'best' ? 'best' : cfg.fertilizer);
    if (!best) { cfg.cropId = ''; cfg.fillerId = ''; return null; }
    cfg.cropId = best.crop.id;
    cfg.fertilizer = best.fert;
    cfg.fillerId = best.filler ? best.filler.crop.id : '';
    return best;
  }

  function bindFarm() {
const farm = () => state.farm;
const changed = () => { persist(); renderFarm(); };
const planned = (list) => list.filter((sp) => D.SEASONS.some((s) => sp.seasons[s].cropId));
const groupOf = (el) => {
  const row = el.closest('[data-group]');
  return row && farm().groups.find((g) => g.id === row.dataset.group);
    };
$('#farmGroups').addEventListener('change', (e) => {
  const t = e.target;
  const grp = groupOf(t);
  if (!grp || !t.dataset.groupField) return;
  const field = t.dataset.groupField;
  if (field === 'type') {
    const st = D.SPRINKLERS.find((x) => x.id === t.value);
    grp.type = st.id;
    for (const sp of farm().sprinklers) if (sp.g === grp.id) { sp.type = st.id; sp.tiles = st.tiles; }
    changed();
    return;
  }
  const v = clampInt(t.value, 1, GRID_MAX, grp[field]);
  const cols = field === 'cols' ? v : grp.cols;
  const rows = field === 'rows' ? v : grp.rows;
  const lost = planned(farm().sprinklers.filter((sp) => sp.g === grp.id && (sp.x >= cols || sp.y >= rows)));
  if (lost.length && !confirm(`Shrinking the group removes ${lost.length} planned sprinkler(s). Continue?`)) {
    renderAuto();
    return;
  }
  grp.cols = cols;
  grp.rows = rows;
  syncGrid(farm());
  changed();
});
$('#farmGroups').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-group-remove]');
  const grp = btn && groupOf(btn);
  if (!grp) return;
  const n = planned(farm().sprinklers.filter((sp) => sp.g === grp.id)).length;
  if (n && !confirm(`Remove this group and its ${n} planned sprinkler(s)?`)) return;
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
  for (const sp of farm().sprinklers) sp.sfh = farm().auto.sfh;
  enforceFlash();
  changed();
});
$('#autoFert').addEventListener('change', () => {
  farm().auto.fertilizer = $('#autoFert').value;
  if (farm().auto.fertilizer !== 'best') for (const sp of farm().sprinklers) for (const s of D.SEASONS) sp.seasons[s].fertilizer = farm().auto.fertilizer;
  changed();
});
$('#autoGoal').addEventListener('change', () => { farm().auto.goal = $('#autoGoal').value; changed(); });
$('#minYieldOpts').addEventListener('change', (e) => {
  const k = e.target.dataset.min;
  if (!k) return;
  farm().auto.min[k] = clampInt(e.target.value, 0, 100000, 0);
  changed();
});
$('#autoCover').addEventListener('change', () => { farm().auto.coverAll = $('#autoCover').checked; changed(); });
const startChanged = () => {
  changed();
  setStatus('Start changed. Click Auto-plan crops to re-plan for it.');
};
$('#startMode').addEventListener('change', () => { farm().start.mode = $('#startMode').value; startChanged(); });
$('#startSeason').addEventListener('change', () => { farm().start.season = $('#startSeason').value; startChanged(); });
$('#startDay').addEventListener('change', () => { farm().start.day = clampInt($('#startDay').value, 1, D.SEASON_DAYS, 1); startChanged(); });
    $('#btnAutoPlan').addEventListener('click', () => {
  if (planned(farm().sprinklers).length && !confirm('Replace the crops on every sprinkler with a new plan?')) return;
  const { skipped, short } = autoPlan();
  changed();
  const sps = farm().sprinklers;
  const list = (pick) => D.SEASONS.map((s) => [s, pick(s)]).filter(([, v]) => v.length).map(([s, v]) => `${cap(s)}: ${v.join(', ')}`).join('; ');
  const fmt = (xs) => [...new Set(xs.map((x) => `${x.name} (${x.what})`))];
  const leftOut = list((s) => skipped[s]);
  const under = list((s) => fmt(short[s].filter((x) => !x.never)));
  const never = list((s) => fmt(short[s].filter((x) => x.never)));
  const msgs = [];
  if (leftOut || under) {
    const counts = new Map();
    for (const sp of sps) counts.set(sp.tiles, (counts.get(sp.tiles) || 0) + 1);
    const tiles = [...counts].sort((x, y) => y[1] - x[1])[0][0];
    const need = minSprinklers(farm().auto.goal === 'minYield' ? tiles : 1);
    const size = farm().auto.goal === 'minYield' ? ` of ${tiles} tiles` : '';
    msgs.push(`Not enough sprinklers for this in any combination: you need at least ${need == null ? 'more than 4096' : need} sprinklers${size} (you have ${sps.length}).`);
    if (leftOut) msgs.push(`Left out: ${leftOut}.`);
    if (under) msgs.push(`Below the minimum: ${under}.`);
  }
  if (never) msgs.push(`Can't reach with your seed upgrade and fertilizer (no chance of that quality, or no harvest when started that season): ${never}.`);
  setStatus(msgs.length ? `Plan built. ${msgs.join(' ')}` : `Plan built for ${sps.length} sprinklers`, !!msgs.length);
    });
    $('#farmSummary').addEventListener('toggle', (e) => { if (e.target.matches('details.produce')) produceOpen = e.target.open; }, true);
    $('#farmGuide').addEventListener('toggle', (e) => { guideOpen = e.target.open; }, true);
    $('#farmShop').addEventListener('toggle', (e) => { if (e.target.matches('details')) shopOpenDetails = e.target.open; }, true);
    $('#farmShop').addEventListener('change', (e) => {
      if (e.target.id === 'shopComputer') farm().shop.computer = e.target.checked;
      else if (e.target.id === 'shopFestivals') farm().shop.festivalsClosed = e.target.checked;
      else return;
      changed();
    });

$('#farmMap').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-map-view]');
  if (tab) { farm().view = tab.dataset.mapView; changed(); return; }
  const cell = e.target.closest('[data-goto]');
  if (!cell) return;
  $('#farmDetails').open = true;
  const card = document.getElementById(`sp-${cell.dataset.goto}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    card.classList.add('flash');
    setTimeout(() => card.classList.remove('flash'), 1200);
  }
    });

    const list = $('#farmList');
    const spOf = (el) => {
      const box = el.closest('[data-sp]');
      return box && state.farm.sprinklers.find((x) => x.id === box.dataset.sp);
    };

    list.addEventListener('change', (e) => {
      const t = e.target;
      const field = t.dataset.spField;
      const sp = field && spOf(t);
      if (!sp) return;
      if (field === 'type') {
        sp.type = t.value;
        sp.tiles = D.SPRINKLERS.find((x) => x.id === t.value).tiles;
      } else if (field === 'tiles') sp.tiles = clampInt(t.value, 1, 80, sp.tiles);
      else if (field === 'sfh') { sp.sfh = t.checked; enforceFlash(); }
      else {
        const cfg = sp.seasons[t.dataset.season];
        cfg[field] = t.value;
        if (field === 'cropId') cfg.fillerId = '';
      }
      persist();
      renderFarm();
    });

    list.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      const sp = btn && spOf(btn);
      if (!sp) return;
      if (btn.dataset.spBest) {
        const best = applyBest(sp, btn.dataset.spBest);
        setStatus(best ? `${sp.name}: ${best.crop.name}${best.filler ? ` then ${best.filler.crop.name}` : ''}` : 'No crop available at your rank');
      } else if (btn.dataset.spAction === 'bestAll') {
        let covered = [];
        for (const s of D.SEASONS) {
          if (covered.includes(s) || !isActive(s)) continue;
          const best = applyBest(sp, s);
          covered = best ? C.lifeSeasons(best.crop, s, 0, true) : [];
        }
        setStatus(`${sp.name}: best crops picked`);
      } else return;
      persist();
      renderFarm();
    });
  }

  // ---------- Plan ----------

  const addForm = { season: 'spring' };

  function renderAddForm() {
    const cropSel = $('#addCrop');
    const prevCrop = cropSel.value;
    $('#addSeason').innerHTML = seasonOptions(addForm.season);
    cropSel.innerHTML = cropOptions(addForm.season, prevCrop);
    $('#addFert').innerHTML = fertOptions($('#addFert').value || 'none');
  }

  function renderPlan() {
    renderAddForm();
    const results = state.plantings.map((p) => ({ p, r: simulate(D.CROPS_BY_ID[p.cropId], p.season, p.day, p.tiles, p.fertilizer) }));

    $('#planTable tbody').innerHTML = results.map(({ p, r }) => {
      const crop = D.CROPS_BY_ID[p.cropId];
      const locked = !C.rankAllows(crop.rank, state.settings.rank);
      const flags = (locked ? `<span class="badge warn">needs rank ${crop.rank}</span>` : '') + (!r.harvestDays.length ? '<span class="badge warn">won\'t mature</span>' : '');
      return `<tr data-id="${esc(p.id)}">
        <td><select data-field="season">${seasonOptions(p.season)}</select></td>
        <td><input data-field="day" type="number" min="1" max="28" value="${p.day}"></td>
        <td class="left"><select data-field="cropId">${cropOptions(p.season, p.cropId)}</select>${flags}</td>
        <td><input data-field="tiles" type="number" min="1" step="1" value="${p.tiles}"></td>
        <td><select data-field="fertilizer">${fertOptions(p.fertilizer)}</select></td>
        <td>${r.harvestDays.length}</td>
        <td class="days">${esc(harvestText(r))}</td>
        <td>${money(r.cost)}</td>
        <td>${money(r.revenue)}</td>
        <td class="${signClass(r.profit)}">${money(r.profit)}</td>
        <td><button type="button" class="ghost small" data-del="${esc(p.id)}" title="Remove">✕</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="11">No plantings yet. Add one above, or use "+ Plan" on the Compare tab.</td></tr>';

    const tot = results.reduce((a, { r }) => ({ cost: a.cost + r.cost, revenue: a.revenue + r.revenue, profit: a.profit + r.profit }), { cost: 0, revenue: 0, profit: 0 });
    $('#planTable tfoot').innerHTML = results.length
      ? `<tr><td colspan="7">Total (${results.length} planting${results.length === 1 ? '' : 's'})</td><td>${money(tot.cost)}</td><td>${money(tot.revenue)}</td><td class="${signClass(tot.profit)}">${money(tot.profit)}</td><td></td></tr>`
      : '';

    renderCalendar(results);
  }

  function renderCalendar(results) {
    const days = Array.from({ length: D.SEASON_DAYS }, (_, i) => i + 1);
    const limit = state.settings.farmTiles;
    const html = D.SEASONS.map((season) => {
      const rows = [];
      const usage = new Array(D.SEASON_DAYS + 1).fill(0);
      for (const { p, r } of results) {
        const cells = {};
        for (const o of C.occupancy(r)) if (o.season === season) { cells[o.day] = o.kind; usage[o.day] += p.tiles; }
        if (!Object.keys(cells).length) continue;
        const name = D.CROPS_BY_ID[p.cropId].name;
        const label = `${esc(name)} ×${p.tiles}${p.season !== season ? ` <span class="badge">from ${cap(p.season)}</span>` : ''}`;
        rows.push(`<tr><td class="label">${label}</td>${days.map((d) => {
          const k = cells[d];
          return `<td class="${k || ''}" title="${k ? `${cap(season)} ${d}: ${k}` : ''}">${k === 'harvest' ? 'H' : k === 'plant' ? 'P' : ''}</td>`;
        }).join('')}</tr>`);
      }
      if (!rows.length) return '';
      const usageRow = `<tr class="usage"><td class="label">Tiles in use${limit ? ` (of ${limit})` : ''}</td>${days.map((d) => `<td class="${limit && usage[d] > limit ? 'over' : ''}">${usage[d] || ''}</td>`).join('')}</tr>`;
      return `<div class="cal-season"><h3>${season}</h3><div class="table-wrap"><table class="cal">
        <thead><tr><th class="label"></th>${days.map((d) => `<th>${d}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}${usageRow}</tbody></table></div></div>`;
    }).join('');
    $('#calendar').innerHTML = html || '<p class="hint">Add plantings to see them on the calendar.</p>';
  }

  function bindPlan() {
    $('#addSeason').addEventListener('change', (e) => { addForm.season = e.target.value; renderAddForm(); });
    $('#btnAddPlanting').addEventListener('click', () => {
      const cropId = $('#addCrop').value;
      if (!D.CROPS_BY_ID[cropId]) return;
      state.plantings.push({
        id: newId(),
        season: addForm.season,
        day: clampInt($('#addDay').value, 1, D.SEASON_DAYS, 1),
        cropId,
        tiles: clampInt($('#addTiles').value, 1, 100000, 1),
        fertilizer: $('#addFert').value,
      });
      persist();
      renderPlan();
    });

    const tbody = $('#planTable tbody');
    tbody.addEventListener('change', (e) => {
      const field = e.target.dataset.field;
      const tr = e.target.closest('tr[data-id]');
      if (!field || !tr) return;
      const p = state.plantings.find((x) => x.id === tr.dataset.id);
      if (!p) return;
      const v = e.target.value;
      if (field === 'day') p.day = clampInt(v, 1, D.SEASON_DAYS, 1);
      else if (field === 'tiles') p.tiles = clampInt(v, 1, 100000, 1);
      else if (field === 'season') {
        p.season = v;
        if (!D.CROPS_BY_ID[p.cropId].seasons.includes(v)) p.cropId = D.CROPS.find((c) => c.seasons.includes(v)).id;
      } else p[field] = v;
      persist();
      renderPlan();
    });
    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-del]');
      if (!btn) return;
      state.plantings = state.plantings.filter((x) => x.id !== btn.dataset.del);
      persist();
      renderPlan();
    });
  }

  // ---------- Assumptions ----------

  function renderAssumptions() {
    $('#fertTable tbody').innerHTML = D.FERTILIZERS.filter((f) => f.id !== 'none').map((base) => {
      const f = fertilizer(base.id);
      const effect = f.kind === 'quality' ? 'Better quality odds' : 'Faster growth';
      const speed = f.kind === 'speed'
        ? `<input type="number" min="0" max="90" step="1" data-fert="${f.id}" data-prop="speed" value="${Math.round(f.speed * 100)}"> %`
        : '—';
      return `<tr><td>${esc(f.name)}</td><td class="left">${effect}</td>
        <td><input type="number" min="0" step="1" data-fert="${f.id}" data-prop="cost" value="${f.cost}"></td>
        <td>${speed}</td></tr>`;
    }).join('');

    const ferts = D.FERTILIZERS.filter((f) => f.kind !== 'speed');
    $('#qualityTable thead').innerHTML = `<tr><th>Seed upgrade</th>${ferts.map((f) => `<th>${esc(f.name)}</th>`).join('')}</tr>`;
    $('#qualityTable tbody').innerHTML = D.SEED_UPGRADES.map((u) => `<tr><td>${esc(u.name)}</td>${ferts.map((f) => {
      const known = !!D.QUALITY_ODDS[u.id][f.id];
      return `<td title="${known ? '' : 'No published odds; uses seed odds only'}">×${(C.expectedPrice(1000, u.id, f.id) / 1000).toFixed(3)}${known ? '' : '*'}</td>`;
    }).join('')}</tr>`).join('');
  }

  function bindAssumptions() {
    $('#fertTable tbody').addEventListener('change', (e) => {
      const { fert, prop } = e.target.dataset;
      if (!fert) return;
      const n = parseFloat(e.target.value);
      if (prop === 'cost') state.fertilizers[fert].cost = Number.isFinite(n) && n >= 0 ? n : 0;
      if (prop === 'speed') state.fertilizers[fert].speed = Number.isFinite(n) ? Math.min(90, Math.max(0, n)) / 100 : 0;
      persist();
      renderData();
    });
    $('#btnResetFert').addEventListener('click', () => {
      state.fertilizers = defaultFertilizers();
      persist();
      renderData();
      setStatus('Fertilizer assumptions reset');
    });
  }

  // ---------- Save / restore ----------

  function renderSaves() {
    const saves = getSaves();
    const names = Object.keys(saves).sort((a, b) => a.localeCompare(b));
    $('#savedPlans').innerHTML = names.length
      ? options(names.map((n) => [n, `${n} (${new Date(saves[n].savedAt).toLocaleDateString()})`]), state.name)
      : '<option value="">No saved plans</option>';
    for (const id of ['#btnSave', '#btnLoad', '#btnDelete', '#savedPlans']) $(id).disabled = !storageOk;
    $('#btnLoad').disabled = $('#btnDelete').disabled = !storageOk || !names.length;
  }

  function loadState(raw, msg) {
    state = normalizeState(raw);
    persist();
    renderAll();
    setStatus(msg);
  }

  function bindSaves() {
    $('#btnSave').addEventListener('click', () => {
      state.name = $('#planName').value.trim().slice(0, 60) || 'My plan';
      const saves = getSaves();
      if (saves[state.name] && !confirm(`Overwrite saved plan "${state.name}"?`)) return;
      saves[state.name] = { savedAt: new Date().toISOString(), state };
      if (writeJson(KEY_SAVES, saves)) {
        persist();
        renderSaves();
        setStatus(`Saved "${state.name}"`);
      }
    });
    $('#btnLoad').addEventListener('click', () => {
      const name = $('#savedPlans').value;
      const entry = getSaves()[name];
      if (!entry) return;
      if (!confirm(`Load "${name}"? Unsaved changes to the current plan will be lost.`)) return;
      loadState(entry.state, `Loaded "${name}"`);
    });
    $('#btnDelete').addEventListener('click', () => {
      const name = $('#savedPlans').value;
      const saves = getSaves();
      if (!saves[name] || !confirm(`Delete saved plan "${name}"?`)) return;
      delete saves[name];
      writeJson(KEY_SAVES, saves);
      renderSaves();
      setStatus(`Deleted "${name}"`);
    });
    $('#btnNew').addEventListener('click', () => {
      if (!confirm('Start a new empty plan? Unsaved changes to the current plan will be lost.')) return;
      const fresh = defaultState();
      fresh.settings = state.settings;
      fresh.fertilizers = state.fertilizers;
      fresh.farm.groups = state.farm.groups.map((g) => Object.assign({}, g));
      fresh.farm.auto = Object.assign({}, state.farm.auto);
      fresh.farm.sprinklers = [];
      syncGrid(fresh.farm);
      fresh.name = 'New plan';
      loadState(fresh, 'Started a new plan');
    });
    $('#btnExport').addEventListener('click', () => {
      const data = JSON.stringify(Object.assign({}, state, { app: APP_ID, version: STATE_VERSION, exportedAt: new Date().toISOString() }), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${state.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'plan'}.coral-plan.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setStatus('Exported plan file');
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
        loadState(raw, `Imported "${raw.name || file.name}"`);
      };
      reader.onerror = () => setStatus('Import failed: could not read file', true);
      reader.readAsText(file);
    });
  }

  // ---------- Tabs & boot ----------

  function showTab(name) {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
    try { sessionStorage.setItem('coralIslandPlanner.tab', name); } catch (e) { /* ignore */ }
  }

  function renderData() {
    renderFarm();
    renderCompare();
    renderPlan();
    renderAssumptions();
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

  bindSettings();
  bindFarm();
  bindCompare();
  bindPlan();
  bindAssumptions();
  bindSaves();
  renderAll();
  let initialTab = 'farm';
  try { initialTab = sessionStorage.getItem('coralIslandPlanner.tab') || 'farm'; } catch (e) { /* ignore */ }
  showTab(initialTab);
  if (!storageOk) setStatus('Browser storage is unavailable here. Use Export/Import file to keep your plans.', true);
})();
