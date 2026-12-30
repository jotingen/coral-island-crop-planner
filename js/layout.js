// Fast sprinkler layouts for a rectangular plot, built from aligned sprinkler blocks.
// Each block is one strict grid of one sprinkler type. One axis of a block is packed tight; the other
// gets 1-tile lanes (and edge margins) so every crop tile is within a scarecrow's reach of an empty
// tile. That makes coverage a 1D question per block, so a plot is solved in milliseconds instead of
// running a full optimizer. Layouts are one or two blocks, or any number of full-width bands stacked
// along one axis (found by a bounded branch-and-bound), and scarecrows are then placed on empty
// tiles, lined up in rows and columns where possible. Results are good, not guaranteed optimal.
(function (root) {
  const RADIUS = { I: 1, II: 2, III: 4 };
  const span = (t) => 2 * RADIUS[t] + 1;
  const cropTiles = (t) => span(t) * span(t) - 1;

  // n strips of width d along one axis. open[0]/open[1]: the tile just before/after is empty.
  // A run of strips between two empty tiles may be 2*sr long, between an empty tile and a wall sr long.
  // Returns strip start offsets and the run length, using as few lanes as possible; null if impossible.
  function cover1d(n, d, sr, openStart, openEnd) {
    const inner = Math.floor((2 * sr) / d);
    const wall = Math.floor(sr / d);
    const cap0 = openStart ? inner : wall;
    const capEnd = openEnd ? inner : wall;
    let bands = null;
    if (openStart && openEnd && n <= inner) bands = [n];
    else if (openStart !== openEnd && n <= wall) bands = [n];
    else if (inner > 0) {
      for (let lanes = 1; ; lanes++) {
        if (cap0 + (lanes - 1) * inner + capEnd < n) continue;
        bands = [];
        let left = n;
        for (let i = 0; i <= lanes; i++) {
          const cap = i === 0 ? cap0 : i === lanes ? capEnd : inner;
          const k = i === lanes ? left : Math.min(cap, left);
          bands.push(k);
          left -= k;
        }
        break;
      }
    }
    if (!bands) return null;
    const starts = [];
    let pos = 0;
    bands.forEach((k, i) => {
      for (let j = 0; j < k; j++, pos += d) starts.push(pos);
      if (i < bands.length - 1) pos += 1;
    });
    return { starts, len: pos };
  }

  const tight = (n, d) => ({ starts: Array.from({ length: n }, (_, i) => i * d), len: n * d });

  // Most strips that fit in `room` along a covered axis, with optional 1-tile margins either side.
  function bestCovered(room, d, sr) {
    let best = null;
    for (let n = Math.floor(room / d); n >= 1 && !best; n--) {
      for (const [a, b] of [[1, 1], [1, 0], [0, 1], [0, 0]]) {
        const c = cover1d(n, d, sr, !!a, !!b);
        if (c && c.len + a + b <= room) { best = { n, starts: c.starts.map((s) => s + a), len: c.len + a + b }; break; }
      }
    }
    return best;
  }

  // Candidate block shapes along the stacking axis (y) for one type, given its x layout.
  function stackOptions(t, W, H, sr) {
    const d = span(t);
    const out = [];
    const maxY = Math.floor(H / d);
    const cx = bestCovered(W, d, sr);
    // x covered by lanes, y packed tight.
    if (cx) for (let ny = 1; ny <= maxY; ny++) out.push({ t, xs: cx.starts, ny, height: () => tight(ny, d) });
    // x packed tight, y covered by lanes (needs open rows above/below or its own lanes).
    const nx = Math.floor(W / d);
    if (nx) {
      const off = Math.floor((W - nx * d) / 2);
      const xs = tight(nx, d).starts.map((s) => s + off);
      for (let ny = 1; ny <= maxY; ny++) {
        out.push({ t, xs, ny, height: (o0, o1) => cover1d(ny, d, sr, o0, o1) });
        out.push({ t, xs, ny, height: () => tight(ny, d) }); // relies on a neighbour's lanes
      }
    }
    return out;
  }

  // Layouts made of one block, or two blocks stacked top/bottom, in a W x H plot (y = stacking axis).
  function stacked(W, H, types, sr, maxGroups) {
    const found = [];
    const opts = types.flatMap((t) => stackOptions(t, W, H, sr));
    const fits = (o, o0, o1, room) => {
      const h = o.height(o0, o1);
      return h && h.len <= room ? h : null;
    };
    for (const a of opts) {
      for (const top of [0, 1]) {
        for (const bot of [0, 1]) {
          const ha = fits(a, !!top, !!bot, H - top - bot);
          if (ha) found.push([{ o: a, y0: top, ys: ha.starts }]);
        }
        if (maxGroups === 1) continue;
        for (const b of opts) {
          if (a.t === b.t && a.xs.length === b.xs.length && a.xs[0] === b.xs[0]) continue; // same as one taller block
          for (const gap of [0, 1]) {
            for (const bot of [0, 1]) {
              const ha = fits(a, !!top, !!gap, H);
              if (!ha) continue;
              const hb = fits(b, !!gap, !!bot, H - top - ha.len - gap - bot);
              if (hb) found.push([{ o: a, y0: top, ys: ha.starts }, { o: b, y0: top + ha.len + gap, ys: hb.starts }]);
            }
          }
        }
      }
    }
    return found.map((blocks) => blocks.map(({ o, y0, ys }) => ({
      type: o.t, xs: o.xs, ys: ys.map((y) => y + y0),
    })));
  }

  // Layouts made of any number of full-width bands stacked along y, each band one type with a fixed x
  // pattern (lanes or tight), separated by optional empty rows. Branch-and-bound on crop tiles above
  // `floor`, with a node limit so large plots stay fast. Final coverage is checked later.
  function banded(W, H, types, sr, floor, limit, maxGroups) {
    const opts = [];
    for (const t of types) {
      const d = span(t);
      const cx = bestCovered(W, d, sr);
      const nx = Math.floor(W / d);
      const pats = [];
      if (cx) pats.push(cx.starts);
      if (nx && (!cx || cx.n !== nx || cx.len !== nx * d)) {
        const off = Math.floor((W - nx * d) / 2);
        pats.push(tight(nx, d).starts.map((s) => s + off));
      }
      for (const xs of pats) {
        const used = xs.length * d;
        opts.push({ t, d, xs, perRow: (xs.length * cropTiles(t)) / d, full: used === W, key: t + xs.join(',') });
      }
    }
    if (!opts.length) return [];
    const maxRow = Math.max(...opts.map((o) => o.perRow));
    const out = [];
    let nodes = 0;
    const seq = [];
    // run: consecutive rows with no empty tile; walled: that run touches the top edge.
    function dfs(y, tiles, run, walled, prevEmpty, prevKey, groups) {
      if (++nodes > limit) return;
      if (tiles + (H - y) * maxRow < floor) return;
      if (seq.length && run <= (y === H ? sr : 2 * sr) && !(walled && y === H && run > 0 && H > sr)) {
        if (tiles >= floor) out.push(seq.map((s) => ({ ...s })));
      }
      if (y >= H) return;
      if (!prevEmpty) {
        seq.push({ gap: true });
        dfs(y + 1, tiles, 0, false, true, prevKey, groups);
        seq.pop();
      }
      for (const o of opts) {
        const samePattern = o.key === prevKey;
        // Identical bands separated by one empty row merge into a single grid below.
        if (samePattern && !prevEmpty) continue;
        const nextGroups = groups + (samePattern ? 0 : 1);
        if (nextGroups > maxGroups) continue;
        for (let ny = 1; y + ny * o.d <= H; ny++) {
          const h = ny * o.d;
          const r = o.full ? run + h : 0;
          if (o.full && r > (walled ? sr : 2 * sr)) break;
          seq.push({ o, y, ny });
          dfs(y + h, tiles + ny * o.d * o.perRow, r, o.full ? walled : false, false, o.key, nextGroups);
          seq.pop();
        }
      }
    }
    dfs(0, 0, 0, true, true, null, 0);
    return out.map((s) => {
      const blocks = [];
      let last = null;
      for (const b of s) {
        if (b.gap) continue;
        const ys = Array.from({ length: b.ny }, (_, i) => b.y + i * b.o.d);
        if (last && last.key === b.o.key && b.y - (last.ys[last.ys.length - 1] + b.o.d) <= 1) last.ys.push(...ys);
        else blocks.push((last = { key: b.o.key, type: b.o.t, xs: b.o.xs, ys }));
      }
      return blocks.map(({ type, xs, ys }) => ({ type, xs, ys }));
    });
  }

  // Fill a grid: 0 empty, 1 crop, 2 sprinkler. Returns null if blocks overlap or leave the plot.
  function paint(W, H, blocks) {
    const g = new Uint8Array(W * H);
    for (const b of blocks) {
      const d = span(b.type), r = RADIUS[b.type];
      for (const x0 of b.xs) for (const y0 of b.ys) {
        if (x0 < 0 || y0 < 0 || x0 + d > W || y0 + d > H) return null;
        for (let y = y0; y < y0 + d; y++) for (let x = x0; x < x0 + d; x++) {
          if (g[y * W + x]) return null;
          g[y * W + x] = x === x0 + r && y === y0 + r ? 2 : 1;
        }
      }
    }
    return g;
  }

  // Every crop tile has an empty tile within reach (2D prefix sums over empty tiles).
  function coverable(W, H, g, sr) {
    const P = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      P[(y + 1) * (W + 1) + x + 1] = (g[y * W + x] ? 0 : 1) + P[y * (W + 1) + x + 1] + P[(y + 1) * (W + 1) + x] - P[y * (W + 1) + x];
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (g[y * W + x] !== 1) continue;
      const x0 = Math.max(0, x - sr), x1 = Math.min(W, x + sr + 1), y0 = Math.max(0, y - sr), y1 = Math.min(H, y + sr + 1);
      if (!(P[y1 * (W + 1) + x1] - P[y0 * (W + 1) + x1] - P[y1 * (W + 1) + x0] + P[y0 * (W + 1) + x0])) return false;
    }
    return true;
  }

  // Scarecrow placement on empty tiles. Returns scarecrow tile indexes, or null if some crop tile
  // can't be protected. `allowed` optionally limits scarecrows to tiles inside an irregular area.
  // Two placements are tried: fewer scarecrows wins, then fewer distinct rows and columns.
  // - aligned: sweeps the plot top to bottom, left to right; for the first unprotected crop tile it puts a
  //   scarecrow as far down-right as still reaches it (on an empty tile), favouring rows and columns other
  //   scarecrows already use, so they line up in a regular grid where the lanes allow;
  // - greedy: repeatedly takes the spot that protects the most unprotected crop tiles.
  // Either way, scarecrows that end up redundant are dropped.
  function scarecrows(W, H, g, sr, allowed) {
    const crops = [];
    for (let i = 0; i < g.length; i++) if (g[i] === 1) crops.push(i);
    const near = (i, fn) => {
      const x = i % W, y = (i - x) / W;
      for (let yy = Math.max(0, y - sr); yy <= Math.min(H - 1, y + sr); yy++)
        for (let xx = Math.max(0, x - sr); xx <= Math.min(W - 1, x + sr); xx++) fn(yy * W + xx);
    };
    const free = (i) => !g[i] && (!allowed || allowed[i]);
    const prune = (list) => {
      const hits = new Int32Array(W * H);
      for (const s of list) near(s, (j) => { if (g[j] === 1) hits[j]++; });
      return list.filter((s) => {
        let needed = false;
        near(s, (j) => { if (g[j] === 1 && hits[j] === 1) needed = true; });
        if (!needed) near(s, (j) => { if (g[j] === 1) hits[j]--; });
        return needed;
      });
    };

    const aligned = () => {
      const need = new Uint8Array(W * H);
      for (const i of crops) need[i] = 1;
      const xs = new Set(), ys = new Set(), chosen = [];
      for (const c of crops) {
        if (!need[c]) continue;
        const cx = c % W, cy = (c - cx) / W;
        const tx = Math.min(W - 1, cx + sr), ty = Math.min(H - 1, cy + sr);
        let best = -1, bestScore = Infinity;
        near(c, (s) => {
          if (!free(s)) return;
          const x = s % W, y = (s - x) / W;
          // Distance from the ideal down-right spot, less a bonus for sharing a row or column.
          const score = Math.abs(tx - x) + Math.abs(ty - y) - (xs.has(x) ? sr : 0) - (ys.has(y) ? sr : 0);
          if (score < bestScore) { bestScore = score; best = s; }
        });
        if (best < 0) return null;
        chosen.push(best);
        xs.add(best % W); ys.add(Math.floor(best / W));
        near(best, (j) => { need[j] = 0; });
      }
      return prune(chosen);
    };

    const greedy = () => {
      const need = new Int32Array(W * H);
      for (const i of crops) need[i] = 1;
      const spots = [];
      for (let i = 0; i < g.length; i++) {
        if (!free(i)) continue;
        let any = false;
        near(i, (j) => { if (g[j] === 1) any = true; });
        if (any) spots.push(i);
      }
      let left = crops.length;
      const chosen = [];
      while (left > 0) {
        let best = -1, bestN = 0;
        for (const s of spots) {
          let n = 0;
          near(s, (j) => { n += need[j]; });
          if (n > bestN) { bestN = n; best = s; }
        }
        if (best < 0) return null;
        chosen.push(best);
        near(best, (j) => { if (need[j]) { need[j] = 0; left--; } });
      }
      return prune(chosen);
    };

    const a = aligned();
    if (!a) return null;
    const b = greedy();
    const lines = (list) => new Set(list.map((s) => s % W)).size + new Set(list.map((s) => Math.floor(s / W))).size;
    return b && (b.length < a.length || (b.length === a.length && lines(b) < lines(a))) ? b : a;
  }
  const transpose = (blocks) => blocks.map((b) => ({ type: b.type, xs: b.ys, ys: b.xs }));

  // opts: { types: ['II','III'], scarecrow: 11, minSprinklers: 22, maxGroups, maxChecks: 60 }
  function solve(W, H, opts = {}) {
    const types = (opts.types || ['II', 'III']).filter((t) => RADIUS[t]);
    const scare = opts.scarecrow || 11;
    const sr = Math.floor(scare / 2);
    const minSp = opts.minSprinklers || 0;
    if (opts.maxGroups != null && (!Number.isSafeInteger(opts.maxGroups) || opts.maxGroups < 1)) {
      throw new RangeError('maxGroups must be a positive integer');
    }
    const maxGroups = opts.maxGroups ?? Infinity;
    const seen = new Set();
    const cands = [];
    const add = (blocks) => {
      const key = JSON.stringify(blocks);
      if (seen.has(key)) return;
      seen.add(key);
      const sprinklers = blocks.reduce((s, b) => s + b.xs.length * b.ys.length, 0);
      const tiles = blocks.reduce((s, b) => s + b.xs.length * b.ys.length * cropTiles(b.type), 0);
      cands.push({ blocks, sprinklers, tiles });
    };
    stacked(W, H, types, sr, maxGroups).forEach(add);
    stacked(H, W, types, sr, maxGroups).forEach((b) => add(transpose(b)));
    const enough = (c) => c.sprinklers >= minSp;
    const maxChecks = opts.maxChecks || 60;
    const pick = () => {
      cands.sort((a, b) => enough(b) - enough(a) || b.tiles - a.tiles || a.sprinklers - b.sprinklers);
      let best = null, checks = 0;
      for (const c of cands) {
        if (best && (c.tiles < best.tiles || enough(c) !== enough(best))) break;
        if (c.bad) continue;
        const g = paint(W, H, c.blocks);
        if (!g || !coverable(W, H, g, sr)) { c.bad = true; continue; }
        if (checks++ >= maxChecks && best) break;
        const sc = c.sc || (c.sc = scarecrows(W, H, g, sr));
        if (!sc) { c.bad = true; continue; }
        if (!best || sc.length < best.scarecrows.length) best = { ...c, grid: g, scarecrows: sc };
      }
      return best;
    };
    let best = pick();
    const floor = best && enough(best) ? best.tiles : 0;
    const limit = opts.nodeLimit || 200000;
    banded(W, H, types, sr, floor, limit, maxGroups).forEach(add);
    banded(H, W, types, sr, floor, limit, maxGroups).forEach((b) => add(transpose(b)));
    best = pick();
    if (!best) return null;
    return {
      width: W, height: H, scarecrow: scare, tiles: best.tiles, sprinklers: best.sprinklers,
      enough: best.sprinklers >= minSp, minSprinklers: minSp,
      groups: best.blocks.map((b) => ({ type: b.type, cols: b.xs.length, rows: b.ys.length, xs: b.xs, ys: b.ys })),
      scarecrows: best.scarecrows.map((i) => [i % W, Math.floor(i / W)]),
      grid: best.grid,
    };
  }

  // Split a mask into rectangles: runs of filled tiles per row, stacked while the run repeats.
  function slabs(W, H, mask) {
    const open = new Map(), out = [];
    for (let y = 0; y <= H; y++) {
      const runs = new Set();
      for (let x = 0; y < H && x < W;) {
        if (!mask[y * W + x]) { x++; continue; }
        const a = x;
        while (x < W && mask[y * W + x]) x++;
        runs.add(`${a},${x}`);
      }
      for (const [k, p] of open) if (!runs.has(k)) { out.push(p); open.delete(k); }
      for (const k of runs) if (!open.has(k)) {
        const [a, b] = k.split(',').map(Number);
        open.set(k, { x: a, y, w: b - a, h: 0 });
      }
      for (const p of open.values()) p.h++;
    }
    return out;
  }

  // Rasterise boxes [{ x, y, w, h, cut }] in order (cut removes tiles) over their bounding box.
  function areaMask(boxes) {
    const adds = boxes.filter((b) => !b.cut && b.w > 0 && b.h > 0);
    if (!adds.length) return null;
    const X0 = Math.min(...adds.map((b) => b.x)), Y0 = Math.min(...adds.map((b) => b.y));
    const W = Math.max(...adds.map((b) => b.x + b.w)) - X0, H = Math.max(...adds.map((b) => b.y + b.h)) - Y0;
    const mask = new Uint8Array(W * H);
    for (const b of boxes) {
      for (let y = Math.max(0, b.y - Y0); y < Math.min(H, b.y + b.h - Y0); y++)
        for (let x = Math.max(0, b.x - X0); x < Math.min(W, b.x + b.w - X0); x++) mask[y * W + x] = b.cut ? 0 : 1;
    }
    return { x: X0, y: Y0, width: W, height: H, mask, area: mask.reduce((s, v) => s + v, 0) };
  }

  // Plan an irregular area from areaMask() boxes. The area is split into rectangles that are
  // solved separately, then scarecrows are placed over the whole area so neighbouring pieces
  // can share them. opts as for solve().
  function solveArea(boxes, opts = {}) {
    const m = areaMask(boxes);
    if (!m || !m.area) return null;
    const { x: X0, y: Y0, width: W, height: H, mask, area } = m;
    const scare = opts.scarecrow || 11, sr = Math.floor(scare / 2);
    const minSp = opts.minSprinklers || 0;
    if (opts.maxGroups != null && (!Number.isSafeInteger(opts.maxGroups) || opts.maxGroups < 1)) {
      throw new RangeError('maxGroups must be a positive integer');
    }
    const tmask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tmask[x * H + y] = mask[y * W + x];
    const splits = [slabs(W, H, mask), slabs(H, W, tmask).map((p) => ({ x: p.y, y: p.x, w: p.h, h: p.w }))];
    // Each piece offers solutions for 1..n groups; a knapsack over the group budget picks the
    // combination with the most crop tiles, so one big piece can't starve the others.
    const plan = (pieces, shares) => {
      const budget = opts.maxGroups ?? Infinity;
      const options = [];
      for (const p of pieces) {
        if (p.w < 3 || p.h < 3) continue;
        const min = shares ? Math.ceil(minSp * p.w * p.h / area) : 0;
        const run = (limit) => solve(p.w, p.h, { ...opts, minSprinklers: min, maxGroups: limit });
        const free = run(undefined);
        if (!free) continue;
        const byCount = new Map([[free.groups.length, free]]);
        if (Number.isFinite(budget)) {
          for (let k = Math.min(budget, free.groups.length - 1); k >= 1; k--) {
            const r = run(k);
            if (r && !byCount.has(r.groups.length)) byCount.set(r.groups.length, r);
          }
        }
        options.push({ p, list: [...byCount.values()].filter((r) => r.groups.length <= budget) });
      }
      const cap = Number.isFinite(budget) ? budget : options.reduce((s, o) => s + Math.max(0, ...o.list.map((r) => r.groups.length)), 0);
      const better = (a, b) => !b || a.tiles > b.tiles || (a.tiles === b.tiles && a.sp > b.sp);
      let dp = Array.from({ length: cap + 1 }, (_, k) => (k === 0 ? { tiles: 0, sp: 0, picks: [] } : null));
      for (const o of options) {
        const next = dp.slice();
        dp.forEach((s, used) => {
          if (!s) return;
          for (const r of o.list) {
            const k = used + r.groups.length;
            if (k > cap) continue;
            const c = { tiles: s.tiles + r.tiles, sp: s.sp + r.sprinklers, picks: [...s.picks, { p: o.p, r }] };
            if (better(c, next[k])) next[k] = c;
          }
        });
        dp = next;
      }
      let chosen = null;
      for (const s of dp) if (s && better(s, chosen)) chosen = s;
      const groups = [];
      for (const { p, r } of chosen.picks) {
        for (const g of r.groups) groups.push({ ...g, xs: g.xs.map((v) => v + p.x), ys: g.ys.map((v) => v + p.y) });
      }
      const grid = paint(W, H, groups);
      const sc = grid && scarecrows(W, H, grid, sr, mask);
      if (!sc) return null;
      const sprinklers = groups.reduce((s, g) => s + g.cols * g.rows, 0);
      const tiles = groups.reduce((s, g) => s + g.cols * g.rows * cropTiles(g.type), 0);
      return { groups, grid, sc, sprinklers, tiles, pieces: pieces.length, enough: sprinklers >= minSp };
    };
    let best = null;
    for (const pieces of splits) for (const shares of minSp ? [false, true] : [false]) {
      const c = plan(pieces, shares);
      if (c && (!best || (c.enough - best.enough || c.tiles - best.tiles || best.sc.length - c.sc.length) > 0)) best = c;
    }
    if (!best || !best.groups.length) return null;
    return {
      width: W, height: H, x: X0, y: Y0, mask, area, pieces: best.pieces, scarecrow: scare,
      tiles: best.tiles, sprinklers: best.sprinklers, enough: best.enough, minSprinklers: minSp,
      groups: best.groups, scarecrows: best.sc.map((i) => [i % W, Math.floor(i / W)]), grid: best.grid,
    };
  }

  function preferFewerGroups(baseline, solveWithLimit) {
    const minTiles = Math.ceil(baseline.tiles * 95 / 100);
    for (let limit = 1; limit < baseline.groups.length; limit++) {
      const candidate = solveWithLimit(limit);
      if (candidate && candidate.tiles >= minTiles && (!baseline.enough || candidate.enough)) return candidate;
    }
    return baseline;
  }

  // Independent check: no overlap, inside the plot, every crop tile protected.
  function verify(res) {
    const { width: W, height: H, mask } = res;
    const g = paint(W, H, res.groups.map((b) => ({ type: b.type, xs: b.xs, ys: b.ys })));
    if (!g) return 'sprinkler areas overlap or leave the plot';
    if (mask) for (let i = 0; i < g.length; i++) if (g[i] && !mask[i]) return `sprinkler area outside the selection at ${i % W},${Math.floor(i / W)}`;
    const sr = Math.floor(res.scarecrow / 2);
    for (const [x, y] of res.scarecrows) {
      if (g[y * W + x]) return `scarecrow on a sprinkler area at ${x},${y}`;
      if (mask && !mask[y * W + x]) return `scarecrow outside the selection at ${x},${y}`;
    }
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== 1) continue;
      const x = i % W, y = Math.floor(i / W);
      if (!res.scarecrows.some(([a, b]) => Math.abs(a - x) <= sr && Math.abs(b - y) <= sr)) return `unprotected crop at ${x},${y}`;
    }
    return '';
  }

  const api = { solve, solveArea, preferFewerGroups, areaMask, verify, cover1d, RADIUS, cropTiles };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CILayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
