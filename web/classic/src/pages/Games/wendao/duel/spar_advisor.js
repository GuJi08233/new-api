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

// DuelView, SparSetup and SparReward in pkg/wendao/duel.go. Rankings are
// projections, not a live copy of the opponent used to start the fight.
const MAX_REALM = 6;
const MAX_LAYER = 9;
const REWARD_WINS = 3;
const BOARD_SIZE = 20;
const MS_PER_DAY = 86400000;
const LAST_DAY = Date.UTC(9999, 11, 31) / MS_PER_DAY;
const invalid = Symbol('invalid');
const integer = (value, min, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) &&
  !Object.is(value, -0) &&
  value >= min &&
  value <= max;

function record(value) {
  if (!value || typeof value !== 'object' || value === Object.prototype)
    return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return (
      !Array.isArray(value) &&
      (prototype === Object.prototype || prototype === null)
    );
  } catch {
    return false;
  }
}

// Never call an accessor. Cache failures too, including aliased rows and
// proxies whose descriptor changes between inspections.
function snapshotReader() {
  const cache = new WeakMap();
  const records = new WeakMap();
  function isRecord(source) {
    if (source == null || typeof source !== 'object') return false;
    if (!records.has(source)) records.set(source, record(source));
    return records.get(source);
  }
  function read(source, key) {
    if (source == null) return undefined;
    if (typeof source !== 'object') return invalid;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (fields.has(key)) return fields.get(key);
    let value = invalid;
    try {
      const arrayField = typeof key === 'number' || key === 'length';
      if (arrayField ? Array.isArray(source) : isRecord(source)) {
        const field = Object.getOwnPropertyDescriptor(source, key);
        if (!field) value = undefined;
        else if (Object.hasOwn(field, 'value')) value = field.value;
      }
    } catch {
      // Revoked or otherwise unreadable snapshot.
    }
    fields.set(key, value);
    return value;
  }
  return { read, isRecord };
}

function profile(read, source) {
  const realm = read(source, 'realm');
  const layer = read(source, 'layer');
  const style = read(source, 'class');
  if (
    !integer(realm, 0, MAX_REALM) ||
    !integer(layer, 1, MAX_LAYER) ||
    !['warrior', 'mage', 'ranger'].includes(style)
  )
    return null;
  return { realm, layer, style };
}

function sparMatch(player, target) {
  const { realm, layer, style } = target;
  const bonus = (layer - 1) * 2;
  let hp = 85 + realm * 22 + bonus;
  let damage = 80 + realm * 15 + bonus;
  if (style === 'warrior') {
    hp += 10;
    damage += 5;
  } else if (style === 'mage') {
    hp -= 5;
    damage += 14;
  } else {
    damage += 10;
  }
  // Only valid profiles enter the formula, so the Go clamps never change
  // these percentages. Risk compares progression only, not win probability.
  const scale = { hp, damage };
  const reward = { stone: 120 + realm * 40, rep: 15, essence: 15 };
  if (!player) return { scale, reward, gap: null };
  const realms = realm - player.realm;
  const layers = layer - player.layer;
  const risk = Math.sign(realms || (Math.abs(layers) >= 3 ? layers : 0));
  return { scale, reward, gap: { realms, layers, risk } };
}

function sparCandidates(read, data, board, player, activeId) {
  const empty = { candidates: [], partial: true };
  if (!['realm', 'gear', 'tower'].includes(board)) return empty;
  const source = read(data, 'board');
  if (source !== undefined && source !== board) return empty;
  const viewer =
    source === undefined
      ? read(data, 'self')
      : read(read(data, 'me'), 'user_id');
  const rows = read(data, board);
  const size = read(rows, 'length');
  if (!integer(viewer, 1) || !integer(size, 0, BOARD_SIZE)) return empty;

  const seen = new Set();
  const candidates = [];
  let partial = false;
  for (let i = 0; i < size; i++) {
    const row = read(rows, i);
    const id = read(row, 'user_id');
    const rank = read(row, 'rank');
    if (!integer(id, 1) || rank !== i + 1 || seen.has(id)) return empty;
    seen.add(id);
    if (id === viewer) continue;
    const target = profile(read, row);
    if (!target) {
      partial = true;
      continue;
    }
    candidates.push({
      rank,
      current: activeId === String(id),
      target,
      ...sparMatch(player, target),
    });
  }
  return { candidates, partial };
}

export function deriveSparAdvisor(snapshot, day) {
  const { read, isRecord } = snapshotReader();
  const hero = read(snapshot, 'hero');
  const world = read(snapshot, 'world');
  const data = read(snapshot, 'data');
  const board = read(snapshot, 'board');
  const book = read(world, 'duelBook');
  // RollSaveDaily resets the duel book and sect tasks at server-local
  // midnight. The hero and sect can refresh independently of the book.
  const bookDay = read(book, 'day');
  const tide = read(hero, 'tide');
  const sect = read(read(snapshot, 'sectState'), 'sect');
  const calendar = read(sect, 'daily');
  const resetAt = read(calendar, 'reset_at');
  let current =
    integer(day, 0, LAST_DAY) &&
    bookDay === new Date(day * MS_PER_DAY).toISOString().slice(0, 10) &&
    (tide == null || read(tide, 'day') === bookDay);
  if (current && calendar != null) {
    // DailyView.reset_at is the next midnight in UTC−12 through UTC+14.
    const midnight = (day + 1) * 86400;
    current =
      read(calendar, 'day') === bookDay &&
      integer(resetAt, midnight - 14 * 3600, midnight + 12 * 3600) &&
      resetAt % 60 === 0;
  }
  const wins = read(book, 'spar_wins');
  const limit = read(book, 'spar_limit');
  const daily =
    current && limit === REWARD_WINS && integer(wins, 0, limit)
      ? { wins, limit, remaining: limit - wins }
      : null;

  const active = current ? read(book, 'active') : null;
  const activeId = read(active, 'kind') === 'spar' ? read(active, 'id') : null;
  const player = profile(read, hero);
  const battle = read(hero, 'battle');
  const conflicts = [];
  let uncertain = !current || !player;
  for (const [kind, ...values] of [
    ['battle', active, battle],
    ['travel', read(hero, 'travel'), read(read(world, 'travel'), 'active')],
    [
      'meditation',
      read(hero, 'meditation'),
      read(read(world, 'meditation'), 'active'),
    ],
  ]) {
    if (values.some(isRecord)) conflicts.push(kind);
    if (values.some((value) => value != null && !isRecord(value)))
      uncertain = true;
  }
  return {
    daily,
    resetAt: current ? resetAt : null,
    duelOnly: isRecord(active) && !isRecord(battle),
    player,
    conflicts,
    uncertain,
    ...sparCandidates(read, data, board, player, activeId),
  };
}
