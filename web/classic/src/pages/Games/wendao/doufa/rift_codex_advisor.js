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

import content from './content.json';
import { MAX_CLEARED, riftSimulation } from './rift_codex';
import { getTribulationLevels } from './text';

const inRange = (value, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// A core blessing also occurs in the scored catalog. Cache each own field for
// this derivation only, including slots of arrays shared by malformed inputs.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key) => {
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key))
      fields.set(key, Object.hasOwn(source, key) ? source[key] : undefined);
    return fields.get(key);
  };
}

function tribulationComparison(simulation, level, read) {
  if (!isRecord(simulation) || read(simulation, 'reachable') !== true)
    return null;
  const floors = read(simulation, 'floors');
  const cleared = read(simulation, 'cleared');
  const tribulation = read(simulation, 'tribulation');
  const rows = read(simulation, 'byTribulation');
  const rules = getTribulationLevels((name) => name);
  if (
    !inRange(floors, 0, MAX_CLEARED - 1) ||
    !inRange(cleared, 0, MAX_CLEARED) ||
    !inRange(tribulation, 0, rules.length - 1) ||
    !inRange(level, 0, rules.length - 1) ||
    !Array.isArray(rows) ||
    read(rows, 'length') !== rules.length
  ) {
    return null;
  }

  // Verify reachability and capped percentages against the same codex rules.
  const expected = riftSimulation(cleared, floors, tribulation);
  if (!expected.reachable) return null;
  const levels = [];
  for (const rule of rules) {
    const row = read(rows, rule.level);
    const { hpPct, dmgPct } = expected.byTribulation[rule.level];
    if (
      !isRecord(row) ||
      read(row, 'tribulation') !== rule.level ||
      read(row, 'floors') !== floors ||
      read(row, 'cleared') !== cleared ||
      read(row, 'hpPct') !== hpPct ||
      read(row, 'dmgPct') !== dmgPct
    ) {
      return null;
    }
    levels.push({
      name: rule.name,
      selected: rule.level === level,
      hpPct,
      dmgPct,
      bonus: rule.crystalPct,
    });
  }
  return { floor: floors + 1, levels };
}

function synergyPlan(core, blessings, read) {
  const catalog = content.blessings;
  if (
    !Array.isArray(core) ||
    read(core, 'length') !== 3 ||
    !Array.isArray(blessings) ||
    read(blessings, 'length') !== catalog.length
  ) {
    return null;
  }

  const scores = new Map();
  for (let i = 0; i < catalog.length; i++) {
    const item = read(blessings, i);
    if (!isRecord(item)) return null;
    const id = read(item, 'id');
    const score = read(item, 'score');
    if (typeof id !== 'string' || scores.has(id) || !inRange(score, 0, 100))
      return null;
    scores.set(id, score);
  }
  if (catalog.some(({ id }) => !scores.has(id))) return null;

  const chosen = new Set();
  for (let i = 0; i < 3; i++) {
    const item = read(core, i);
    if (!isRecord(item)) return null;
    const id = read(item, 'id');
    if (!scores.has(id) || chosen.has(id)) return null;
    chosen.add(id);
  }

  // Project the recommended opening. Sort only fresh lists of alternatives
  // so equal scores keep their original catalog order.
  const schools = content.rift_synergies.map(({ tag }) => {
    const school = catalog.filter((item) => item.tag === tag);
    const remaining = school.filter(({ id }) => !chosen.has(id));
    const count = school.length - remaining.length;
    const needTwo = Math.max(0, 2 - count);
    const needThree = Math.max(0, 3 - count);
    const suggestions = remaining
      .sort((a, b) => scores.get(b.id) - scores.get(a.id))
      .slice(0, needTwo || needThree)
      .map(({ id }) => id);
    return { tag, count, needTwo, needThree, suggestions };
  });
  return { core: [...chosen], schools };
}

export function deriveRiftCodexAdvisor(snapshot) {
  try {
    if (!isRecord(snapshot)) return null;
    const read = snapshotReader();
    const comparison = tribulationComparison(
      read(snapshot, 'simulation'),
      read(snapshot, 'level'),
      read,
    );
    if (!comparison) return null;
    const plan = synergyPlan(
      read(snapshot, 'core'),
      read(snapshot, 'blessings'),
      read,
    );
    return plan ? { ...comparison, ...plan } : null;
  } catch {
    // An unreadable slot, getter or revoked proxy invalidates this preview.
    return null;
  }
}
