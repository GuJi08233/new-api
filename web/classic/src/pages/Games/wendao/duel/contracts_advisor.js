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

import { REGION_IDS } from './text';

// pkg/wendao/duel.go issues three slots per board. Read only own fields,
// including array slots. Shared rewards and throwing getters are read once.
const failed = Symbol('unreadable');
const listViews = new WeakSet();
const count = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;

function record(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

// React may discard a memo during StrictMode or remount a closed sheet.
// Remember accessor results (including failures) on that snapshot only.
// Ordinary JSON fields are read directly and never retained in the cache.
const accessors = new WeakMap();

function read(source, key, fallback) {
  if (source === null || typeof source !== 'object') return failed;
  let fields = accessors.get(source);
  if (fields?.has(key)) {
    const value = fields.get(key);
    return value === undefined ? fallback : value;
  }
  let value;
  try {
    const field = Object.getOwnPropertyDescriptor(source, key);
    if (!field) return fallback;
    if (Object.hasOwn(field, 'value'))
      return field.value === undefined ? fallback : field.value;
    value = field.get ? Reflect.apply(field.get, source, []) : undefined;
  } catch {
    value = failed;
  }
  if (!fields) {
    fields = new Map();
    accessors.set(source, fields);
  }
  fields.set(key, value);
  return value === undefined ? fallback : value;
}

function arraySize(list) {
  try {
    if (!Array.isArray(list)) return null;
    const length = read(list, 'length');
    return count(length, 0xffffffff) ? length : null;
  } catch {
    return null;
  }
}

// Cost omits zero amounts. Retain the actual quote, never extrapolate it
// from region or tier. A task pays merit, a bounty pays resources only.
function contractReward(row, kind) {
  const reward = read(row, 'reward');
  const merit = read(row, 'merit', 0);
  if (!record(reward) || !count(merit)) return null;
  if (kind === 'task' ? merit === 0 : merit !== 0) return null;
  const stone = read(reward, 'stone');
  const herb = read(reward, 'herb', 0);
  const ore = read(reward, 'ore', 0);
  const rep = read(reward, 'rep', 0);
  if (!count(stone) || !stone || !count(herb) || !count(ore) || !count(rep))
    return null;
  return { reward: { stone, herb, ore, rep }, merit };
}

export function readContractRows(contracts, kind) {
  const length = arraySize(contracts);
  if (length === null) return { rows: [], partial: true };
  let partial = length > 3;
  const rows = [];
  const seen = new Set();
  const duplicates = new Set();
  for (let i = 0; i < Math.min(length, 3); i++) {
    const source = read(contracts, i);
    const id = read(source, 'id');
    // DuelBook.contract looks up the first matching ID before validating
    // the row. A malformed namesake still makes the action ambiguous.
    if (typeof id === 'string') {
      if (seen.has(id)) {
        duplicates.add(id);
        partial = true;
        continue;
      }
      seen.add(id);
    }
    const type = read(source, 'kind');
    const region = read(source, 'region');
    const tier = read(source, 'tier');
    if (
      !record(source) ||
      (kind !== undefined && kind !== type) ||
      (type !== 'task' && type !== 'bounty') ||
      typeof id !== 'string' ||
      !(type === 'task' ? /^t[1-3]$/ : /^b[1-3]$/).test(id) ||
      !count(region, REGION_IDS.length - 1) ||
      !count(tier, 3) ||
      tier === 0
    ) {
      partial = true;
      continue;
    }
    const done = read(source, 'done', false);
    const tries = read(source, 'tries');
    const quote = contractReward(source, type);
    rows.push({
      id,
      kind: type,
      region,
      tier,
      done: typeof done === 'boolean' ? done : null,
      tries: count(tries) ? tries : null,
      merit: quote?.merit ?? 0,
      reward: quote?.reward ?? null,
    });
  }
  return { rows: rows.filter((row) => !duplicates.has(row.id)), partial };
}

export function activeDuelKind(active) {
  const kind = read(active, 'kind');
  return typeof kind === 'string' ? kind : null;
}

// Both entry points use the same bounded, own-field snapshot for the
// region map, active notice, action buttons and read-only advisors.
export function readContractBook(source) {
  if (!record(source)) return null;
  const flags = read(source, 'open');
  const size = arraySize(flags) ?? 0;
  const open = REGION_IDS.map((_, i) => {
    const flag = i < size ? read(flags, i) : null;
    return typeof flag === 'boolean' ? flag : null;
  });
  const active = read(source, 'active');
  const token = read(active, 'token');
  const bounties = readContractRows(read(source, 'bounties'), 'bounty');
  const tasks = readContractRows(read(source, 'tasks'), 'task');
  return {
    day: read(source, 'day'),
    open,
    active:
      active == null
        ? null
        : {
            kind: activeDuelKind(active),
            id: read(active, 'id'),
            token: typeof token === 'string' ? token : null,
          },
    bounties: bounties.rows,
    bountiesPartial: bounties.partial,
    tasks: tasks.rows,
    tasksPartial: tasks.partial,
    arms: read(source, 'arms'),
    trials: read(source, 'trials'),
    spar_limit: read(source, 'spar_limit'),
    spar_wins: read(source, 'spar_wins'),
  };
}

export function contractTriesLimit(world) {
  const limit = world == null ? 2 : read(world, 'contract_tries', 2);
  return count(limit) && limit > 0 ? limit : null;
}

export function readContractDaily(sect, includeTasks = false) {
  if (sect == null) return undefined;
  const daily = read(sect, 'daily');
  if (daily == null) return undefined;
  if (!record(daily)) return { day: null };
  const day = read(daily, 'day');
  const reset = read(daily, 'reset_at');
  const calendar = {
    day: typeof day === 'string' ? day : null,
    reset_at: reset === undefined || count(reset) ? reset : null,
  };
  if (!includeTasks) return calendar;
  // The sect path also renders the original daily claims. Preserve task
  // indices while sharing exactly the same calendar with that panel.
  const rerolls = read(daily, 'rerolls_left');
  return {
    ...calendar,
    tasks: read(daily, 'tasks'),
    chest: read(daily, 'chest'),
    streak: read(daily, 'streak'),
    reward: read(daily, 'reward'),
    streak_bonus: read(daily, 'streak_bonus'),
    rerolls_left: count(rerolls) ? rerolls : 0,
  };
}

const validDay = (day) =>
  typeof day === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().startsWith(day);

// RollSaveDaily changes the board and DailyView together. reset_at is the
// next server-local midnight, independent of the browser's time zone.
function contractCalendar(input) {
  const day = read(input, 'day');
  const daily = read(input, 'daily');
  if (!validDay(day)) return { day: null, period: 'unknown' };
  if (daily == null) return { day, period: 'daily' };
  const current = read(daily, 'day');
  if (!record(daily) || !validDay(current)) return { day, period: 'unknown' };
  if (current !== day) return { day, period: 'stale' };
  const resetAt = read(daily, 'reset_at');
  if (resetAt === undefined) return { day, period: 'daily' };
  if (!count(resetAt, 253402300799) || !resetAt)
    return { day, period: 'unknown' };
  const offset = Date.parse(day) / 1000 + 86400 - resetAt;
  if (offset < -12 * 3600 || offset > 14 * 3600 || offset % 60 !== 0)
    return { day, period: 'unknown' };
  return { day, period: 'daily', resetAt };
}

export function contractPeriod(calendar, seconds) {
  if (!Object.hasOwn(calendar, 'resetAt') || seconds == null)
    return calendar.period;
  const { resetAt } = calendar;
  if (!count(seconds, 253402300799) || seconds < resetAt - 25 * 3600)
    return 'unknown';
  if (seconds >= resetAt) return 'stale';
  return seconds >= resetAt - 3600 ? 'soon' : 'current';
}

// Shared by the original action list and the read-only report. The list
// needs these fields even while the advisor is collapsed.
export function contractListView(input) {
  if (!record(input)) input = null;
  const list = readContractRows(read(input, 'contracts'), read(input, 'kind'));
  const open = read(input, 'open');
  const size = arraySize(open);
  const limit = read(input, 'maxTries', 2);
  const maxTries = count(limit) && limit > 0 ? limit : null;
  const active = read(input, 'active');
  const activeKind = activeDuelKind(active);
  const activeId = read(active, 'id');
  for (const row of list.rows) {
    const flag =
      size !== null && row.region < size ? read(open, row.region) : undefined;
    row.open = typeof flag === 'boolean' ? flag : null;
    row.active =
      record(active) && activeKind === row.kind && activeId === row.id;
    if (!maxTries || !count(row.tries, maxTries)) row.tries = null;
    if (row.reward) Object.freeze(row.reward);
    Object.freeze(row);
  }
  const view = {
    rows: Object.freeze(list.rows),
    partial: list.partial || read(input, 'partial', false) !== false,
    maxTries,
    occupied: active != null,
    calendar: Object.freeze(contractCalendar(input)),
  };
  listViews.add(view);
  return Object.freeze(view);
}

export function contractStatus(row, view, period, blocked, busy) {
  if (row.active) return 'active';
  if (row.done) return 'done';
  if (row.tries === 0) return 'spent';
  if (row.open === false) return 'locked';
  if (
    row.done === null ||
    row.tries === null ||
    row.open === null ||
    !row.reward
  )
    return 'unknown';
  if (period === 'stale' || period === 'unknown') return period;
  if (view.occupied) return 'occupied';
  if (blocked !== false) return 'blocked';
  if (busy !== false) return 'busy';
  return 'ready';
}

// Tier 2 adds an elite to wave three. Tier 3 adds a standalone boss wave
// after wave two. Compare like units only, with no assumed win probability.
export function deriveContractsAdvisor(input) {
  // Only the exact view prepared by the action list may bypass validation.
  const prepared = read(input, 'view');
  const reuse = listViews.has(prepared);
  const view = reuse ? prepared : contractListView(input);
  const seconds = read(input, 'seconds');
  let period = contractPeriod(view.calendar, seconds);
  if (
    reuse &&
    seconds === undefined &&
    Object.hasOwn(view.calendar, 'resetAt')
  ) {
    const selected = read(input, 'period', period);
    period = ['daily', 'current', 'soon', 'stale', 'unknown'].includes(selected)
      ? selected
      : 'unknown';
  }
  const blocked = read(input, 'blocked', false);
  const busy = read(input, 'busy', false);
  const rows = view.rows.map((row, index) => {
    const { tier, region, kind, reward, tries } = row;
    const status = contractStatus(row, view, period, blocked, busy);
    const waves = tier === 1 ? 2 : 3;
    const payout = kind === 'task' ? row.merit : reward?.stone;
    return {
      ...row,
      index,
      status,
      waves,
      hp: 90 + 12 * tier + 8 * region,
      damage: 85 + 8 * tier + 5 * region,
      perWave: reward ? payout / waves : null,
      lastTry: status === 'ready' && tries === 1,
      priority: null,
    };
  });
  for (const kind of ['bounty', 'task']) {
    const ready = rows.filter(
      (row) => row.kind === kind && row.status === 'ready',
    );
    ready.sort(
      (a, b) =>
        Number(a.lastTry) - Number(b.lastTry) ||
        // Adjacent safe integers can round to the same quotient.
        Number(
          BigInt(kind === 'task' ? b.merit : b.reward.stone) * BigInt(a.waves) -
            BigInt(kind === 'task' ? a.merit : a.reward.stone) *
              BigInt(b.waves),
        ) ||
        a.tier - b.tier ||
        a.region - b.region ||
        a.index - b.index,
    );
    ready.forEach((row, i) => {
      row.priority = i + 1;
    });
  }
  return {
    day: view.calendar.day,
    period,
    rows,
    maxTries: view.maxTries,
    partial: view.partial,
  };
}
