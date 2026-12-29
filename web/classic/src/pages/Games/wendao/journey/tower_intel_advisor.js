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

import content from '../doufa/content.json';
import { towerMilestones, towerScale } from './tower_advisor';

// tower_intel.go emits one of these pairs. Only these IDs can reach i18n.
const threats = new Map([
  ['breakShield', ['boss', 'shield']],
  ['burst', ['boss', 'charge']],
  ['dodge', ['waves', 'charge']],
  ['weave', ['waves', 'barrage']],
  ['focus', ['waves', 'ranged']],
]);

const defense = [
  'swift_tide',
  'iron_bastion',
  'mirror_echo',
  'ember_storm',
  'star_grace',
];
const offense = [
  'ember_storm',
  'star_grace',
  'mirror_echo',
  'swift_tide',
  'iron_bastion',
];

const invalid = Symbol();
const snapshots = new WeakMap();

function snapshotReader() {
  const cache = new WeakMap();
  return (source, key, array = false) => {
    if (!source || typeof source !== 'object') return invalid;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (fields.has(key)) return fields.get(key);
    let value = invalid;
    try {
      if (Array.isArray(source) === array)
        value = Object.hasOwn(source, key) ? source[key] : undefined;
    } catch {
      // An unreadable field must not turn into a valid optional default.
    }
    fields.set(key, value);
    return value;
  };
}

function rows(read, source, limit) {
  const length = read(source, 'length', true);
  if (!Number.isSafeInteger(length) || length < 0 || length > limit) return [];
  return Array.from({ length }, (_, index) => read(source, index, true));
}

// The guide and the advisor share a snapshot. Keep next_floor and ladder
// untouched until expansion, including when a field is an accessor.
export function readTowerIntel(tower) {
  if (snapshots.has(tower)) return tower;
  const read = snapshotReader();
  if (read(tower, 'unlocked') !== true) return null;
  const week = read(tower, 'week');
  const floor = read(tower, 'floor');
  const completed = read(tower, 'completed');
  if (
    typeof week !== 'string' ||
    !/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(week) ||
    !Number.isInteger(floor) ||
    floor < 0 ||
    (!Number.isSafeInteger(floor) && completed !== true)
  )
    return null;

  let intel = null;
  const source = read(tower, 'intel');
  const target = read(source, 'floor');
  if (
    (completed === undefined || completed === false) &&
    Number.isSafeInteger(target) &&
    target === floor + 1
  ) {
    const tip = read(source, 'tip');
    const expected = threats.get(tip);
    const tags = new Set(rows(read, read(source, 'tags'), 6));
    if (
      expected &&
      tags.size === 2 &&
      expected.every((tag) => tags.has(tag)) &&
      (target % 5 === 0) === (expected[0] === 'boss')
    )
      intel = Object.freeze({
        floor: target,
        tip,
        tags: Object.freeze([...expected]),
      });
  }
  // Legacy snapshots can still supply the guide without a preview.
  let hasPreview = false;
  try {
    hasPreview = !!intel && Object.hasOwn(tower, 'next_floor');
  } catch {
    hasPreview = false;
  }
  const view = Object.freeze({ week, floor, intel, hasPreview });
  snapshots.set(view, { tower, read });
  return view;
}

export function readIntelMilestones(view) {
  const snapshot = snapshots.get(view);
  if (!snapshot) return [];
  const { tower, read } = snapshot;
  const milestones = rows(read, read(tower, 'milestones'), 10).map((box) => {
    const reward = read(box, 'reward');
    return {
      tier: read(box, 'tier'),
      floor: read(box, 'floor'),
      claimed: read(box, 'claimed'),
      claimable: read(box, 'claimable'),
      reward: { stone: read(reward, 'stone'), herb: read(reward, 'herb') },
      exp: read(box, 'exp'),
    };
  });
  return towerMilestones({ milestones });
}

