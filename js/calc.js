// Planting simulation. Pure functions, no DOM access.
(function (root) {
  'use strict';

  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.CIData;

  function rankAllows(cropRank, townRank) {
    return D.RANKS.indexOf(cropRank) <= D.RANKS.indexOf(townRank);
  }

  // Consecutive seasons the crop survives when planted in `season` (wraps winter -> spring
  // unless noWrap). maxSeasons caps the count.
  function lifeSeasons(crop, season, maxSeasons, noWrap) {
    if (!crop.seasons.includes(season)) return [];
    const out = [season];
    const max = Math.min(maxSeasons || D.SEASONS.length, D.SEASONS.length);
    let i = D.SEASONS.indexOf(season);
    while (out.length < max) {
      i = (i + 1) % D.SEASONS.length;
      if (noWrap && i === 0) break;
      if (!crop.seasons.includes(D.SEASONS[i])) break;
      out.push(D.SEASONS[i]);
    }
    return out;
  }

  function adjustedDays(days, speed) {
    return Math.max(1, Math.round(days * (1 - (speed || 0))));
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

  // Expected sale value of one harvested item, averaged over the quality odds.
  // The epsilon keeps float error (50 * 1.15 = 57.4999...) from rounding the wrong way.
  function expectedPrice(sell, seedUpgrade, fertilizerId, qualitySkill) {
    const odds = qualityOdds(seedUpgrade, fertilizerId, qualitySkill);
    return D.QUALITY_TIERS.reduce((sum, tier, i) => sum + (odds[i] / 100) * Math.round(sell * tier.mult + 1e-9), 0);
  }

  // Simulate one planting. Day numbers are relative: day 1 is day 1 of the planting season,
  // day 29 is day 1 of the next season, and so on.
  function simulate(crop, opts) {
    const fert = opts.fertilizer || { id: 'none', kind: 'none', cost: 0, speed: 0 };
    const tiles = Math.max(0, opts.tiles == null ? 1 : opts.tiles);
    const seedUpgrade = opts.seedUpgrade || 'basic';
    const replant = opts.replant !== false;
    const reapply = opts.reapplyFertilizer !== false;
    const seasons = lifeSeasons(crop, opts.season, opts.maxSeasons, opts.noWrap);
    const day = opts.day;

    const result = {
      crop, season: opts.season, day, tiles, fertilizer: fert, seasons, reapply,
      plantable: seasons.length > 0 && day >= 1 && day <= D.SEASON_DAYS,
      growth: crop.growth, regrow: crop.regrow, lastDay: 0, daysUsed: 0,
      plantDays: [], harvestDays: [], harvests: [], seedsBought: 0, fertilizerUsed: 0,
      pricePerItem: 0, perTile: { revenue: 0, cost: 0, profit: 0 }, revenue: 0, cost: 0, profit: 0, profitPerDay: 0,
    };
    if (!result.plantable) return result;

    const speed = fert.kind === 'speed' ? fert.speed : 0;
    const growth = adjustedDays(crop.growth, speed);
    const regrow = crop.regrow ? (opts.flashAffectsRegrowth ? adjustedDays(crop.regrow, speed) : crop.regrow) : 0;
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
    result.qualityOdds = qualityOdds(seedUpgrade, qFert, opts.qualitySkill);
    result.pricePerItem = expectedPrice(crop.sell, seedUpgrade, qFert, opts.qualitySkill);
    const revenue = result.harvestDays.length * result.pricePerItem;
    const cost = result.seedsBought * crop.seed + result.fertilizerUsed * fert.cost;
    result.perTile = { revenue, cost, profit: revenue - cost };
    result.revenue = revenue * tiles;
    result.cost = cost * tiles;
    result.profit = result.revenue - result.cost;
    result.daysUsed = lastDay - day + 1;
    result.profitPerDay = result.perTile.profit / result.daysUsed;
    return result;
  }

  function toSeasonDay(seasons, relDay) {
    return { season: seasons[Math.floor((relDay - 1) / D.SEASON_DAYS)], day: ((relDay - 1) % D.SEASON_DAYS) + 1, rel: relDay };
  }

  // Per-day tile state for calendars: 'plant', 'grow', 'harvest', or 'dead' (never matures).
  function occupancy(result) {
    const out = [];
    if (!result.plantable) return out;
    const end = result.harvestDays.length ? result.harvestDays[result.harvestDays.length - 1] : result.lastDay;
    const plants = new Set(result.plantDays);
    const harvests = new Set(result.harvestDays);
    for (let r = result.day; r <= end; r++) {
      let kind = 'grow';
      if (!result.harvestDays.length) kind = 'dead';
      else if (harvests.has(r)) kind = 'harvest';
      else if (plants.has(r)) kind = 'plant';
      out.push(Object.assign(toSeasonDay(result.seasons, r), { kind }));
    }
    return out;
  }

  // Per-tile revenue/cost/profit of a result split by the season each harvest or planting falls in.
  function seasonBreakdown(result) {
    const out = {};
    for (const s of result.seasons) out[s] = { harvests: 0, plantings: 0, revenue: 0, cost: 0, profit: 0 };
    if (!result.plantable) return out;
    const fertCost = result.fertilizer.cost || 0;
    result.harvests.forEach((h) => { out[h.season].harvests++; out[h.season].revenue += result.pricePerItem; });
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
  // Returns [{crop, r}] sorted by profit, best first. Fillers are kept to that one season.
  function fillerOptions(result, crops, simOpts) {
    const day = freeDay(result);
    if (day == null) return [];
    const at = toSeasonDay(result.seasons, day);
    return crops
      .filter((c) => c.seasons.includes(at.season))
      .map((c) => ({ crop: c, r: simulate(c, Object.assign({}, simOpts, { season: at.season, day: at.day, maxSeasons: 1 })) }))
      .filter((x) => x.r.harvestDays.length && x.r.profit > 0)
      .sort((a, b) => b.r.profit - a.r.profit);
  }

  const CALC = { rankAllows, lifeSeasons, adjustedDays, qualityOdds, expectedPrice, simulate, occupancy, toSeasonDay, seasonBreakdown, freeDay, fillerOptions };

  if (typeof module !== 'undefined' && module.exports) module.exports = CALC;
  else root.CICalc = CALC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
