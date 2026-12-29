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

import { BEAST_KINDS, currentBeastBonds } from '../cave/beast_advisor';
import { beastSynergySnapshot, isBeastSynergySnapshot } from './beast_synergy';

// pkg/wendao: BeastSlots(MaxRoomLevel) = 1 + 14 / 4 (integer division).
const MAX_BEAST_SLOTS = 4;

// A species can complete two different bonds with the same id. Keep the
// actual rows in the plan so their effects stay in the correct group.
function bestCombination(rows, eggs, occupied, slots) {
  const goals = rows.filter(
    (row) => !row.active && row.goal === 'collect' && row.candidates.length,
  );
  if (!goals.length) return null;

  const pending = new Set(eggs.map((egg) => egg.kind));
  const pool = BEAST_KINDS.filter((kind) =>
    goals.some(({ candidates }) => candidates.includes(kind)),
  );
  const plans = [];
  // Six species give at most 63 non-empty subsets. Prefer a combination
  // that fits, then more unlocks per species, then the smaller set.
  for (let mask = 1; mask < 1 << pool.length; mask++) {
    const kinds = pool.filter((_, index) => mask & (1 << index));
    const unlocks = goals.filter(
      ({ candidates, missing }) =>
        kinds.filter((kind) => candidates.includes(kind)).length >= missing,
    );
    if (!unlocks.length) continue;
    const hatching = kinds.filter((kind) => pending.has(kind));
    const required = occupied + kinds.length - hatching.length;
    const extraSlots = Math.max(0, required - slots);
    const slotLimit = required > MAX_BEAST_SLOTS ? MAX_BEAST_SLOTS : 0;
    plans.push({ kinds, hatching, extraSlots, slotLimit, unlocks });
  }
  plans.sort(
    (a, b) =>
      a.slotLimit - b.slotLimit ||
      a.extraSlots - b.extraSlots ||
      b.unlocks.length / b.kinds.length - a.unlocks.length / a.kinds.length ||
      a.kinds.length - b.kinds.length ||
      b.hatching.length - a.hatching.length,
  );
  return plans[0] ?? null;
}

function bondGroup(rows, plan) {
  const total = Object.create(null);
  const gain = Object.create(null);
  let active = 0;
  for (const row of rows) {
    row.planned = plan?.unlocks.includes(row) ?? false;
    if (!row.active && !row.planned) continue;
    if (row.active) active++;
    const effects = row.active ? total : gain;
    for (const [stat, value] of Object.entries(row.bonus)) {
      effects[stat] = (effects[stat] ?? 0) + value;
    }
  }
  return { rows, active, total, gain };
}

export function deriveBeastSynergyAdvisor(hero, prepared) {
  const snapshot = isBeastSynergySnapshot(prepared, hero)
    ? prepared
    : beastSynergySnapshot(hero);
  if (!snapshot.available) return null;
  const { beasts, eggs, bonds, live, items, read } = snapshot;
  const combat = snapshot.combat.map((row) => ({ ...row }));
  const hatched = beasts.map(({ kind, stage, awaken, bond }) => ({
    kind,
    hatched: true,
    stage,
    awaken:
      stage === 2 && Number.isInteger(awaken) && awaken > 0 && awaken <= 3
        ? awaken
        : 0,
    bond: Number.isInteger(bond) && bond >= 0 && bond <= 100 ? bond : 0,
  }));
  const activeIds = items(read(bonds, 'current_active_ids'));
  const cultivation = currentBeastBonds(hatched).map((rule) => {
    const { id, target, required_kinds, missing_kinds } = rule;
    // Prefer a coherent live HeroView row. Legacy battle rows use "active"
    // and must never count as current ownership, even for matching ids.
    const view = live.find((row) => {
      if (read(row, 'id') !== id || read(row, 'target') !== target)
        return false;
      const progress = read(row, 'progress');
      return (
        Number.isSafeInteger(progress) &&
        progress >= 0 &&
        progress <= target &&
        read(row, 'unlocked') === (progress === target)
      );
    });
    const progress =
      read(view, 'progress') ??
      (activeIds.includes(id) ? target : rule.progress);
    const bonus = { ...rule.bonus };
    for (const stat of Object.keys(bonus)) {
      const value = read(read(view, 'bonus'), stat);
      if (Number.isSafeInteger(value) && value > 0 && value <= 100)
        bonus[stat] = value;
    }
    return {
      id,
      target,
      active: progress === target,
      missing: target - progress,
      goal: required_kinds.length === target ? 'collect' : id,
      // A partial roster cannot identify which specific kinds are missing.
      candidates: progress === rule.progress ? missing_kinds : [],
      bonus,
    };
  });
  const slots = read(hero, 'beast_slots');
  const plan = bestCombination(
    [...combat, ...cultivation],
    eggs,
    beasts.length + eggs.length,
    Number.isSafeInteger(slots) && slots >= 0 ? slots : Infinity,
  );
  return {
    combat: bondGroup(combat, plan),
    cultivation: bondGroup(cultivation, plan),
    plan,
  };
}