// Ladder rows have no intel. Match TowerFloor.intel() in tower_intel.go
// when the enemy list is available, including its guard-before-golem order.
function floorTip(read, row, boss) {
  const source = read(row, 'enemies');
  if (source === undefined) return undefined;
  const enemies = rows(read, source, 2);
  if (
    enemies.length !== (boss ? 1 : 2) ||
    new Set(enemies).size !== enemies.length
  )
    return invalid;
  for (const id of enemies) {
    if (typeof id !== 'string' || !Object.hasOwn(content.foes, id))
      return invalid;
    const { ai } = content.foes[id];
    if (ai === 'dummy' || (ai === 'boss') !== boss) return invalid;
  }
  if (boss) return enemies[0] === 'array_warden' ? 'breakShield' : 'burst';
  if (enemies.includes('abyss_guard') || enemies.includes('fox_guard'))
    return 'dodge';
  return enemies.includes('crystal_golem') ? 'weave' : 'focus';
}

function floorGap(read, tower, floor, hp, dmg, intel) {
  if (!floor) return null;
  // The Go ladder spans at most ten floors. Never substitute a best floor,
  // the next floor's duplicate, or a non-adjacent row for the cleared one.
  const previous = rows(read, read(tower, 'ladder'), 10).filter(
    (row) => read(row, 'floor') === floor,
  );
  if (previous.length !== 1) return null;
  const lastHP = towerScale(read(previous[0], 'hp'));
  const lastDmg = towerScale(read(previous[0], 'dmg'));
  if (!lastHP || !lastDmg || hp < lastHP || dmg < lastDmg) return null;
  const previousTip = floorTip(read, previous[0], floor % 5 === 0);
  const previousTags = threats.get(previousTip);
  // Compare the enemy multipliers to the cleared floor, rounded to 0.1%.
  return {
    previousTags:
      previousTags && previousTip !== intel.tip ? [...previousTags] : null,
    hp: Math.round(((hp - lastHP) * 1000) / lastHP) / 10,
    dmg: Math.round(((dmg - lastDmg) * 1000) / lastDmg) / 10,
  };
}

export function deriveTowerIntelAdvisor(input) {
  const view = readTowerIntel(input);
  if (!view?.hasPreview) return null;
  const { tower, read } = snapshots.get(view);
  const { intel, floor } = view;
  const ends = read(tower, 'ends');
  if (ends !== undefined && (!Number.isSafeInteger(ends) || ends <= 0))
    return null;
  const next = read(tower, 'next_floor');
  if (read(next, 'floor') !== intel.floor) return null;
  const boss = intel.tags[0] === 'boss';
  const enemyTip = floorTip(read, next, boss);
  const flag = read(next, 'boss');
  const kind = read(next, 'kind');
  if (
    (enemyTip !== undefined && enemyTip !== intel.tip) ||
    (flag !== undefined && flag !== boss) ||
    (kind !== undefined && kind !== (boss ? 'boss' : 'combat'))
  )
    return null;

  const hp = towerScale(read(next, 'hp'));
  const dmg = towerScale(read(next, 'dmg'));
  if (!hp || !dmg) return null;
  const gap = floorGap(read, tower, floor, hp, dmg, intel);
  const { tip } = intel;
  const priority =
    !gap || gap.hp === gap.dmg
      ? 'mechanic'
      : gap.dmg > gap.hp
        ? 'avoid'
        : 'sustain';
  const favorDefense =
    priority === 'avoid' ||
    (priority === 'mechanic' && (tip === 'dodge' || tip === 'weave'));
  // Multipliers already include this week's pair. Rank the matching
  // countermeasures without adding the enemy or hero bonuses again.
  const local = read(next, 'affixes');
  const keys = new Set(
    rows(read, local === undefined ? read(tower, 'affixes') : local, 5),
  );
  const ranked = (favorDefense ? defense : offense).filter((key) =>
    keys.has(key),
  );
  return {
    floor: intel.floor,
    tags: intel.tags,
    tip,
    hp,
    dmg,
    gap,
    priority,
    affixes: ranked.length <= 2 ? ranked : [],
  };
}
