# Coral Island Crop Planner

A browser-only planner for Coral Island crops and fertilizer. No server, install, or build step.

## Use it

Open `index.html` in your browser by double-clicking it.

- **My farm**: describe your sprinklers as one or more **groups**. Each group is a rectangle (columns × rows) of one sprinkler type, for example a 3×3 of Sprinkler III plus a 4×2 of Sprinkler II. Sprinklers I/II/III water 8/24/80 tiles; Lumina sprinklers are the same.
  - Sprinklers are named by position: column letter + row number (B3 = 2nd column, 3rd row). With several groups the group number comes first (2-B3).
  - **Farm map** draws each group as a grid. Pick a season to see each sprinkler's crop, its SFH slots left to right, harvest days, finisher switch day, what carries over, and profit. **Year** shows all four seasons per sprinkler. Click a sprinkler to see it in **Sprinkler details**. Each cell has an **on/off** switch: turn a sprinkler off when that spot isn't usable (odd farm shapes, paths, buildings). Off sprinklers are hatched, get no crops, and are left out of the plan, totals and shopping lists. Switch **Bulk** to **Day by day** to get a tab for each day something is planted that season: each sprinkler shows the seeds and fertilizer it takes that day (load or top up its SFH), with idle sprinklers greyed out. **Bulk: rest of season** flips a day's view to everything still needed from that day to the end of the season, so you can buy it in one trip.
  - **Sprinkler details** lists each sprinkler's crop, fertilizer, seeds and harvests per season. It's read-only: crops come from the auto-plan, and every sprinkler uses its group's type and the farm's Auto SFH setting.
  - Multi-season crops such as Hot pepper carry into the next season automatically.
  - **Last days of season**: when a single-harvest crop's last cycle ends before day 28, the planner lists faster crops that can still mature in the remaining days, with the best one marked.
  - **Load for season** shows how many seeds and fertilizers to put in the sprinkler. With **Auto SFH**, put exactly that many main seeds in the leftmost slot and the finisher seeds in a later slot. The SFH uses the leftmost in-season seeds first, so it switches over by itself when the main seeds run out.
  - Auto SFH replants and fertilizes every fresh seed, so SFH sprinklers always replant and re-apply fertilizer. Sprinklers without SFH follow the global settings.
  - **Auto-plan** fills every switched-on sprinkler in every group. The plan rebuilds itself whenever you change the farm, settings or options; any notes (crops left out, minimums not met, gold too short) appear in the Auto-plan card.
    - With **Grow every crop each season** on, every crop available at your rank gets at least one sprinkler each season. A crop still growing from last season counts. These go on your smallest sprinklers, starting from the far end; every other sprinkler gets the best crop, in a block around the **Fill nearest to** spot of each group (top-left A1, top center, center or bottom center; pick where your farmhouse or path is). The best crop is skipped when growing it on every other sprinkler would carry too many into the next season (for example Hot pepper from Summer into Fall) and leave no room for that season's crops; the next best crop is used instead. If no combination fits, auto-plan says so, names the crops left out ("Not grown") and gives the fewest sprinklers needed. At Fertilizer II with Bronze seeds that is 6 at rank F, 12 at E, 19 at D, 21 at C and 22 at B, A and S.
    - **Layout mode**:
      - *Most gold* ranks crops by profit per season.
      - *Gold per visit* divides by the days you must act: one load per crop with SFH, every plant and harvest day without it.
      - *Best return on seed cost* ranks crops by profit per gold spent on seeds and fertilizer, for when gold is short.
      - *Most gold with minimum yields* first gives every crop enough sprinklers to reach your minimum expected count of each quality (basic, bronze, silver, gold, osmium; all 0 by default) each season (crops carried over count), then fills the rest with the best earner. Quality is random, so it aims above each minimum: at least +10%, and more for small counts, enough for a 95% chance of reaching it. Minimums that your seed upgrade and fertilizer can't reach (for example osmium without Fertilizer II) are reported; otherwise, if there aren't enough sprinklers, it gives how many you'd need.
      - *Most gold, every crop once a year* gives every crop one sprinkler in at least one season of the year (crops with no later season to grow in come first), then fills the rest with the best earner. Turn off *Grow every crop each season* to use it.
      - *Even produce* hands out sprinklers so every crop ends up with about the same number of items each season.
    - **Expected produce per crop** (under the cost table) lists each crop's expected items per season, then how many of those are basic, bronze, silver, gold and osmium. With minimum yields, cells below a minimum are red; orange means the average meets it but is inside the safety margin.
    - **Quality Crop skill** (settings bar): the Farming skill's 10% chance to harvest one quality tier higher. It only applies to hand harvests; Auto SFH harvests don't trigger it, so sprinklers and groups using SFH show a note that the skill isn't applied there.
    - **Value crops by**: **Raw sale price** (default) or **Best processed product**. With processed, auto-plan (and the "Last days of season" suggestions) compare crops by the profit if every item is turned into its most valuable product, before machine costs and processing time. Sales, profits and the funding checks stay at raw prices, since processed goods take time to make and sell.
