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
    return {
      app: APP_ID,
      version: STATE_VERSION,
      name: 'My plan',
      settings: { rank: 'F', seedUpgrade: 'basic', replant: true, reapplyFertilizer: true, flashAffectsRegrowth: false, farmTiles: 0 },
      compare: { season: 'spring', day: 1, tiles: 1, fertilizer: 'none', showLocked: false, sortKey: 'profitPerDay', sortDir: -1 },
      fertilizers: defaultFertilizers(),
      plantings: [],
      farm: { sprinklers: [], auto: defaultAuto() },
    };
  }

  function defaultAuto() {
    return { counts: { I: 0, II: 0, III: 0 }, sfh: true, fertilizer: 'none', goal: 'profit', coverAll: true };
  }

  function defaultSprinkler(type, name) {
    const t = D.SPRINKLERS.find((x) => x.id === type) || D.SPRINKLERS[2];
    return {
      id: newId(), name, type: t.id, tiles: t.tiles, sfh: true,
      seasons: Object.fromEntries(D.SEASONS.map((s) => [s, { cropId: '', fertilizer: 'none', fillerId: '' }])),
    };
  }

  function normalizeSprinkler(raw, i) {
    const sp = defaultSprinkler(raw.type, `Sprinkler ${i + 1}`);
    if (typeof raw.id === 'string') sp.id = raw.id;
    if (typeof raw.name === 'string' && raw.name.trim()) sp.name = raw.name.trim().slice(0, 40);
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
    for (const k of ['replant', 'reapplyFertilizer', 'flashAffectsRegrowth']) if (typeof rs[k] === 'boolean') s.settings[k] = rs[k];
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
    if (raw.farm && Array.isArray(raw.farm.sprinklers)) {
      s.farm.sprinklers = raw.farm.sprinklers.filter((x) => x && typeof x === 'object').slice(0, 500).map(normalizeSprinkler);
    }
    const ra = (raw.farm && raw.farm.auto) || {};
    const rcnt = ra.counts || {};
    for (const t of D.SPRINKLERS) s.farm.auto.counts[t.id] = clampInt(rcnt[t.id], 0, 200, 0);
    if (typeof ra.sfh === 'boolean') s.farm.auto.sfh = ra.sfh;
    if (typeof ra.coverAll === 'boolean') s.farm.auto.coverAll = ra.coverAll;
    if (D.FERTILIZERS.some((f) => f.id === ra.fertilizer)) s.farm.auto.fertilizer = ra.fertilizer;
    if (ra.goal === 'profit' || ra.goal === 'labor') s.farm.auto.goal = ra.goal;
    return s;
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
      flashAffectsRegrowth: state.settings.flashAffectsRegrowth,
    });
  }

  const options = (items, selected) => items.map(([v, label]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const seasonOptions = (sel) => options(D.SEASONS.map((s) => [s, cap(s)]), sel);
  const fertOptions = (sel) => options(D.FERTILIZERS.map((f) => [f.id, f.name]), sel);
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
    $('#setFlashRegrow').checked = state.settings.flashAffectsRegrowth;
    $('#setFarmTiles').value = state.settings.farmTiles;
  }

  function bindSettings() {
    const on = (sel, fn) => $(sel).addEventListener('change', (e) => { fn(e.target); persist(); renderData(); });
    on('#setRank', (t) => { state.settings.rank = t.value; });
    on('#setSeedUpgrade', (t) => { state.settings.seedUpgrade = t.value; });
    on('#setReplant', (t) => { state.settings.replant = t.checked; });
    on('#setReapply', (t) => { state.settings.reapplyFertilizer = t.checked; });
    on('#setFlashRegrow', (t) => { state.settings.flashAffectsRegrowth = t.checked; });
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
      flashAffectsRegrowth: state.settings.flashAffectsRegrowth,
      noWrap: true,
    };
  }

  // Scores a crop started on day 1 of `season`. Visits = days you must act: one SFH load per crop
  // (finisher seeds go in at the same time), or every plant/harvest day when tending by hand.
  function candidate(crop, season, opts, sfh) {
    const r = C.simulate(crop, Object.assign({ season, day: 1 }, opts));
    if (!r.harvestDays.length) return null;
    const filler = C.fillerOptions(r, allowedCrops(), opts)[0] || null;
    const gold = r.profit + (filler ? filler.r.profit : 0);
    const acts = (x) => new Set(x.plantDays.concat(x.harvestDays)).size;
    const visits = sfh ? 1 : acts(r) + (filler ? acts(filler.r) : 0);
    const score = state.farm.auto.goal === 'labor' ? gold / visits : gold / r.seasons.length;
    return { crop, r, filler, gold, visits, score };
  }

  // Candidates for a season, best first.
  function candidates(sp, season, fertId) {
    const opts = farmOpts(sp, fertId);
    return allowedCrops()
      .filter((c) => c.seasons.includes(season))
      .map((c) => candidate(c, season, opts, sp.sfh))
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
  }

  function bestFor(sp, season, fertId) {
    return candidates(sp, season, fertId)[0] || null;
  }

  // Builds sprinklers from the counts. Each season: every crop not already growing gets one
  // sprinkler (weakest crops on the smallest sprinklers, so the loss vs. the best crop is smallest),
  // then all remaining free sprinklers get the best crop. Multi-season crops block later seasons.
  function autoPlan() {
    const a = state.farm.auto;
    const sps = [];
    for (const t of D.SPRINKLERS.slice().reverse()) {
      for (let i = 1; i <= a.counts[t.id]; i++) {
        const sp = defaultSprinkler(t.id, `${t.id === 'I' ? 'Small' : t.id === 'II' ? 'Medium' : 'Large'} ${i}`);
        sp.sfh = a.sfh;
        for (const s of D.SEASONS) sp.seasons[s].fertilizer = a.fertilizer;
        sps.push(sp);
      }
    }
    const busy = new Map(); // sprinkler id -> { seasons, cropId } for carried crops
    const skipped = {};
    for (const season of D.SEASONS) {
      const carried = sps.filter((sp) => busy.has(sp.id) && busy.get(sp.id).seasons.includes(season));
      const growing = new Set(carried.map((sp) => busy.get(sp.id).cropId));
      const free = sps.filter((sp) => !carried.includes(sp)).sort((p, q) => p.tiles - q.tiles);
      const ref = { tiles: 1, sfh: a.sfh };
      const cands = candidates(ref, season, a.fertilizer);
      skipped[season] = [];
      if (!cands.length || !free.length) { free.forEach((sp) => busy.delete(sp.id)); continue; }
      let must = a.coverAll ? cands.filter((x) => !growing.has(x.crop.id)) : [];
      if (must.length > free.length) {
        skipped[season] = must.slice(free.length).map((x) => x.crop.name);
        must = must.slice(0, free.length);
      }
      const extra = free.length - must.length;
      const picks = must.concat(Array(extra).fill(cands[0]));
      picks.sort((x, y) => x.score - y.score);
      free.forEach((sp, i) => {
        const p = picks[i];
        const cfg = sp.seasons[season];
        cfg.cropId = p.crop.id;
        cfg.fillerId = p.filler ? p.filler.crop.id : '';
        busy.set(sp.id, { seasons: p.r.seasons.slice(1), cropId: p.crop.id });
      });
    }
    return { sps, skipped };
  }

  // One row per season: 'start' (crop planted this season), 'cont' (multi-season crop carried
  // over) or 'empty'. Profit is split by the season it happens in.
  function computeSprinkler(sp) {
    const rows = [];
    let carry = null;
    for (const season of D.SEASONS) {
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
      carry = { start: season, cfg, opts, r: C.simulate(crop, Object.assign({ season, day: 1 }, opts)) };
      rows.push(Object.assign({ season, kind: 'start' }, sliceRow(sp, carry, season)));
    }
    return rows;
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
    };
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
      const next = D.SEASONS[si + 1];
      const items = all.map(({ sp, rows }) => ({ sp, rows, row: rows.find((r) => r.season === season) }));
      const lines = [];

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
        lines.push(`<li class="g-plant"><span class="g-tag">Day 1</span> <b>${esc(row.r.crop.name)}</b> in ${count(g.length)} (${names(g)})${carries}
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

      return `<div class="guide-season"><h4>${cap(season)}</h4><ul>${lines.join('') || '<li class="hint">Nothing planned</li>'}</ul></div>`;
    }).join('');
    return `<details class="guide"${guideOpen ? ' open' : ''}><summary>Season guide: what to do and when</summary><div class="guide-grid">${cards}</div></details>`;
  }

  function renderFarm() {
    const sps = state.farm.sprinklers;
    if (!$('#farmAddType').innerHTML) $('#farmAddType').innerHTML = options(D.SPRINKLERS.map((t) => [t.id, t.name]), 'III');
    renderAuto();

    const all = sps.map((sp) => ({ sp, rows: computeSprinkler(sp) }));
    const totals = Object.fromEntries(D.SEASONS.map((s) => [s, 0]));
    const html = all.map(({ sp, rows }) => {
      rows.forEach((row) => { totals[row.season] += row.profit; });
      const year = rows.reduce((a, row) => a + row.profit, 0);
      const body = rows.map((row) => {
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
          fert = `<select data-sp-field="fertilizer" data-season="${row.season}">${fertOptions(cfg.fertilizer)}</select>`;
        }
        const harvest = row.kind === 'empty' ? '' : `${row.part.harvests}${row.days.length ? ` <span class="days">day ${row.days.join(', ')}</span>` : ''}`;
        const best = row.kind === 'cont' ? '' : `<button type="button" class="ghost small" data-sp-best="${row.season}" title="Pick the most profitable crop (and finisher) for this season">Best</button>`;
        return `<tr class="${row.kind}">
          <td class="season-cell">${cap(row.season)}</td>
          <td class="left">${crop}</td>
          <td>${fert}</td>
          <td class="left">${harvest}</td>
          <td class="left">${loadText(sp, row, rows)}</td>
          <td class="left filler">${fillerCell(sp, row)}</td>
          <td class="${signClass(row.profit)}">${row.kind === 'empty' ? '' : money(row.profit)}</td>
          <td>${best}</td>
        </tr>`;
      }).join('');
      return `<div class="sprinkler" data-sp="${esc(sp.id)}">
        <div class="sp-head">
          <input data-sp-field="name" type="text" maxlength="40" value="${esc(sp.name)}" aria-label="Sprinkler name">
          <select data-sp-field="type" aria-label="Sprinkler type">${options(D.SPRINKLERS.map((t) => [t.id, t.name]), sp.type)}</select>
          <label title="Watered tiles you actually plant (fewer if something blocks the area)">Tiles <input data-sp-field="tiles" type="number" min="1" max="80" value="${sp.tiles}"></label>
          <label title="Auto SFH plants, fertilizes and harvests every morning"><input data-sp-field="sfh" type="checkbox"${sp.sfh ? ' checked' : ''}> Auto SFH</label>
          <span class="grow"></span>
          <span class="sp-year">Year: <strong class="${signClass(year)}">${money(year)}</strong></span>
          <button type="button" class="small" data-sp-action="bestAll" title="Pick the best crop for every season">Best for all seasons</button>
          <button type="button" class="ghost small" data-sp-action="copy" title="Duplicate this sprinkler">Copy</button>
          <button type="button" class="ghost small" data-sp-action="delete" title="Remove this sprinkler">✕</button>
        </div>
        <div class="table-wrap"><table class="data farm">
          <thead><tr><th>Season</th><th>Crop</th><th>Fertilizer</th><th>Harvests</th><th>Load for season</th><th>Last days of season</th><th>Profit</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
      </div>`;
    }).join('');
    $('#farmList').innerHTML = html || '<p class="hint">Add your sprinklers above to start planning your farm.</p>';

    const tiles = sps.reduce((a, sp) => a + sp.tiles, 0);
    const year = D.SEASONS.reduce((a, s) => a + totals[s], 0);
    $('#farmSummary').innerHTML = sps.length
      ? `<table class="data narrow"><thead><tr><th>Sprinklers</th><th>Tiles</th>${D.SEASONS.map((s) => `<th>${cap(s)}</th>`).join('')}<th>Year</th></tr></thead>
        <tbody><tr><td>${sps.length}</td><td>${tiles}</td>${D.SEASONS.map((s) => `<td class="${signClass(totals[s])}">${money(totals[s])}</td>`).join('')}<td class="${signClass(year)}"><strong>${money(year)}</strong></td></tr></tbody></table>`
      : '';
    $('#farmGuide').innerHTML = renderGuide(all);
  }

  function renderAuto() {
    const a = state.farm.auto;
    if (!$('#autoFert').innerHTML) $('#autoFert').innerHTML = fertOptions(a.fertilizer);
    for (const t of D.SPRINKLERS) $(`#auto${t.id}`).value = a.counts[t.id];
    $('#autoSfh').checked = a.sfh;
    $('#autoCover').checked = a.coverAll;
    $('#autoFert').value = a.fertilizer;
    $('#autoGoal').value = a.goal;
  }

  function applyBest(sp, season) {
    const cfg = sp.seasons[season];
    const best = bestFor(sp, season, cfg.fertilizer);
    if (!best) { cfg.cropId = ''; cfg.fillerId = ''; return null; }
    cfg.cropId = best.crop.id;
    cfg.fillerId = best.filler ? best.filler.crop.id : '';
    return best;
  }

  function bindFarm() {
    const readAuto = () => {
      const a = state.farm.auto;
      for (const t of D.SPRINKLERS) a.counts[t.id] = clampInt($(`#auto${t.id}`).value, 0, 200, 0);
      a.sfh = $('#autoSfh').checked;
      a.coverAll = $('#autoCover').checked;
      a.fertilizer = $('#autoFert').value;
      a.goal = $('#autoGoal').value;
    };
    for (const id of ['#autoI', '#autoII', '#autoIII', '#autoSfh', '#autoCover', '#autoFert', '#autoGoal']) {
      $(id).addEventListener('change', () => { readAuto(); persist(); renderFarm(); });
    }
    $('#btnAutoPlan').addEventListener('click', () => {
      readAuto();
      const a = state.farm.auto;
      const total = D.SPRINKLERS.reduce((n, t) => n + a.counts[t.id], 0);
      if (!total) { setStatus('Enter how many sprinklers you have first'); return; }
      if (state.farm.sprinklers.length && !confirm('Replace your current sprinklers with a new plan?')) return;
      const { sps, skipped } = autoPlan();
      state.farm.sprinklers = sps;
      persist();
      renderFarm();
      const short = D.SEASONS.filter((s) => skipped[s].length).map((s) => `${cap(s)}: ${skipped[s].length}`);
      setStatus(short.length ? `Plan built. Not enough sprinklers to grow every crop (${short.join(', ')} left out)` : `Plan built for ${total} sprinklers`, !!short.length);
    });
    $('#farmGuide').addEventListener('toggle', (e) => { guideOpen = e.target.open; }, true);

    $('#btnFarmAdd').addEventListener('click', () => {
      const n = clampInt($('#farmAddCount').value, 1, 50, 1);
      const type = $('#farmAddType').value;
      for (let i = 0; i < n; i++) state.farm.sprinklers.push(defaultSprinkler(type, `Sprinkler ${state.farm.sprinklers.length + 1}`));
      persist();
      renderFarm();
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
      if (field === 'name') sp.name = t.value.trim().slice(0, 40) || sp.name;
      else if (field === 'type') {
        sp.type = t.value;
        sp.tiles = D.SPRINKLERS.find((x) => x.id === t.value).tiles;
      } else if (field === 'tiles') sp.tiles = clampInt(t.value, 1, 80, sp.tiles);
      else if (field === 'sfh') sp.sfh = t.checked;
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
          if (covered.includes(s)) continue;
          const best = applyBest(sp, s);
          covered = best ? C.lifeSeasons(best.crop, s, 0, true) : [];
        }
        setStatus(`${sp.name}: best crops picked`);
      } else if (btn.dataset.spAction === 'copy') {
        const copy = normalizeSprinkler(JSON.parse(JSON.stringify(sp)), 0);
        copy.id = newId();
        copy.name = `${sp.name} copy`.slice(0, 40);
        state.farm.sprinklers.splice(state.farm.sprinklers.indexOf(sp) + 1, 0, copy);
      } else if (btn.dataset.spAction === 'delete') {
        if (!confirm(`Remove ${sp.name}?`)) return;
        state.farm.sprinklers = state.farm.sprinklers.filter((x) => x !== sp);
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
    if (!$('#addFert').innerHTML) $('#addFert').innerHTML = fertOptions('none');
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
