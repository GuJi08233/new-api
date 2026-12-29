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
  EQUIP_SET_RULES,
  GEAR_AFFIX_COUNTS,
  GEAR_MOD_CAPS,
  MAX_GEAR_ENHANCE,
  gearRows,
  gearSnapshotReader,
  ownGearField,
  scaleGearVal,
} from '../cave/text';
import {
  ARTIFACT_COMPARE_SLOTS,
  compareArtifact,
  readArtifactGear,
} from './artifact_compare';

export const ARTIFACT_STATS = [
  ['damage', 'wendao.artifactCompare.stats.attack', '%'],
  ['vigor', 'wendao.artifactCompare.stats.hp'],
  ['speed', 'wendao.artifactCompare.stats.speed', '%'],
  ['ward', 'wendao.artifactCompare.stats.block'],
  ['haste', 'wendao.workbench.haste', '%'],
  ['focus', 'wendao.workbench.focus', '%'],
  ['dodge', 'wendao.workbench.dodge', '%'],
  ['regen', 'wendao.workbench.regen', '%'],
  ['reach', 'wendao.workbench.reach', '%'],
  ['pierce', 'wendao.workbench.pierce'],
];

// pkg/wendao/equip.go: MaxGearBag, GearEnchants and GearView. Leave room
// for enhancement rounding, weights and the sum of all four slots.
const MAX_BAG = 40;
const MAX_VALUE = Math.floor(Number.MAX_SAFE_INTEGER / 1024);
const ENCHANTS = ['edge', 'swift', 'spirit', 'guard', 'haste', 'focus'];
const INVALID = Symbol('invalid');
const valid = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;

export function artifactCompareView(input) {
  const read = gearSnapshotReader(INVALID);
  const hero = read(input, 'hero');
  const info = read(input, 'info');
  const journey = read(info, 'journey');
  return {
    gearBag:
      hero === undefined ? read(input, 'gearBag') : read(hero, 'gear_bag'),
    equipped:
      hero === undefined ? read(input, 'equipped') : read(hero, 'equip'),
    rules:
      info === undefined
        ? read(input, 'rules')
        : read(journey ?? info, 'equip'),
    candidateId: read(input, 'candidateId'),
  };
}

function validAffix({ stat, val }) {
  return (
    typeof stat === 'string' &&
    Object.hasOwn(GEAR_MOD_CAPS, stat) &&
    valid(val, MAX_VALUE) &&
    val > 0
  );
}

function gearView(source, id, read) {
  const gear = readArtifactGear(source, id, read);
  const {
    slot,
    quality,
    element,
    realm,
    enhance,
    enchant,
    score,
    base,
    affixes,
  } = gear;
  if (
    !ARTIFACT_COMPARE_SLOTS.includes(slot) ||
    (quality !== undefined && !valid(quality, GEAR_AFFIX_COUNTS.length - 1)) ||
    (element !== undefined && !valid(element, EQUIP_SET_RULES.length - 1)) ||
    (realm !== undefined && !valid(realm, 6)) ||
    (enhance !== undefined && !valid(enhance, MAX_GEAR_ENHANCE)) ||
    (enchant !== undefined && enchant !== '' && !ENCHANTS.includes(enchant)) ||
    (score !== undefined && !valid(score, MAX_VALUE)) ||
    (base !== undefined && !validAffix(base)) ||
    !affixes ||
    !affixes.every(validAffix)
  )
    return null;
  return gear;
}

function readRules(source, read) {
  const enchant_score = read(source, 'enchant_score');
  if (enchant_score !== undefined && !valid(enchant_score, MAX_VALUE))
    return null;
  const rules = { enchant_score, sets: [], enchants: [] };
  for (const [name, ids, field, bonuses] of [
    ['sets', EQUIP_SET_RULES.map((_, i) => i), 'element', ['two', 'four']],
    ['enchants', ENCHANTS, 'key', ['mods']],
  ]) {
    const table = read(source, name);
    if (table === undefined) continue;
    const entries = gearRows(table, ids.length, read);
    if (!entries) return null;
    const seen = new Set();
    for (const row of entries) {
      const id = read(row, field);
      if (!ids.includes(id) || seen.has(id)) return null;
      seen.add(id);
      const rule = Object.create(null);
      rule[field] = id;
      for (const key of bonuses) {
        const mods = read(row, key);
        if (mods === undefined) continue;
        const values = Object.create(null);
        for (const stat of Object.keys(GEAR_MOD_CAPS)) {
          const value = read(mods, stat);
          if (value === undefined) continue;
          if (!valid(value, MAX_VALUE)) return null;
          values[stat] = value;
        }
        rule[key] = values;
      }
      rules[name].push(rule);
    }
  }
  return rules;
}