- **Fertilizer**: one fertilizer for every sprinkler, or **Best (compare all)**, which tries every fertilizer on each crop and keeps the one with the best score for your layout mode. Profit already includes the fertilizer cost and the quality odds. In minimum-yields mode it prefers fertilizers that can reach your minimums (e.g. osmium).
  - **Season guide** lists, for each season:
    - what to keep from last season;
    - what to load on day 1, and with how many seeds;
    - finisher switch days;
    - what to leave planted on day 28 because it carries into the next season;
    - idle sprinklers and crops not grown;
    - the gold to spend on day 1 and the season's total cost.
  - **Farm** start: *Running for years* (default) plans a steady year where crops carry over between seasons. *Fresh start / rebuild* takes a season and a first planting day. Only the start season changes: nothing carries into it, and its crops are planted and grow from that day. The other seasons follow in order (Winter wraps round to Spring) and start on day 1 as usual. An Auto SFH plants and waters as soon as you load seeds into it, so this is the day you load it. Load it before bed, because planting left unfinished at bedtime is not completed overnight. If rebuilding uses up the whole day, set the next day as the first planting day. In *Running for years* mode, the SFH is loaded with seeds bought on day 1 and plants that day.
  - **Costs**: the summary shows the gold needed on the first day, the setup cost on each season's first day (for an SFH, everything loaded into its slots), each season's total cost and the year total. Sales are a **safe estimate**: expected sales lowered to allow for random crop quality (the 95% low end of their spread, and at most 95% of the average). A note under the table shows how much each season is lowered. Every profit on the farm tab (per sprinkler, map and totals) is safe sales minus costs. Profit is also shown after next season's supplies (this season's profit minus what the next season's seeds and fertilizer cost), per sprinkler and for the whole farm. **Minimum on first day** is the cheaper way to start: seeds and fertilizer for just the first planting on every sprinkler. Load the SFH with only that, then buy the rest by the day shown, when the first replant or finisher is due.
  - **Gold limits**: with a fresh start, **Starting gold** (0 = no limit) is what you have for the start season's seeds and fertilizer. Its **for** setting picks *Whole season (bulk)*, where it buys all of the start season's supplies up front, or *First day only*, where it only buys the first planting on every sprinkler and replants and finishers are paid from that season's harvests. If it can't pay for even one sprinkler, the plan notes say so. **Each season pays for the next** keeps each season's *profit after next season's supplies* at zero or above: the season's safe sales minus its own costs must cover the next season's supplies, bought in bulk on day 1. Auto-plan keeps your layout mode and fits each next season to the gold the previous one earns. Crops are paid for in priority order (crops you must grow and minimums first, then the block around the fill spot). A sprinkler that can't be paid for gets the best crop it can afford, or stays empty, and the plan notes say so. Empty sprinklers are moved to the spots farthest from the fill spot. When gold can't pay for every sprinkler, the rest get the crops with the most safe profit for the gold rather than the layout mode's pick. Profit counts every season a crop grows, so regrowing and multi-season crops like Hot pepper usually win, since their seeds are bought once. **Build up gold first** extends this to required crops: in a season that can't pay for everything, *Grow every crop* and the minimum yields wait, and the whole farm is planted for profit until later seasons can afford them. For a fresh start with little gold this can more than double the first year's profit. **Carry savings across seasons** relaxes this: unspent gold is kept as savings and a season may dip into them, so the rule becomes "savings never go below zero". With carry, the cost table adds a savings row. A season with no crops at your rank pays for the next one from savings. *Running for years*: the year must pay for itself, so Winter must pay for Spring. Auto-plan picks the biggest Spring that keeps the loop going. *Fresh start*: the first year grows as profits allow; the last season is checked against the yearly (*Running for years*) plan's start-season supplies. If it's short, a note says your gold is too limited to reach the yearly cadence in the first year.
  - **Shopping plan** lists what to buy on which day at Sam's General Store. Each buy day has one row per item. **This day** is what that day needs, and **Bulk: rest of season** is everything still needed that season, bought in one go that day, including that day's items. Both show `count (gold)`, and a **Gold** row totals each column. With an SFH you can load it all into the slots then and skip the later trips. Day 1 of each season is a Monday and the shop is closed Wednesdays. Festival days are avoided by default (you can turn this off). When the shop is closed on a day you need something, it is bought on the last open day before. Seeds are only sold in season, so nothing is bought before its season starts. Tick **I have a Sturdy computer** to order online on any day, including Wednesdays and festival days. An online order holds up to 20 different items, so a day that needs more is split into numbered orders. This can happen on day 1 of a season at high rank with "Grow every crop" and fertilizer.
  - Sales and profits count crops sold raw; processing adds to them. **Processing stations** lists each machine (Bee houses turn flowers into honey, which ages into mead) and how many it takes to process the whole harvest into its best products: per season (keeping up within each season), the most any season needs, and for the year (clearing the year's harvest by year end, with stock waiting between seasons). Set **Machine loads/day** in the settings bar for how often you load machines; a job that ends between loads waits for the next one. Aging barrels run twice as fast in a shed or cellar, which isn't counted.
  - All tiles under a sprinkler are assumed planted, so the SFH finisher trick works with exact seed counts.
- **Seedling plots**: enter how many 2×2 plots you have for seedling fruit plants in the Sprinklers card (kept separate from the sprinkler groups); the fruit plan is under **Seedling plots** below the farm. A fruit plant takes 10 days to grow, then gives 2 fruits every 4 days until it withers after its second season, so each plot holds two plantings a year: Spring–Summer then Fall–Winter, or Summer–Fall then Winter–Spring. The planner picks the best fruit for each pair at your rank (or choose one), the better rotation, and optionally the best fertilizer (applied to all 4 tiles). When Auto-plan grows every crop (**Grow every crop each season**, or the *one of every crop* / *even* layout modes), the plots are split instead so every seedling fruit at your rank gets a plot: both rotations are used, each fruit gets one plot, and spare plots grow the best fruit (or the one you pick for that pair; *Nothing* leaves a pair out). With fewer plots than fruits, the plan says which fruits are left out. Plots that share their fruits are grouped (e.g. *Plots 1?3*) in the table, the map, the guide and the shopping plan. Seedling quality uses the **Seedling upgrade** setting (Ling's Lab), next to Seed upgrade; it also applies to seedling fruits in Compare crops. With a fresh start they're planted on your start day, and a pair that would run past the end of the first year only counts its first season. The plots show as their own block on the farm map (every view, including Day by day; click it for the fruit plan) and are part of the farm's numbers: the cost table (with an *of which seedling plots* profit row), the safe-sales margin, the gold limits (their seedlings and fertilizer are paid first, and their fruit sales help pay for the next season), the season guide, the shopping plan, expected produce and processing stations. Auto-plan doesn't change the seedling plan; it fits the sprinklers around it.
- **Compare crops**: choose a season, planting day, tile count and fertilizer to rank the crops and seedling fruits by profit. Fruit plants are shown per tile (a plant takes 4 tiles) so they compare with the other crops. **Processed profit** is the profit if every item is turned into its most valuable product (the one the Processing tab's best chain gives, at the same quality), not counting machines or processing time; **Processed/tile/day** is the same per tile per day. Click a column to sort it.
- **Dark mode**: the button at the right of the top bar switches between light and dark. It follows your system setting until you pick one, and the choice is remembered in this browser (it isn't part of saved farms).
- **Fertilizer & data**: set fertilizer costs and see the quality price multipliers.
- **Processing**: a reference table of what each crop sells for at each quality, raw and after each processing step (Mason jar, Keg, Aging barrel, Bee house, Mill, …), with the gain of each step and in total. Seedling fruits (fruit plants such as Banana, Lemon or Cocoa bean, which grow on 2×2 plots) are listed too, marked *seedling*. Filter it to one quality (Osmium by default) or all, and sort by crop name, best % gain, or most gold gained. Season and Crop filters are Excel-style dropdown checklists: (All) ticks everything, (None) unticks everything, and each item has its own box. A crop shows if it grows in any ticked season. Prices use the wiki's artisan rules (jam/pickles 1.5× + 15, juice 2.2×, wine/mead 4.5× juice/honey, kimchi 5× pickles, honey 3× flower), rounded to 5 at each step; these match the wiki's quality prices (e.g. Melon wine 2,320 Basic, 4,615 Osmium). Fixed-price products (flour, beer, sake, tofu, …) are scaled by the quality multiplier, which is an estimate.

## Saving

- **Autosave**: your current farm is saved in browser storage as you work.
- **Saved farms**: Save / Load / Delete keep several named farms in browser storage, for example one per game. Each holds everything: settings (town rank, seed upgrade, …), fertilizer costs, sprinkler groups and crops. **New** starts a blank farm with default settings.
- **Export file / Import file**: save a farm as a `.coral-farm.json` file and load it again. Use this for backups, for moving farms between browsers or PCs, or if your browser blocks storage for local files.

Browser storage belongs to one browser. Farms saved in Edge won't appear in Chrome, so use Export/Import to move them.

**Save versions.** Saves and exported files carry a save-format version. When the planner changes how farms are stored, older saves are upgraded when the page opens and older files when you import them. Before upgrading browser saves, the planner keeps one copy of the originals. A save or file from a newer version of the planner shows "newer version" and asks before loading, because settings this version doesn't know would be lost.

For developers: `STATE_VERSION` in `js/app.js` is the current format. Bump it when saved data changes shape, and add a `MIGRATIONS` step that converts the previous version. New fields need no step, because missing values get defaults.

## How it calculates

- Seasons are 28 days. A crop must be ready by day 28 of its last season.
- Growth days count from the planting day: a 10-day crop planted on day 1 is ready on day 11.
- Single-harvest crops are replanted on harvest day while they can still mature. You can turn this off.
- **Hot pepper** is the only crop that keeps growing into its next season (Summer into Fall), because it regrows. Single-harvest crops that grow in two seasons (Lily, Radish, Snowdrop, Cotton) normally finish by day 28 of the season they were planted in, so each season starts lined up. Auto-plan lets one keep replanting into the next season only when it's needed (after a late fresh start it can't mature in time, e.g. Snowdrop from late Winter into Spring) or when that earns more gold per season. Spanning gains at most one harvest over two seasons and blocks that sprinkler for the next season's crop. *Running for years* plans Spring to Winter, so nothing carries from Winter into Spring there; use a fresh start for that.
- Revenue uses the **expected** sale price from the official quality odds for your Ling's Lab seed upgrade and quality fertilizer. Multipliers are Basic ×1, Bronze ×1.15, Silver ×1.3, Gold ×1.5 and Osmium ×2.
- **Flash fertilizer is left out.** It only gives each growth stage a random chance to speed up (the odds aren't published), so harvest days and SFH seed counts can't be planned exactly, and a tile holds one fertilizer, so it replaces quality fertilizer. It only pays off in a very small window (a crop that just misses an extra harvest), and quality fertilizer almost always earns more.
- Profit/tile/day divides one tile's profit by the days from planting to the end of the crop's season or seasons.

## Data sources (Coral Island 1.4)

Crop stats come from the [official Coral Island Wiki](https://coralisland.wiki/wiki/Crop) (CC0) and were cross-checked against the [Fandom wiki](https://coralisland.fandom.com/wiki/Crop), [Bloxodes](https://www.bloxodes.com/wiki/coral-island/crops) (Nov 2026) and [gemelog](https://gemelog.jp/en/games/coral-island/crops/) (v1.4). All 55 land crops match on growth, regrowth, seed price and sell price, except two where the majority of sources won:

- **Soybean** takes 8 days. One older official-wiki version said 7.
- **Cotton** grows in Fall and Winter, though its seeds are sold only in Winter.

The official patch notes from 1.1 to 1.4 list no crop stat or price changes. Quality odds come from the official wiki's [Produce Quality](https://coralisland.wiki/wiki/Produce_Quality) page.

Fruit plants, fruit trees and ocean crops aren't included yet.

## Tests

The tests run in headless Microsoft Edge, so Node.js isn't needed:

```powershell
powershell -ExecutionPolicy Bypass -File tests\run-tests.ps1
```

- `tests/tests.html` checks the calculations against the wiki's published harvest counts and profit-per-day values.
- `tests/app-smoke.html` drives the real page through compare, farm groups and map, saved farms (save, load, new, export and import) and auto-plan. It restores your browser's saved farms when it finishes.

You can also open either file in a browser to see the results.

## Sprinkler layout solver (optional)

`tools/layout_solver.py` searches for the sprinkler and scarecrow layout that waters the most crop tiles in a field. Sprinkler areas never overlap, scarecrows never sit on a sprinkler area, and every crop tile is inside a scarecrow's range. It needs Python and OR-Tools (`python -m pip install ortools`) and is separate from the planner.

```powershell
python tools\layout_solver.py --width 40 --height 31 --sprinklers II,III --mode wiggle --scarecrow 19 --time 900 --html layout.html
```

- `--width`, `--height`: field size in tiles.
- `--sprinklers`: allowed types (`I`, `II`, `III` or a comma-separated list); add `--require-all` to use every listed type. Grid modes use one grid per type.
- `--mode`: `free` (anywhere), `grid` (exactly aligned rows and columns) or `wiggle` (a full A1/B2 grid where columns and rows may stagger by up to `--spread` − 1 tiles, default 4).
- `--scarecrow`: scarecrow range size: 5, 11 or 19.
- `--time`, `--workers`: solver time limit in seconds and threads. The result says whether it is proven best or gives an upper bound.
- `--hint`: a `--json` result from an earlier run to start from; for example, an 11×11 result is valid for a 19×19 run.
- `--json`, `--html`: save the layout. The HTML map labels grid sprinklers A1, B1, ….
