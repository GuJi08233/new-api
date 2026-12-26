/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import { deriveMeridianPlans } from './meridian_codex';

// One level is one deterministic openMeridian call. Use the codex's validated
// quotes and marginal stats, but spend a *single* budget across all meridians.
const gap = (cost, stock) =>
  cost && {
    stone: Math.max(0, cost.stone - stock.stone),
    essence: Math.max(0, cost.essence - stock.essence),
  };

// A single step can complete both a pair and the grand cycle. Each grand
// bonus replaces its nascent bonus (meridianResonanceBonus in Go).
function projectedGain(steps, resonance) {
  const gain = {
    mods: {},
    score: 0,
    cultivate_pct: 0,
    beast_pct: 0,
    forge_luck_pct: 0,
    travel_pct: 0,
    feed_exp_pct: 0,
    basin_pct: 0,
    activates: [],
  };
  const levels = new Map();
  for (const { id, level, gain: delta } of steps) {
    levels.set(id, level);
    for (const [key, amount] of Object.entries(delta.mods)) {
      gain.mods[key] = (gain.mods[key] ?? 0) + amount;
    }
    gain.score += delta.score;
    for (const key of ['cultivate_pct', 'beast_pct', 'forge_luck_pct']) {
      if (Number.isSafeInteger(gain[key] + delta[key])) gain[key] += delta[key];
    }
  }
  for (const set of resonance) {
    if (
      set.complete ||
      !set.steps.every(({ id, level }) => levels.get(id) >= level)
    )
      continue;
    gain.activates.push(set.id);
    for (const [key, amount] of Object.entries(set.nextBonus)) {
      // All four sets upgrade the same bonuses at grand. An unknown
      // nascent value must not turn the full grand bonus into a delta.
      const base = set.stage === 0 ? 0 : set.bonus[key];
      if (base === undefined) continue;
      const extra = Math.max(0, amount - base);
      if (Number.isSafeInteger(gain[key] + extra)) gain[key] += extra;
    }
  }
  return gain;
}

export function deriveMeridianAdvisor(snapshot) {
  const {
    channels,
    resonance,
    stock,
    totalLevel,
    maxLevels,
    empty,
    allMaxed,
    inBattle,
  } = deriveMeridianPlans(
    snapshot,
    (a, b) =>
      Number(a.locked) - Number(b.locked) ||
      a.cost.stone - b.cost.stone ||
      a.cost.essence - b.cost.essence ||
      b.gain.score - a.gain.score,
  );
  const candidates = [];
  for (const { id, next, minRealm, locked, value } of channels) {
    if (!next) continue;
    candidates.push({
      id,
      level: next.level,
      minRealm,
      locked,
      ready: next.ready,
      cost: next.cost,
      missing: gap(next.cost, stock),
      gain: projectedGain(
        [{ id, level: next.level, gain: next.gain }],
        resonance,
      ),
      value,
    });
  }
  // Outside a chosen route, prefer an immediate resonance, then the codex's
  // marginal modsScore per unit of materials. There is no player power stat.
  candidates.sort(
    (a, b) =>
      Number(b.ready) - Number(a.ready) ||
      Number(a.locked) - Number(b.locked) ||
      Number(!a.cost) - Number(!b.cost) ||
      b.gain.activates.length - a.gain.activates.length ||
      b.value - a.value ||
      b.gain.score - a.gain.score,
  );

  const routes = [];
  for (const plan of resonance) {
    if (plan.complete || !plan.valid) continue;
    const { steps } = plan;
    let affordable = 0;
    const remaining = { ...stock };
    for (const { cost, locked } of steps) {
      if (
        inBattle ||
        locked ||
        cost.stone > remaining.stone ||
        cost.essence > remaining.essence
      )
        break;
      remaining.stone -= cost.stone;
      remaining.essence -= cost.essence;
      affordable++;
    }
    routes.push({
      id: plan.id,
      target: plan.nextTarget,
      locked: plan.locked,
      minRealm: Math.max(...steps.map((step) => step.minRealm)),
      ready: plan.ready,
      steps,
      first: affordable
        ? candidates.find(({ id }) => id === steps[0].id)
        : null,
      affordable,
      remaining,
      cost: plan.cost,
      missing: gap(plan.cost, stock),
      gain: projectedGain(steps, resonance),
    });
  }
  routes.sort(
    (a, b) =>
      Number(b.ready) - Number(a.ready) ||
      Number(a.locked) - Number(b.locked) ||
      Number(!a.affordable) - Number(!b.affordable) ||
      a.steps.length - b.steps.length ||
      a.cost.stone - b.cost.stone ||
      a.cost.essence - b.cost.essence,
  );
  const nextResonance = routes[0] ?? null;
  const recommendation =
    nextResonance?.first ?? candidates.find(({ ready }) => ready) ?? null;
  return {
    empty,
    allMaxed,
    inBattle,
    totalLevel,
    maxLevels,
    stock,
    successPct: 100,
    pity: null,
    candidates,
    routes,
    nextResonance,
    recommendation,
  };
}