// The picker and preview need these same fields while the advisor is closed.
// Exclude every occurrence of ambiguous IDs, even if one row is malformed.
export function readArtifactLoadout(view) {
  const read = gearSnapshotReader(INVALID);
  const bag = gearRows(read(view, 'gearBag'), MAX_BAG, read);
  const equipped = read(view, 'equipped');
  const rules = readRules(read(view, 'rules'), read);
  let incomplete = !bag || !rules || (bag.length > 0 && equipped === undefined);
  const byId = new Map();
  for (const row of bag ?? []) {
    const id = read(row, 'id');
    if (!valid(id) || !id) {
      // An unreadable row could hide a second copy of a selected ID.
      incomplete = true;
      continue;
    }
    byId.set(id, byId.has(id) ? null : gearView(row, id, read));
  }
  const gear_bag = [...byId.values()].filter(Boolean);
  const equip = Object.create(null);
  for (const slot of ARTIFACT_COMPARE_SLOTS) {
    const id = read(equipped, slot);
    if (id === undefined || id === 0) continue;
    const gear = byId.get(id);
    if (gear?.slot !== slot || !gear.base || gear.element === undefined)
      incomplete = true;
    if (valid(id) && id) equip[slot] = id;
  }
  const worn = new Set(Object.values(equip));
  const candidates = gear_bag.filter((gear) => !worn.has(gear.id));
  if (!candidates.length && bag?.length !== gear_bag.length) incomplete = true;
  return { gear_bag, equip, rules, candidates, incomplete };
}

const comparisons = new WeakSet();

export function artifactSelection(loadout, candidateId) {
  const { candidates, rules, incomplete } = loadout;
  const candidate = candidates.find((item) => item.id === candidateId);
  // Keep legacy compact items in the picker without claiming their missing
  // attributes or element are zero.
  let state = candidates.length ? 'choose' : 'empty';
  if (
    incomplete ||
    (candidate && (!candidate.base || candidate.element === undefined))
  )
    state = 'incomplete';
  else if (candidate) state = 'ready';
  const preview =
    state === 'ready'
      ? compareArtifact(loadout, candidateId, { equip: rules })
      : null;
  const selection = { state, candidateId: candidate?.id ?? 0, preview };
  comparisons.add(selection);
  return selection;
}

function affixDeltas(current, candidate, primary) {
  const deltas = new Map();
  for (const [gear, sign] of [
    [current, -1],
    [candidate, 1],
  ]) {
    if (!gear) continue;
    for (const { stat, val } of primary ? [gear.base] : gear.affixes) {
      const amount = scaleGearVal(val, gear.enhance);
      deltas.set(stat, (deltas.get(stat) ?? 0) + sign * amount);
    }
  }
  return Object.fromEntries([...deltas].filter(([, delta]) => delta !== 0));
}

export function deriveArtifactCompareAdvisor(input) {
  let shared = ownGearField(input, 'selection');
  if (!comparisons.has(shared)) {
    const view = artifactCompareView(input);
    shared = artifactSelection(readArtifactLoadout(view), view.candidateId);
  }
  const { state, preview } = shared;
  if (state !== 'ready') return { state };
  const {
    current,
    candidate,
    modDelta,
    scoreDelta,
    ratingScoreDelta,
    setChanges,
  } = preview;
  const gains = Object.create(null);
  const losses = Object.create(null);
  for (const [stat, delta] of Object.entries(modDelta)) {
    if (delta > 0) gains[stat] = delta;
    if (delta < 0) losses[stat] = delta;
  }
  const up = Object.keys(gains).length > 0;
  const down = Object.keys(losses).length > 0;
  // Score and build rating can rise even when an active set breaks or
  // enhancement is wasted against a cap. Prefer effective combat bonuses.
  let advice = 'flat';
  if (setChanges.some((change) => !change.preview)) advice = 'risk';
  else if (down) advice = up ? 'trade' : 'keep';
  else if (up) advice = 'upgrade';
  return {
    state,
    advice,
    candidateId: candidate.id,
    slot: candidate.slot,
    primary: affixDeltas(current, candidate, true),
    secondary: affixDeltas(current, candidate, false),
    gains,
    losses,
    scoreDelta,
    ratingScoreDelta,
    setChanges,
  };
}
