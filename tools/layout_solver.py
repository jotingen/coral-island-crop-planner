"""Find the most crop tiles a farm area can water without scarecrows on sprinkler areas.

Requires OR-Tools:  python -m pip install ortools

Examples:
  python tools/layout_solver.py --width 40 --height 31 --sprinklers II --scarecrow 11
  python tools/layout_solver.py -W 40 -H 31 --sprinklers II,III --mode wiggle --scarecrow 19 --time 900
  python tools/layout_solver.py -W 20 -H 20 --sprinklers III --mode grid --json out.json --html out.html

Rules: sprinkler areas never overlap, scarecrows never sit on a sprinkler area, and every
watered crop tile is inside some scarecrow's square. Modes:
  free    sprinklers anywhere.
  grid    each sprinkler type is one aligned rectangle (rows/columns share an exact line).
  wiggle  each sprinkler type is one full rectangle that keeps A1/B2 labels: every sprinkler in
          column A is left of every one in column B (same for rows), but a column or row may
          stagger by up to --spread - 1 tiles.
"""
import argparse
import html
import json
import math
import sys

try:
    from ortools.sat.python import cp_model
except ImportError:
    sys.exit('OR-Tools is required: python -m pip install ortools')

SPRINKLERS = {'I': 1, 'II': 2, 'III': 4}  # radius: 3x3, 5x5, 9x9
COL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'


def column_name(index):
    name = ''
    while index >= 0:
        index, letter = divmod(index, 26)
        name = COL[letter] + name
        index -= 1
    return name


def tiles_of(t):
    return (2 * SPRINKLERS[t] + 1) ** 2 - 1


def build(W, H, types, SR, mode, spread, require_all=False, min_sprinklers=0):
    m = cp_model.CpModel()
    v = {}
    for t in types:
        r = SPRINKLERS[t]
        for cx in range(r, W - r):
            for cy in range(r, H - r):
                v[(t, cx, cy)] = m.NewBoolVar('')
    sc = {(x, y): m.NewBoolVar('') for x in range(W) for y in range(H)}
    cover = {c: [] for c in sc}
    crop = {c: [] for c in sc}
    for (t, cx, cy), b in v.items():
        r = SPRINKLERS[t]
        for x in range(cx - r, cx + r + 1):
            for y in range(cy - r, cy + r + 1):
                cover[(x, y)].append(b)
                if (x, y) != (cx, cy):
                    crop[(x, y)].append(b)
    for (x, y), s in sc.items():
        m.Add(sum(cover[(x, y)]) + s <= 1)
        if crop[(x, y)]:
            near = [sc[(i, j)] for i in range(max(0, x - SR), min(W, x + SR + 1))
                    for j in range(max(0, y - SR), min(H, y + SR + 1))]
            m.Add(sum(crop[(x, y)]) <= sum(near))
    labels = {}
    for t in types:
        r = SPRINKLERS[t]
        xs, ys = range(r, W - r), range(r, H - r)
        if mode == 'grid':
            d = 2 * r + 1
            cb = {x: m.NewBoolVar('') for x in xs}
            rb = {y: m.NewBoolVar('') for y in ys}
            for arr, rng in ((cb, xs), (rb, ys)):
                L = list(rng)
                for i in range(len(L)):
                    m.AddAtMostOne([arr[k] for k in L[i:i + d]])
            for x in xs:
                for y in ys:
                    b = v[(t, x, y)]
                    m.AddBoolAnd([cb[x], rb[y]]).OnlyEnforceIf(b)
                    m.AddBoolOr([cb[x].Not(), rb[y].Not(), b])
            for x in xs:
                m.AddBoolOr([cb[x].Not(), *rb.values()])
            for y in ys:
                m.AddBoolOr([rb[y].Not(), *cb.values()])
            labels[t] = ({(x, x): b for x, b in cb.items()}, {(y, y): b for y, b in rb.items()})
        elif mode == 'wiggle':
            def bands(rng):
                L = list(rng)
                return {(a, e): m.NewBoolVar('') for a in L for e in L if 0 <= e - a < spread}
            ix, iy = bands(xs), bands(ys)
            for iv, rng in ((ix, xs), (iy, ys)):
                for p in rng:
                    m.AddAtMostOne([b for (a, e), b in iv.items() if a <= p <= e])
            colsum = {x: sum(v[(t, x, y)] for y in ys) for x in xs}
            rowsum = {y: sum(v[(t, x, y)] for x in xs) for y in ys}
            for iv, sums in ((ix, colsum), (iy, rowsum)):
                for (a, e), b in iv.items():  # bands are tight around their sprinklers
                    m.Add(sums[a] >= 1).OnlyEnforceIf(b)
                    m.Add(sums[e] >= 1).OnlyEnforceIf(b)
            for x in xs:
                inx = [b for (a, e), b in ix.items() if a <= x <= e]
                for y in ys:
                    iny = [b for (a, e), b in iy.items() if a <= y <= e]
                    m.Add(v[(t, x, y)] <= sum(inx))
                    m.Add(v[(t, x, y)] <= sum(iny))
            for (a, e), bx in ix.items():  # full rectangle: one sprinkler per column x row
                for (c, f), by in iy.items():
                    win = [v[(t, x, y)] for x in range(a, e + 1) for y in range(c, f + 1)]
                    m.Add(sum(win) == 1).OnlyEnforceIf([bx, by])
            labels[t] = (ix, iy)
    total = sum(tiles_of(t) * b for (t, _, _), b in v.items())
    if require_all:
        for t in types:
            m.AddBoolOr([b for (kind, _, _), b in v.items() if kind == t])
    if min_sprinklers:
        m.Add(sum(v.values()) >= min_sprinklers)
    m.Maximize(total * (W * H + 1) - sum(sc.values()))
    return m, v, sc, labels


