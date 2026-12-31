// Planting simulation. Pure functions, no DOM access.
(function (root) {
  'use strict';

  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.CIData;

  function rankAllows(cropRank, townRank) {
    return D.RANKS.indexOf(cropRank) <= D.RANKS.indexOf(townRank);
  }

  // Consecutive seasons the crop survives when planted in `season` (wraps winter -> spring).
  // maxSeasons caps the count (the planner keeps single-harvest crops to one season unless asked).
  function lifeSeasons(crop, season, maxSeasons) {
    if (!crop.seasons.includes(season)) return [];
    const out = [season];
    const max = Math.min(maxSeasons || D.SEASONS.length, D.SEASONS.length);
    let i = D.SEASONS.indexOf(season);
    while (out.length < max) {
      i = (i + 1) % D.SEASONS.length;
      if (!crop.seasons.includes(D.SEASONS[i])) break;
      out.push(D.SEASONS[i]);
    }
    return out;
  }

  // qualitySkill: Farming's Quality Crop skill, a 10% chance to harvest one tier higher.
  function qualityOdds(seedUpgrade, fertilizerId, qualitySkill) {
    const bySeed = D.QUALITY_ODDS[seedUpgrade] || D.QUALITY_ODDS.basic;
    const base = bySeed[fertilizerId] || bySeed.none;
    if (!qualitySkill) return base;
    const top = base.length - 1;
    const out = base.map((p, i) => (i < top ? p * 0.9 : p));
    for (let i = 0; i < top; i++) out[i + 1] += base[i] * 0.1;
    return out;
  }

  // Sale price of each quality tier. `sell` is a base price, or an array of per-tier prices.
  // The epsilon keeps float error (50 * 1.15 = 57.4999...) from rounding the wrong way.
  const tierPricesOf = (sell) => (Array.isArray(sell) ? sell : D.QUALITY_TIERS.map((tier) => Math.round(sell * tier.mult + 1e-9)));

  // Expected sale value of one harvested item, averaged over the quality odds.
  function expectedPrice(sell, seedUpgrade, fertilizerId, qualitySkill) {
    const odds = qualityOdds(seedUpgrade, fertilizerId, qualitySkill);
    return tierPricesOf(sell).reduce((sum, p, i) => sum + (odds[i] / 100) * p, 0);
  }

  // Variance of one item's sale price over the quality odds (quality is rolled per item).
  function priceVariance(sell, seedUpgrade, fertilizerId, qualitySkill) {
    const odds = qualityOdds(seedUpgrade, fertilizerId, qualitySkill);
    const prices = tierPricesOf(sell);
    const mean = prices.reduce((t, x, i) => t + (odds[i] / 100) * x, 0);
    return prices.reduce((t, x, i) => t + (odds[i] / 100) * (x - mean) ** 2, 0);
  }

  // Simulate one planting. Day numbers are relative: day 1 is day 1 of the planting season,
  // day 29 is day 1 of the next season, and so on.
  // Fruit plants (crop.plotTiles = 4) fill several tiles each and give crop.yield items per harvest;
  // seedsBought, fertilizerUsed and harvests count per plant, while money is per tile (x tiles).
  // Their fertilizer goes on every tile of the plot.
  function simulate(crop, opts) {
    const fert = opts.fertilizer || { id: 'none', kind: 'none', cost: 0 };
    const tiles = Math.max(0, opts.tiles == null ? 1 : opts.tiles);
    const seedUpgrade = opts.seedUpgrade || 'basic';
    const replant = opts.replant !== false;
    const reapply = opts.reapplyFertilizer !== false;
    const seasons = lifeSeasons(crop, opts.season, opts.maxSeasons);
    const day = opts.day;

    const result = {
      crop, season: opts.season, day, tiles, fertilizer: fert, seasons, reapply,
      plantable: seasons.length > 0 && day >= 1 && day <= D.SEASON_DAYS,
      growth: crop.growth, regrow: crop.regrow, lastDay: 0, daysUsed: 0,
      plantDays: [], harvestDays: [], harvests: [], seedsBought: 0, fertilizerUsed: 0,
      pricePerItem: 0, priceVar: 0, perTile: { revenue: 0, cost: 0, profit: 0 }, revenue: 0, cost: 0, profit: 0, profitPerDay: 0,
    };
    if (!result.plantable) return result;

    const growth = crop.growth;
    const regrow = crop.regrow || 0;
    const lastDay = seasons.length * D.SEASON_DAYS;
    result.growth = growth;
    result.regrow = regrow;
    result.lastDay = lastDay;

    let plantDay = day;
    while (plantDay + growth <= lastDay) {
      result.seedsBought++;
      result.plantDays.push(plantDay);
      if (fert.kind !== 'none' && (result.seedsBought === 1 || reapply)) result.fertilizerUsed++;
      let h = plantDay + growth;
      result.harvestDays.push(h);
      if (regrow) {
        for (h += regrow; h <= lastDay; h += regrow) result.harvestDays.push(h);
        break;
      }
      if (!replant) break;
      plantDay = h;
    }

    result.harvests = result.harvestDays.map((d) => toSeasonDay(seasons, d));
    const qFert = fert.kind === 'quality' ? fert.id : 'none';
    // Farming skills: Double Crop (5% chance of a second item) and Crop Price (+15% sale price, also on
    // most products made from the crop). Both are folded into the expected value of one harvested item.
    result.yieldMult = opts.doubleCrop ? 1 + D.SKILLS.doubleCrop : 1;
    const valueMult = result.yieldMult * (opts.cropPrice ? 1 + D.SKILLS.cropPrice : 1);
    result.qualityOdds = qualityOdds(seedUpgrade, qFert, opts.qualitySkill);
    result.pricePerItem = expectedPrice(crop.sell, seedUpgrade, qFert, opts.qualitySkill) * valueMult;
    result.priceVar = priceVariance(crop.sell, seedUpgrade, qFert, opts.qualitySkill) * valueMult * valueMult;
    // For reference only (processing stations): the crop's most valuable artisan product.
    result.procPlan = sellPlan(crop.id, 'best');
    const plot = crop.plotTiles || 1;
    result.itemsPerHarvest = crop.yield || 1;
    const revenue = (result.harvestDays.length * result.itemsPerHarvest * result.pricePerItem) / plot;
    const cost = (result.seedsBought * crop.seed) / plot + result.fertilizerUsed * fert.cost;
    result.perTile = { revenue, cost, profit: revenue - cost };
    result.revenue = revenue * tiles;
    result.cost = cost * tiles;
    result.profit = result.revenue - result.cost;
    // If every item became its best product (same quality as the crop), before machine costs.
    result.procPricePerItem = expectedPrice(result.procPlan.prices, seedUpgrade, qFert, opts.qualitySkill) * valueMult;
    const procPerTile = (revenue * result.procPricePerItem) / (result.pricePerItem || 1) - cost;
    result.procProfit = procPerTile * tiles;
    result.daysUsed = lastDay - day + 1;
    result.profitPerDay = result.perTile.profit / result.daysUsed;
    result.procProfitPerDay = procPerTile / result.daysUsed;
    return result;
  }

  function toSeasonDay(seasons, relDay) {
    return { season: seasons[Math.floor((relDay - 1) / D.SEASON_DAYS)], day: ((relDay - 1) % D.SEASON_DAYS) + 1, rel: relDay };
  }

  // Per-tile revenue/cost/profit of a result split by the season each harvest or planting falls in.
  // revVar: variance of that revenue from random quality.
  function seasonBreakdown(result) {
    const out = {};
    for (const s of result.seasons) out[s] = { harvests: 0, plantings: 0, revenue: 0, revVar: 0, cost: 0, profit: 0 };
    if (!result.plantable) return out;
    const fertCost = result.fertilizer.cost || 0;
    result.harvests.forEach((h) => { out[h.season].harvests++; out[h.season].revenue += result.pricePerItem; out[h.season].revVar += result.priceVar; });
    result.plantDays.forEach((d, i) => {
      const s = toSeasonDay(result.seasons, d).season;
      out[s].plantings++;
      out[s].cost += result.crop.seed;
      if (result.fertilizer.kind !== 'none' && (i === 0 || result.reapply)) out[s].cost += fertCost;
    });
    for (const s of Object.keys(out)) out[s].profit = out[s].revenue - out[s].cost;
    return out;
  }

  // Day (relative) on which a single-harvest crop's tiles go empty for good because another
  // planting could not mature in time. null when the crop fills the season(s) to the end.
  function freeDay(result) {
    if (!result.plantable || result.regrow || !result.harvestDays.length) return null;
    const last = result.harvestDays[result.harvestDays.length - 1];
    return last < result.lastDay ? last : null;
  }

  // Crops that can be planted on the free day and still mature before the season ends.
  // Returns [{crop, r}] sorted by profit, best first (simOpts.valueBy 'processed': by processed profit).
  // Fillers are kept to that one season.
  // canBuy(crop, season), if given, rules out crops whose seeds can't be bought for that planting.
  function fillerOptions(result, crops, simOpts, canBuy) {
    const day = freeDay(result);
    if (day == null) return [];
    const at = toSeasonDay(result.seasons, day);
    return crops
      .filter((c) => c.seasons.includes(at.season) && (!canBuy || canBuy(c, at.season)))
      .map((c) => ({ crop: c, r: simulate(c, Object.assign({}, simOpts, { season: at.season, day: at.day, maxSeasons: 1 })) }))
      .filter((x) => x.r.harvestDays.length && x.r.profit > 0)
      .sort((a, b) => (simOpts.valueBy === 'processed' ? b.r.procProfit - a.r.procProfit : b.r.profit - a.r.profit));
  }

  const round5 = (n) => Math.round(n / 5) * 5;

  // Processing chains for one crop at a quality multiplier: [{ raw, steps: [{ name, machine,
  // note, price, gain, pct }] }]. gain/pct compare each step with its input.
  function processChains(cropId, mult) {
    const crop = D.PROCESS_ITEMS_BY_ID[cropId];
    const raw = crop.sell * mult;
    return (D.PROCESSING[cropId] || []).map((chain) => {
      let prev = raw;
      const steps = chain.map((st) => {
        // ofRaw: priced from the raw item rather than the previous step (e.g. Pumpkin wine is 4.5x the pumpkin).
        const v = st.fixed != null ? st.fixed * mult : st.mult * (st.ofRaw ? raw : prev) + (st.add || 0);
        const price = st.exact ? Math.round(v) : round5(v);
        const step = { name: st.name, machine: st.machine, note: st.note || '', price, gain: price - prev, pct: (price / prev - 1) * 100 };
        prev = price;
        return step;
      });
      return { raw, steps };
    });
  }

  // How a crop is sold: 'raw', or 'best' (its most valuable product of any processing chain).
  // The chosen product is the one worth most summed over all qualities, and only if it beats raw.
  // Returns { steps: [data steps used], prices: [per quality tier] }.
  const sellPlans = {};
  function sellPlan(cropId, mode) {
    const key = `${cropId}|${mode}`;
    if (sellPlans[key]) return sellPlans[key];
    const crop = D.PROCESS_ITEMS_BY_ID[cropId];
    let plan = { steps: [], prices: tierPricesOf(crop.sell) };
    if (mode === 'best') {
      const byTier = D.QUALITY_TIERS.map((t) => processChains(cropId, t.mult));
      const sum = (ps) => ps.reduce((t, x) => t + x, 0);
      (D.PROCESSING[cropId] || []).forEach((chain, ci) => {
        chain.forEach((_, k) => {
          const prices = byTier.map((chs) => chs[ci].steps[k].price);
          if (sum(prices) > sum(plan.prices)) plan = { steps: chain.slice(0, k + 1), prices };
        });
      });
    }
    sellPlans[key] = plan;
    return plan;
  }

  // Pick the highest price independently for each quality, subject to its sale rule.
  const PRODUCE_SALE_RULES = [
    ['raw', 'Sell raw'], ['best', 'Highest value'], ['unaged', 'Best without aging'],
    ['oneStep', 'Best single processing step'], ['keep', 'Keep (no sale)'],
  ];
  function produceSalePrices(cropId, rules) {
    const raw = sellPlan(cropId, 'raw').prices;
    return D.QUALITY_TIERS.map(({ id, mult }, i) => {
      const rule = rules[id];
      if (rule === 'keep') return 0;
      if (rule === 'raw') return raw[i];
      let best = raw[i];
      for (const { steps } of processChains(cropId, mult)) {
        for (const step of steps) {
          if (rule === 'unaged' && step.machine === 'Aging barrel') break;
          best = Math.max(best, step.price);
          if (rule === 'oneStep') break;
        }
      }
      return best;
    });
  }

  const CALC = { processChains, sellPlan, PRODUCE_SALE_RULES, produceSalePrices, rankAllows, lifeSeasons, qualityOdds, expectedPrice, priceVariance, simulate, toSeasonDay, seasonBreakdown, freeDay, fillerOptions };

  if (typeof module !== 'undefined' && module.exports) module.exports = CALC;
  else root.CICalc = CALC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
