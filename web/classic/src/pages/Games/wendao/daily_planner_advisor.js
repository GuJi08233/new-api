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
  activities,
  buildDailyPlanner,
  completionFlags,
  localDayKeys,
  isoWeekFor,
} from './daily_planner';

const HOUR = 3600;
const DAY = 24 * HOUR;
const invalid = Symbol('unreadable');
const accessors = new WeakMap();
const snapshots = new WeakMap();
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const year10000 = Date.UTC(10000, 0, 1) / 1000;
const timestamp = (n) => count(n) && n > 0 && n < year10000;
const flag = (value) => typeof value === 'boolean';
const day = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

function record(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

// Card, modal and report can share a snapshot, even across a StrictMode remount.
// Remember only accessors (including failures). Never follow the prototype or
// turn a failed read into the default for an omitted field.
export function plannerField(source, key, array = false) {
  if (source == null) return undefined;
  if (typeof source !== 'object') return invalid;
  let cache = accessors.get(source);
  if (cache?.has(key)) return cache.get(key);
  let value = invalid;
  try {
    if (Array.isArray(source) !== array) return invalid;
    const field = Object.getOwnPropertyDescriptor(source, key);
    if (!field) return key in source ? invalid : undefined;
    if (Object.hasOwn(field, 'value')) return field.value;
    if (field.get) value = Reflect.apply(field.get, source, []);
  } catch {
    // A revoked proxy or throwing getter is not a usable value.
  }
  if (!cache) {
    cache = new Map();
    accessors.set(source, cache);
  }
  cache.set(key, value);
  return value;
}

export function dailyPlannerInputs(shell) {
  return {
    hero: plannerField(plannerField(shell, 'heroState'), 'hero'),
    sect: plannerField(plannerField(shell, 'sectState'), 'sect'),
    world: plannerField(shell, 'worldState'),
    todos: plannerField(plannerField(shell, 'agenda'), 'todos'),
  };
}

function slots(list, limit, valid = record) {
  const length = plannerField(list, 'length', true);
  if (!count(length) || length > limit) return null;
  const rows = [];
  for (let i = 0; i < length; i++) {
    const row = plannerField(list, i, true);
    if (!valid(row) || rows.includes(row)) return null;
    rows.push(row);
  }
  return rows;
}

const commonFields = {
  unlocked: flag,
  clock_skew: flag,
  clock_stale: flag,
  full: flag,
  day,
  reset_at: timestamp,
  ends: timestamp,
};
const taskFields = {
  __proto__: null,
  fortune_tree: { limit: count, remaining: count },
  beast_hunt: { limit: count, remaining: count },
  beast_care: { limit: count, remaining: count },
  heart_mirror: { step: (n) => count(n) && n <= 3, gift: record },
  divination: { lot: (n) => count(n) && n <= 3, can_draw: flag },
  cave_incense: { receipt: record },
  tome_study: { total_level: count },
};
const chestFields = {
  __proto__: null,
  tower: 'milestones',
  weekly_exam: 'tiers',
  activity_chests: 'tiers',
};

// Project just the fields the original checklist consumes. A bad field makes
// its activity unknown, without discarding independent, valid activities.
function activityView(key, source) {
  if (!record(source)) return null;
  const view = Object.create(null);
  const fields = { __proto__: null, ...commonFields, ...taskFields[key] };
  if (completionFlags[key]) fields[completionFlags[key]] = flag;
  for (const [name, valid] of Object.entries(fields)) {
    const value = plannerField(source, name);
    if (value === undefined) continue;
    if (!valid(value)) return null;
    view[name] = value;
  }
  if (
    view.limit !== undefined &&
    (!view.limit || !count(view.remaining) || view.remaining > view.limit)
  )
    return null;
  if (key === 'garden_ward') {
    const last = plannerField(source, 'last_report');
    if (last !== undefined) {
      const date = plannerField(last, 'day');
      if (!record(last) || !day(date) || date > view.day) return null;
      view.last_report = { day: date };
    }
    const gain = plannerField(source, 'base_gain');
    if (gain !== undefined) {
      const herb = plannerField(gain, 'herb');
      const stone = plannerField(gain, 'stone');
      if (
        !record(gain) ||
        ![herb, stone].every((n) => n === undefined || count(n))
      )
        return null;
      view.base_gain = { herb, stone };
    }
  }
  if (key === 'cave_incense' && !view.receipt)
    view.options = slots(plannerField(source, 'options'), 3);
  if (key === 'beast_care') {
    const ids = plannerField(source, 'petted_ids');
    if (ids != null) {
      view.petted_ids = slots(ids, 2, count);
      if (!view.petted_ids) return null;
    }
  }
  const field = chestFields[key];
  if (!field) return view;
  const week = plannerField(source, 'week');
  if (week !== undefined) {
    if (
      typeof week !== 'string' ||
      !/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(week)
    )
      return null;
    view.week = week;
  }
  const tiers = slots(plannerField(source, field), 3);
  if (!tiers?.length) return view;
  view[field] = [];
  for (const tier of tiers) {
    const claimed = plannerField(tier, 'claimed');
    const claimable = plannerField(tier, 'claimable');
    if (!flag(claimed) || !flag(claimable) || (claimed && claimable))
      return null;
    view[field].push({ claimed, claimable, tier });
  }
  return view;
}

// The checklist needs only the claim flags. Validate the extra tier metadata
// on expansion, before including the activity in either totals or previews.
function readyTiers(key, tiers) {
  const ready = [];
  const seen = new Set();
  for (const { claimed, claimable, tier } of tiers) {
    const index = plannerField(tier, 'tier');
    if (index !== undefined) {
      // Tower rewards are numbered 1–3. Chest and exam tiers start at zero.
      const first = key === 'tower' ? 1 : 0;
      if (
        !count(index) ||
        index < first ||
        index >= first + 3 ||
        seen.has(index)
      )
        return null;
      seen.add(index);
    }
    const full = plannerField(
      tier,
      key === 'activity_chests' ? 'pill_full' : 'full',
    );
    if (full !== undefined && (!flag(full) || (full && (claimed || claimable))))
      return null;
    if (claimable) ready.push(tier);
  }
  return ready;
}

function petList(value, id) {
  if (value == null) return undefined;
  const pets = slots(value, 64);
  if (!pets) return null;
  const result = [];
  for (const pet of pets) {
    const number = plannerField(pet, id);
    const hatch = plannerField(pet, 'hatch');
    if (!count(number) || !number || (hatch !== undefined && !count(hatch)))
      return null;
    result.push({ [id]: number, hatch });
  }
  return result;
}

// One status calculation for the checklist and the advisor. Keep reward fields
// lazy, and never accept caller-supplied groups, progress or navigation targets.
export function dailyPlannerSnapshot(input) {
  const hero = plannerField(input, 'hero');
  const sect = plannerField(input, 'sect');
  const world = plannerField(input, 'world');
  const travel = plannerField(world, 'travel');
  const daily = plannerField(sect, 'daily');
  const times = [hero, sect, travel].map((source) =>
    plannerField(source, 'now'),
  );
  const dates = [
    plannerField(hero, 'tide'),
    plannerField(world, 'duelBook'),
    daily,
  ].map((source) => plannerField(source, 'day'));
  const founded = plannerField(sect, 'founded');
  const player = Object.create(null);
  const guild = Object.create(null);
  player.now = Math.max(0, ...times.filter(timestamp));
  player.tide = { day: dates[0] };
  guild.daily = { day: dates[2] };
  guild.founded = founded;
  const disciples = plannerField(sect, 'disciples');
  if (disciples !== undefined && disciples !== invalid) guild.disciples = true;
  if (slots(plannerField(sect, 'manuals'), 0)) guild.manuals = [];
  for (const [group, targets] of Object.entries(activities)) {
    if (group === 'alliance') continue;
    const isSect = group === 'sect';
    if (isSect && founded !== undefined && !flag(founded)) continue;
    for (const key of Object.keys(targets)) {
      const field = key === 'cave_incense' ? 'incense' : key;
      const view = plannerField(isSect ? sect : hero, field);
      const target = isSect ? guild : player;
      target[field] = activityView(key, view);
    }
  }
  if (player.beast_care) {
    player.beasts = petList(plannerField(hero, 'beasts'), 'id');
    player.beast_patrols = petList(
      plannerField(hero, 'beast_patrols'),
      'beast_id',
    );
    if (player.beasts === null || player.beast_patrols === null)
      player.beast_care = null;
  }
  const todos =
    founded === undefined || flag(founded)
      ? slots(plannerField(input, 'todos'), 64)
      : null;
  const planner = buildDailyPlanner({
    hero: player,
    sect: guild,
    world: { __proto__: null, duelBook: { day: dates[1] } },
    todos: todos?.map((todo) => ({ key: plannerField(todo, 'key') })),
  });
  // The advisor trusts only these generated rows. Lock their shape before
  // sharing them with the modal, leaving the input and navigation targets alone.
  for (const group of planner.groups) {
    for (const item of group.items) {
      if (item.progress) Object.freeze(item.progress);
      Object.freeze(item);
    }
    Object.freeze(group.items);
    Object.freeze(group);
  }
  Object.freeze(planner.groups);
  snapshots.set(planner, {
    player,
    guild,
    clockValid: times.every((time) => time === undefined || timestamp(time)),
    calendarValid: dates.every((date) => date === undefined || day(date)),
    daily,
  });
  return Object.freeze(planner);
}

// A server-local date can differ from UTC. Never invent a midnight from
// the browser's time zone. A missing local deadline is distinct from expiry.
function resetWindow(key, view, planner, snapshot) {
  const { now, utcDay, localDay } = planner;
  const local = localDayKeys.has(key) || key === 'tower';
  const date = local ? localDay : utcDay;
  if (!day(date)) return invalid;
  const midnight = Date.parse(date) / 1000 + DAY;
  if (
    local &&
    (!snapshot.calendarValid ||
      now < midnight - DAY - 14 * HOUR ||
      now >= midnight + 12 * HOUR)
  )
    return invalid;
  const weekly = key === 'weekly_exam' || key === 'tower';
  if (
    view.reset_at !== undefined &&
    view.ends !== undefined &&
    view.reset_at !== view.ends
  )
    return invalid;
  let reset = view.reset_at ?? view.ends;
  let boundary = midnight;
  if (weekly) {
    if (view.week !== undefined && view.week !== isoWeekFor(date))
      return invalid;
    if (reset === undefined && !view.week) return invalid;
    boundary += ((7 - new Date(date).getUTCDay()) % 7) * DAY;
  } else {
    if (view.day !== date) return invalid;
    if (local) {
      const localReset = plannerField(snapshot.daily, 'reset_at');
      if (
        localReset !== undefined &&
        (snapshot.guild.daily.day !== date ||
          (reset !== undefined && reset !== localReset))
      )
        return invalid;
      reset ??= localReset;
    }
  }
  if (local) {
    if (reset === undefined) return null;
    if (!timestamp(reset)) return invalid;
    const offset = boundary - reset;
    if (offset < -12 * HOUR || offset > 14 * HOUR || offset % 60 !== 0)
      return invalid;
  } else {
    if (reset !== undefined && reset !== boundary) return invalid;
    reset = boundary;
  }
  if (reset <= now || reset - now > (weekly ? 7 : 1) * DAY + HOUR)
    return invalid;
  return reset - now;
}

const rewardFields = {
  activity_chests: ['stone', 'herb', 'ore', 'essence', 'qi'],
  weekly_exam: ['stone', 'herb', 'ore', 'rep', 'essence'],
  tower: ['stone', 'herb', 'exp'],
};

// Only ready, unclaimed tiers have a quoted payoff. Missing previews, unsafe
// sums and fractional counts cannot establish a total for that activity.
function readyRewards(key, tiers) {
  const rewards = Object.create(null);
  for (const tier of tiers) {
    const reward = plannerField(tier, 'reward');
    if (!record(reward)) return null;
    for (const name of rewardFields[key]) {
      const amount = plannerField(name === 'exp' ? tier : reward, name);
      if (amount === undefined) continue;
      if (!count(amount)) return null;
      const total = (rewards[name] ?? 0) + amount;
      if (!count(total)) return null;
      if (total) rewards[name] = total;
    }
  }
  return Object.entries(rewards);
}

export function deriveDailyPlannerAdvisor(input) {
  const planner = snapshots.has(input) ? input : dailyPlannerSnapshot(input);
  const snapshot = snapshots.get(planner);
  if (!snapshot.clockValid || !timestamp(planner.now)) return null;
  const { player, guild } = snapshot;
  const daily = { done: 0, total: 0, missing: 0, percent: null };
  const weekly = { ...daily };
  const order = { expiring: [], claimable: [], daily: [], optional: [] };
  let unknown = 0;
  let ready = 0;
  for (const group of planner.groups) {
    for (const item of group.items) {
      const { key, status, period, claimable, progress } = item;
      if (status === 'locked') continue;
      // Alliance shortcuts have no receipt, deadline or completion denominator.
      if (group.key === 'alliance') {
        if (status === 'available')
          order[claimable ? 'claimable' : 'optional'].push({
            __proto__: null,
            key,
            claimable,
          });
        continue;
      }
      if (status === 'unknown') {
        unknown++;
        continue;
      }
      const source = group.key === 'sect' ? guild : player;
      const view = source[key === 'cave_incense' ? 'incense' : key];
      const left = resetWindow(key, view, planner, snapshot);
      const field = chestFields[key];
      const tiers = field && readyTiers(key, view[field]);
      if (left === invalid || tiers === null) {
        unknown++;
        continue;
      }
      const summary = period === 'daily' ? daily : weekly;
      summary.total++;
      if (status === 'done') {
        summary.done++;
        continue;
      }
      const row = {
        __proto__: null,
        key,
        period,
        left,
        claimable: claimable === true,
      };
      if (tiers) {
        row.unclaimed = progress.total - progress.done;
        row.ready = tiers.length;
        ready += row.ready;
        if (row.ready) row.rewards = readyRewards(key, tiers);
      } else if (count(view.remaining)) {
        row.remaining = view.remaining;
      }
      if (left !== null && left <= HOUR) order.expiring.push(row);
      else if (claimable) order.claimable.push(row);
      else if (period === 'daily') order.daily.push(row);
      else order.optional.push(row);
    }
  }
  order.expiring.sort(
    (a, b) => a.left - b.left || Number(b.claimable) - Number(a.claimable),
  );
  for (const summary of [daily, weekly]) {
    summary.missing = summary.total - summary.done;
    summary.percent = summary.total
      ? Math.round((100 * summary.done) / summary.total)
      : null;
  }
  return { daily, weekly, order, ready, unknown };
}