def solve(a):
    W, H, SR = a.width, a.height, a.scarecrow // 2
    m, v, sc, labels = build(W, H, a.sprinklers, SR, a.mode, a.spread, a.require_all, a.min_sprinklers)
    if a.hint:
        with open(a.hint, encoding='utf-8') as f:
            h = json.load(f)
        hs = {tuple(p) for p in h['sprinklers']}
        hc = {tuple(p) for p in h['scarecrows']}
        for k, b in v.items():
            m.AddHint(b, k in hs)
        for c, b in sc.items():
            m.AddHint(b, c in hc)
    s = cp_model.CpSolver()
    s.parameters.max_time_in_seconds = a.time
    s.parameters.num_workers = a.workers
    st = s.Solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        sys.exit(f'No layout found ({s.StatusName(st)}).')
    sps = [[t, x, y] for (t, x, y), b in v.items() if s.Value(b)]
    lab = {t: {'cols': sorted(list(k) for k, b in A.items() if s.Value(b)),
               'rows': sorted(list(k) for k, b in B.items() if s.Value(b))} for t, (A, B) in labels.items()}
    return {'width': W, 'height': H, 'scarecrow': a.scarecrow, 'mode': a.mode, 'spread': a.spread,
            'min_sprinklers': a.min_sprinklers,
            'status': s.StatusName(st), 'tiles': sum(tiles_of(t) for t, _, _ in sps),
            'upper_bound': math.ceil(s.BestObjectiveBound() / (W * H + 1)),
            'sprinklers': sps, 'scarecrows': [[x, y] for (x, y), b in sc.items() if s.Value(b)], 'labels': lab}


