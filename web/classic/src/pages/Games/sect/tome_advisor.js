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

import {
  MANUAL_MAX_LEVEL,
  MANUAL_MAX_MANUALS,
  MANUAL_SCHOOLS,
  canPayManualCost,
  manualAdvisorView,
  manualEffects,
  manualInventory,
  manualLevelCost,
  manualMaterials,
  manualRecords,
  manualRulesFor,
  manualSchoolRule,
  manualStock,
  manualUpgradeCandidate,
} from './sect_manual_advisor';

// pkg/wendao/tome_study.go · TomeStudyView. Days and the rotating note do
// not advance seals. There is no separate inventory of torn pages.
const SEALS = [
  { tier: 1, required: 3, stone: 90, herb: 40 },
  { tier: 2, required: 8, stone: 180, herb: 90 },
  { tier: 3, required: 15, stone: 320, herb: 160 },
];

function dailyLimit(level) {
  return level > 0
    ? { stone: 12 + 2 * level, exp: 4 + level }
    : { stone: 0, exp: 0 };
}

function dailyStudy(study, expired, total, day) {
  if (expired) return { state: 'expired' };
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const midnight = Date.parse(day + 'T00:00:00Z');
  if (
    !Number.isFinite(midnight) ||
    !new Date(midnight).toISOString().startsWith(day)
  )
    return null;
  if (!total) return { state: 'empty' };
  const cap = dailyLimit(total);
  const studied = study.studied_today;
  if (studied === false) return { state: 'preview', ...cap };
  if (studied !== true) return null;
  // Same-day upgrades never change a receipt. Hero capacity can be fractional.
  const { stone, exp: received } = study;
  // Preserve the study panel's zero-XP display for a null field.
  const exp = received === null ? 0 : received;
  if (
    !Number.isSafeInteger(stone) ||
    stone < 0 ||
    stone > cap.stone ||
    !Number.isFinite(exp) ||
    exp < 0 ||
    exp > cap.exp
  )
    return null;
  return { state: 'received', stone: stone || 0, exp: exp || 0 };
}

// Both the action buttons and the read-only report must agree on UTC receipts,
// permanent thresholds and server flags. A compact view can omit entire tiers.
export function tomeStudyView(study, expired) {
  try {
    if (!study || typeof study !== 'object' || Array.isArray(study))
      return null;
    const { total_level: total, milestones: rows, days = 0, note, day } = study;
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      total > MANUAL_MAX_MANUALS * MANUAL_MAX_LEVEL
    )
      return null;
    const daily = dailyStudy(study, expired, total, day);
    const milestones = [];
    if (Array.isArray(rows) && rows.length <= SEALS.length) {
      for (let i = 0; i < rows.length; i++) {
        const { tier, required, claimed, claimable } = rows[i] ?? {};
        const seal = SEALS.find((s) => s.tier === tier);
        if (
          !seal ||
          required !== seal.required ||
          milestones.some((s) => s.tier === tier)
        ) {
          milestones.length = 0;
          break;
        }
        milestones.push({
          ...seal,
          claimed: claimed === true,
          claimable:
            claimed === false && claimable === true && total >= required,
        });
      }
    }
    return {
      day: daily && !expired ? day : null,
      total: total || 0,
      days: Number.isSafeInteger(days) && days >= 0 ? days || 0 : '—',
      note: Number.isInteger(note) && note > 0 && note <= 7 ? note : null,
      daily,
      milestones,
    };
  } catch {
    return null;
  }
}

// Enumerate the possible final levels, not permutations of purchases. At most
// three slots and six levels (including unwritten). Each route spends the same
// inventory once. Never convert ore, reputation or rare herbs to stones.
function sealPlan(gap, manuals, slots, rules, view) {
  const volumes = [...manuals, ...Array(slots).fill(null)];
  let plans = [{ levels: 0, targets: [], totals: {} }];
  for (const volume of volumes) {
    const start = volume?.level ?? 0;
    const next = [...plans];
    const costs = {};
    for (
      let level = start + 1;
      level <= rules.maxLevel && level - start <= gap;
      level++
    ) {
      const quote = level === start + 1 ? volume?.next_cost : null;
      const cost =
        level === 1
          ? rules.authorCost
          : manualLevelCost(quote ?? rules.upgradeCosts[level - 2], level);
      if (!cost) break;
      for (const key of ['stone', 'ore', 'rep']) {
        costs[key] = (costs[key] ?? 0) + cost[key];
      }
      if (cost.rare) costs[cost.rare] = (costs[cost.rare] ?? 0) + cost.rare_n;
      for (const plan of plans) {
        const levels = plan.levels + level - start;
        if (levels > gap) continue;
        const totals = { ...plan.totals };
        for (const [key, amount] of Object.entries(costs)) {
          totals[key] = (totals[key] ?? 0) + amount;
        }
        if (!Object.values(totals).every(Number.isSafeInteger)) continue;
        next.push({
          levels,
          targets: [...plan.targets, { id: volume?.id ?? null, level }],
          totals,
        });
      }
    }
    plans = next;
  }
  let best = null;
  for (const { levels, targets, totals } of plans) {
    if (levels !== gap) continue;
    const costs = manualMaterials(totals, view);
    const affordable =
      manualStock(view.res, 'herb') != null && costs.every((c) => c.gap === 0);
    if (
      !best ||
      (affordable && !best.affordable) ||
      (affordable === best.affordable && totals.stone < best.stone)
    ) {
      best = { targets, costs, affordable, stone: totals.stone };
    }
  }
  return best;
}

