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

export const memoirAxes = Object.freeze([
  'realm',
  'relic',
  'beast',
  'sect',
  'experience',
]);
const personas = ['sword', 'alchemy', 'beast', 'sect', 'ranger', 'wanderer'];

// JourneyMemoirFromSave writes ten thematic chapters in this order. The
// third column checks the server's done flag, including the two relic paths.
const maxCount = Number.MAX_SAFE_INTEGER;
const chapters = [
  ['realm', { realm: 6, layer: 9 }, (s) => s.layer > 0],
  ['tree', { level: 10 }, (s) => s.level >= 2],
  [
    'relic',
    { refine: 10, ascended: maxCount },
    (s) => s.refine > 0 || s.ascended > 0,
  ],
  ['alchemy', { mastery: 50 }, (s) => s.mastery > 0],
  ['beast', { species: 6, awaken: 3 }, (s) => s.species > 0],
  ['atlas', { found: 18, total: 18 }, (s) => s.found > 0],
  ['sect', { hall: 10, records: 3 }, (s) => s.hall > 0],
  ['riddle', { streak: maxCount }, (s) => s.streak > 0],
  ['alliance', { level: 5 }, (s) => s.level > 0],
  ['tower', { best: maxCount }, (s) => s.best > 0],
];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Never carry response objects, inherited values or extra interpolation
// options into the chart, translated details, clipboard or advisor.
export function readJourneyMemoir(source) {
  const seen = new WeakMap();
  function read(object, key) {
    let fields = seen.get(object);
    if (!fields) {
      fields = new Map();
      seen.set(object, fields);
    }
    if (!fields.has(key)) {
      fields.set(key, Object.hasOwn(object, key) ? object[key] : undefined);
    }
    return fields.get(key);
  }

  try {
    if (!isRecord(source)) return null;
    const persona = read(source, 'persona');
    const title = read(source, 'title');
    const scores = read(source, 'radar');
    const rows = read(source, 'chapters');
    if (
      !personas.includes(persona) ||
      typeof title !== 'string' ||
      !isRecord(scores) ||
      !Array.isArray(rows) ||
      read(rows, 'length') !== chapters.length
    ) {
      return null;
    }

    const radar = Object.create(null);
    for (const axis of memoirAxes) {
      const score = read(scores, axis);
      if (!Number.isInteger(score) || score < 0 || score > 100) return null;
      radar[axis] = score;
    }

    // Even the first layer scores one point. A save without a hero has
    // no identity or progress; the atlas catalogue size is still present.
    const hasHero = radar.realm > 0;
    if (
      !hasHero &&
      (persona !== 'wanderer' ||
        title !== '' ||
        memoirAxes.some((axis) => radar[axis] !== 0))
    ) {
      return null;
    }

    const result = [];
    for (const [index, [id, limits, reached]] of chapters.entries()) {
      const row = read(rows, index);
      if (!isRecord(row) || read(row, 'id') !== id) return null;
      const done = read(row, 'done');
      const raw = read(row, 'stats');
      if (typeof done !== 'boolean' || !isRecord(raw)) return null;
      const stats = Object.create(null);
      for (const [key, limit] of Object.entries(limits)) {
        const n = read(raw, key);
        if (!Number.isSafeInteger(n) || n < 0 || n > limit) return null;
        if (!hasHero && key !== 'total' && n !== 0) return null;
        stats[key] = n;
      }
      if (id === 'realm' && done !== hasHero) return null;
      if (id === 'tree' && hasHero && stats.level === 0) return null;
      if (id === 'atlas' && stats.total !== limits.total) return null;
      if (done !== reached(stats)) return null;
      result.push({ id, done, stats });
    }
    // Only a founded sect has teaching records or a Dao riddle streak.
    const sect = result[6];
    const riddle = result[7];
    if (!sect.done && (sect.stats.records > 0 || riddle.done)) return null;
    return { persona, title, radar, chapters: result };
  } catch {
    // A throwing getter or a revoked proxy invalidates the whole snapshot.
    return null;
  }
}

export function deriveJourneyMemoirAdvisor(memoir) {
  const snapshot = readJourneyMemoir(memoir);
  if (!snapshot) return null;
  if (!snapshot.chapters[0].done) return { noHero: true };

  // Chapter numbers are positions in the book, never dates or elapsed days.
  const nodes = snapshot.chapters.map(({ id, done }, index) => ({
    id,
    done,
    number: index + 1,
  }));
  const reached = nodes.filter((node) => node.done);
  const first = reached[0];
  const last = reached[reached.length - 1];
  const span = last.number - first.number + 1;
  const gaps = nodes.filter((node) => !node.done && node.number < last.number);
  const ahead = nodes.slice(last.number);
  const next = gaps[0] ?? ahead[0] ?? null;
  return {
    noHero: false,
    nodes,
    first,
    last,
    span,
    done: reached.length,
    density: Math.round((reached.length * 100) / span),
    gaps,
    ahead,
    next,
    treeLevel: snapshot.chapters[1].stats.level,
  };
}