def verify(r):
    """Independent check of a result; returns (errors, tile owners, scarecrows, A1 names)."""
    W, H, SR = r['width'], r['height'], r['scarecrow'] // 2
    errs, owner, names = [], {}, {}
    for t, cx, cy in r['sprinklers']:
        rad = SPRINKLERS[t]
        for x in range(cx - rad, cx + rad + 1):
            for y in range(cy - rad, cy + rad + 1):
                if not (0 <= x < W and 0 <= y < H):
                    errs.append(f'sprinkler area outside field at {x},{y}')
                if (x, y) in owner:
                    errs.append(f'sprinkler areas overlap at {x},{y}')
                owner[(x, y)] = (t, cx, cy)
    scs = {tuple(p) for p in r['scarecrows']}
    errs += [f'scarecrow outside field at {(x, y)}' for x, y in scs if not (0 <= x < W and 0 <= y < H)]
    errs += [f'scarecrow on sprinkler area at {p}' for p in scs if p in owner]
    errs += [f'unprotected crop at {p}' for p, (t, cx, cy) in owner.items()
             if p != (cx, cy) and not any(abs(p[0] - a) <= SR and abs(p[1] - b) <= SR for a, b in scs)]
    if r['tiles'] != len(owner) - len(r['sprinklers']):
        errs.append('crop tile count does not match placements')
    if len(r['sprinklers']) < r.get('min_sprinklers', 0):
        errs.append(f"only {len(r['sprinklers'])} sprinklers, need {r['min_sprinklers']}")
    limit = 1 if r['mode'] == 'grid' else r['spread']
    if r['mode'] != 'free' and {t for t, _, _ in r['sprinklers']} - r['labels'].keys():
        errs.append('sprinkler type missing grid labels')
    for t, lb in r['labels'].items():
        cols, rows = lb['cols'], lb['rows']
        for iv in (cols, rows):
            errs += ['invalid label band' for a, b in iv if not 0 <= b - a < limit]
            errs += ['label bands overlap' for (_, b), (c, _) in zip(iv, iv[1:]) if c <= b]
        cell = set()
        for tt, x, y in r['sprinklers']:
            if tt != t:
                continue
            ci = [i for i, (a, b) in enumerate(cols) if a <= x <= b]
            ri = [j for j, (a, b) in enumerate(rows) if a <= y <= b]
            if len(ci) != 1 or len(ri) != 1 or (ci[0], ri[0]) in cell:
                errs.append(f'sprinkler {t} at {x},{y} has no unique label')
                continue
            cell.add((ci[0], ri[0]))
            names[(t, x, y)] = f'{column_name(ci[0])}{ri[0] + 1}'
        if len(cell) != len(cols) * len(rows):
            errs.append(f'Sprinkler {t} grid is not a full rectangle')
    return errs, owner, scs, names


def text_map(r, owner, scs):
    g = [['.'] * r['width'] for _ in range(r['height'])]
    mark = {'I': '1', 'II': '2', 'III': '3'}
    for (x, y), (t, cx, cy) in owner.items():
        g[y][x] = 'X' if (x, y) == (cx, cy) else mark[t]
    for x, y in scs:
        g[y][x] = 'S'
    return '\n'.join(''.join(row) for row in g)