function tomeReport(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot))
    return { state: 'missing' };
  const sect = Object.hasOwn(snapshot, 'sect') ? snapshot.sect : snapshot;
  const study = snapshot.study ?? sect?.tome_study;
  const view = manualAdvisorView(snapshot);
  const rules = manualRulesFor(view.manualRules);
  if (
    (sect?.founded != null && sect.founded !== true) ||
    ((sect?.buildings != null || sect?.hall != null) &&
      (!view.founded || view.hall == null || view.hall < rules.minHall))
  ) {
    return {
      state: 'locked',
      minHall: rules.minHall,
      hall: view.hall == null ? null : Math.max(0, view.hall),
    };
  }
  const max = rules.maxManuals * rules.maxLevel;
  const expired =
    snapshot.expired === true ||
    snapshot.tomeExpired === true ||
    (snapshot.utcDay != null && snapshot.utcDay !== study?.day);
  const result = tomeStudyView(study, expired);
  if (!result || result.total > max) return { state: 'missing' };
  const { total, daily, milestones } = result;
  const seals = SEALS.map((seal) => {
    const row = milestones.find((m) => m.tier === seal.tier);
    return {
      ...seal,
      remaining: Math.max(0, seal.required - total),
      claimed: row?.claimed === true,
      claimable: row?.claimable === true,
    };
  });
  const nextSeal =
    seals.find(
      (seal) => seal.required <= max && seal.remaining > 0 && !seal.claimed,
    ) ?? null;
  const report = {
    state: 'partial',
    total,
    max,
    daily,
    seals,
    nextSeal,
    maxLevel: rules.maxLevel,
    volumes: [],
    recommendations: [],
    plan: null,
    allMaxed: false,
  };
  const manuals = manualRecords(view.manuals, rules);
  if (
    !view.manuals ||
    manuals.length !== view.manuals.length ||
    manuals.reduce((sum, m) => sum + m.level, 0) !== total ||
    manuals.some((m, i) => m.level !== view.manuals[i].level)
  )
    return report;

  report.state = 'ready';
  report.allMaxed = total === max;
  const inventory = manualInventory(view);
  const recommendations = report.recommendations;
  for (const m of manuals) {
    const { id, name, school, level, bonus } = m;
    report.volumes.push({
      id,
      name,
      school,
      level,
      bonus,
      remaining: rules.maxLevel - level,
    });
    if (level === rules.maxLevel || m.invalidCost) continue;
    const candidate = manualUpgradeCandidate(
      m,
      inventory,
      manualSchoolRule(school, rules),
    );
    recommendations.push({ ...candidate, quoted: Boolean(m.next_cost) });
  }

  // New schools are alternatives for a single slot, not five simultaneous
  // purchases. The first manuscript unlocks the entire daily gift.
  const available = rules.schools.filter(
    (r) => !manuals.some((m) => m.school === r.school),
  );
  const slots = Math.min(rules.maxManuals - manuals.length, available.length);
  if (slots && rules.authorCost) {
    const costs = manualMaterials(rules.authorCost, inventory);
    const affordable = canPayManualCost(rules.authorCost, inventory);
    recommendations.push({
      id: null,
      nextLevel: 1,
      costs,
      affordable,
      ready: affordable,
      quoted: true,
      choices: available.map((rule) => ({
        school: rule.school,
        bonus: manualEffects(rule, 1),
      })),
      unknownStock:
        manualStock(inventory.res, 'herb') == null ||
        costs.some((c) => c.have == null),
    });
  }
  const before = dailyLimit(total);
  const after = dailyLimit(total + 1);
  for (const item of recommendations) {
    item.stone = item.costs.find((c) => c.key === 'stone').need;
    item.extraStone = after.stone - before.stone;
    item.extraExp = after.exp - before.exp;
    item.payback = Math.ceil(item.stone / item.extraStone);
  }
  recommendations.sort(
    (a, b) =>
      Number(b.ready) - Number(a.ready) ||
      Number(b.affordable) - Number(a.affordable) ||
      Number(a.unknownStock) - Number(b.unknownStock) ||
      a.stone - b.stone ||
      MANUAL_SCHOOLS.indexOf(a.school) - MANUAL_SCHOOLS.indexOf(b.school),
  );
  if (nextSeal && !manuals.some((m) => m.invalidCost)) {
    report.plan = sealPlan(
      nextSeal.remaining,
      manuals,
      slots,
      rules,
      inventory,
    );
  }
  return report;
}

export function deriveTomeAdvisor(snapshot) {
  try {
    return tomeReport(snapshot);
  } catch {
    // A malformed object can throw even while reading an array index.
    return { state: 'missing' };
  }
}