def html_map(r, owner, scs, names, summary):
    color = {'I': '#e7d27c', 'II': '#8fcb88', 'III': '#7db9e6'}
    cells = []
    for y in range(r['height']):
        for x in range(r['width']):
            style, lab = '', ''
            if (x, y) in scs:
                style, lab = 'background:#e0662b;color:#fff', 'S'
            elif (x, y) in owner:
                t, cx, cy = owner[(x, y)]
                if (x, y) == (cx, cy):
                    style, lab = 'background:#245;color:#fff', names.get((t, cx, cy), '')
                else:
                    shade = ';filter:brightness(.88)' if ((cx + cy) // (2 * SPRINKLERS[t] + 1)) % 2 else ''
                    style = f'background:{color[t]}{shade}'
            cells.append(f'<i style="{style}">{html.escape(lab)}</i>')
    return f"""<!doctype html><meta charset=utf-8><title>Sprinkler layout</title>
<style>body{{font-family:system-ui;margin:20px}}.map{{display:grid;grid-template-columns:repeat({r['width']},16px);grid-auto-rows:16px;gap:1px;background:#ddd;width:max-content}}
.map i{{font:bold 8px/16px system-ui;text-align:center;font-style:normal;background:#f6f1e7}}</style>
<p>{html.escape(summary)}</p><p>Yellow/green/blue = Sprinkler I/II/III area, dark = sprinkler (A1 label in grid modes), orange S = scarecrow.</p>
<div class=map>{''.join(cells)}</div><pre>{html.escape(text_map(r, owner, scs))}</pre>"""


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('-W', '--width', type=int, required=True, help='field width in tiles')
    p.add_argument('-H', '--height', type=int, required=True, help='field height in tiles')
    p.add_argument('--sprinklers', default='II', help='allowed types: comma-separated I, II, III')
    p.add_argument('--require-all', action='store_true', help='use at least one sprinkler of every listed type')
    p.add_argument('--min-sprinklers', type=int, default=0,
                   help="use at least this many sprinklers (22 lets auto-plan grow every crop at rank B+)")
    p.add_argument('--mode', choices=['free', 'grid', 'wiggle'], default='free')
    p.add_argument('--scarecrow', type=int, default=11, help='scarecrow square size: 5, 11 or 19 (any odd number)')
    p.add_argument('--spread', type=int, default=5, help='wiggle mode: max tiles a column/row may span (stagger = spread-1)')
    p.add_argument('--time', type=float, default=300, help='solver time limit in seconds')
    p.add_argument('--workers', type=int, default=8, help='solver threads')
    p.add_argument('--hint', help='JSON from an earlier run to start from (e.g. an 11x11 result for a 19x19 run)')
    p.add_argument('--json', help='save the result as JSON')
    p.add_argument('--html', help='save a coloured map as HTML')
    a = p.parse_args()
    a.sprinklers = list(dict.fromkeys(t.strip().upper() for t in a.sprinklers.split(',')))
    if any(t not in SPRINKLERS for t in a.sprinklers):
        p.error('--sprinklers must be a comma-separated list of I, II or III')
    if a.min_sprinklers < 0:
        p.error('--min-sprinklers cannot be negative')
    if min(a.width, a.height, a.spread, a.workers) < 1 or not math.isfinite(a.time) or a.time <= 0:
        p.error('width, height, spread, workers and time must be positive')
    if a.scarecrow < 1 or a.scarecrow % 2 == 0:
        p.error('--scarecrow must be a positive odd number')
    r = solve(a)
    errs, owner, scs, names = verify(r)
    if errs:
        sys.exit(f'Layout check failed: {errs[0]}')
    count = {t: sum(1 for s in r['sprinklers'] if s[0] == t) for t in a.sprinklers}
    proven = r['status'] == 'OPTIMAL' or r['tiles'] >= r['upper_bound']
    shape = '; '.join(f"{t} grid {len(l['cols'])}x{len(l['rows'])}" for t, l in r['labels'].items() if l['cols'])
    summary = (f"{a.width}x{a.height} {a.mode}, {a.scarecrow}x{a.scarecrow} scarecrow: {r['tiles']} crop tiles "
               f"({'proven best' if proven else 'best found, upper bound ' + str(r['upper_bound'])}), "
               f"sprinklers {', '.join(f'{n} x {t}' for t, n in count.items() if n) or 'none'}, {len(scs)} scarecrows"
               f"{'; ' + shape if shape else ''}; verified")
    print(summary)
    print(text_map(r, owner, scs))
    if a.json:
        with open(a.json, 'w', encoding='utf-8') as f:
            json.dump(r, f)
    if a.html:
        with open(a.html, 'w', encoding='utf-8') as f:
            f.write(html_map(r, owner, scs, names, summary))


if __name__ == '__main__':
    main()
