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

import { buildSectStewardBrief, sectBriefDeadlines } from './sect_brief';
import { isPathDay, isPathTimestamp } from './sect_path_advisor';
import { RARES } from './text';

const DAY = 86400;
const VIEW = Symbol('sectStewardView');
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const named = (s) => typeof s === 'string' && s.trim().length > 0;

function own(source, key) {
  try {
    return source && typeof source === 'object' && Object.hasOwn(source, key)
      ? source[key]
      : undefined;
  } catch {
    // Distinguish an unreadable cost, crop or reset from an omitted Go field.
    return null;
  }
}

export function hasFoundedSect(sect) {
  return own(sect, 'founded') === true;
}

// Project only fields consumed by the brief. Shared rows (notably the two
// almanac views) must see the same value even if a getter changes or throws.
const cost = 'stone herb ore rep';
const tier = 'tier claimed claimable full';
const report = { fields: 'day' };
const almanac = {
  entries: [
    { fields: 'key', milestones: ['key claimed claimable full', 'key'] },
    'key',
  ],
};
const sectFields = {
  fields: 'now cap recruit_at',
  res: cost,
  buildings: [{ fields: 'key level blocked', cost }, 'key'],
  missions: ['id end', 'id'],
  disciples: [
    'id realm mission outpost injured officer_post break_chance',
    'id',
  ],
  recruits: [{ fields: 'sum', cost }],
  officers: ['post disciple_id', 'post'],
  event: { fields: 'key', choices: [null] },
  pending_story: 'key',
  chronicles: ['key', 'key'],
  daily: {
    fields: 'day reset_at chest',
    tasks: ['key need have claimed'],
  },
  weekly_exam: { fields: 'week reset_at clock_stale', tiers: [tier, 'tier'] },
  garden: {
    plots: ['crop ripe'],
    crops: [{ fields: 'field', seed: cost }],
    almanac,
  },
  garden_almanac: almanac,
  garden_ward: {
    fields: 'day reset_at clock_stale',
    base_gain: cost,
    matched_gain: cost,
    last_report: report,
  },
  merit_stele: { fields: 'day claimed clock_stale', preview: cost },
  spirit_spring: { fields: 'day drawn_today', last_report: report },
  disciple_study: { fields: 'day reset_at drawn_today', last_report: report },
  mentor_teaching: { fields: 'day reset_at taught_today', preview: {} },
  dao_riddle: 'day key answered',
  patrol_bounty: {
    fields: 'day claimed clock_stale full',
    bounties: ['sector'],
  },
  tome_study: {
    fields: 'day reset_at total_level studied_today',
    milestones: [tier + ' required', 'tier'],
  },
  alchemy_hearth: 'day remaining claimed',
  haggle_booth: { fields: 'day', items: ['status'] },
  expedition: {
    fields: 'daily_limit runs_today min_team max_stage',
    busy: [null],
    sites: ['key min_realm unlocked', 'key'],
    active: { fields: 'run_id stage', team: [null] },
  },
  grand_array: {
    fields: 'unlocked level max_level switch_at',
    next_cost: cost + ' rare rare_n',
  },
  courtyard_themes: {
    unlocked: [null],
    catalog: [{ fields: 'key min_hall', cost }, 'key'],
  },
};
const outpostFields = {
  fields: 'hall_need max_level slots min_realm',
  busy: [null],
  total: cost,
  regions: [
    {
      fields:
        'region built reached build_hall level max_level upgrade_hall slots',
      cost,
      upgrade_cost: cost,
      members: [null],
    },
    'region',
  ],
};
const allianceFields = {
  fields: 'day self assist_used assist_limit',
  alliance: 'id',
  list: ['id'],
  member: 'pending_stone pending_rep pending_pills attack_day',
  boss: 'hp',
  banquet: 'day claimable toasted',
  assisted_ids: [null],
  members: ['user_id', 'user_id'],
  gift: 'day claimable stock_full claimed claim_limit sendable sent',
  mentor: 'day locked learnable learned stock_full postable posted',
  wish: {
    fields: 'day claimable claimed published boost_used boost_limit required',
    mine: 'user_id',
    kinds: [null],
    wishes: ['user_id boosted boosts', 'user_id'],
  },
};

function scalar(value) {
  if (typeof value === 'number')
    return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
      ? value
      : null;
  if (value == null || typeof value === 'string' || typeof value === 'boolean')
    return value;
  return null;
}

// A list descriptor holds the row shape and its Go identity, when present.
// Plots, recruits and daily tasks are addressed by position. Preserve empty
// slots too, so a missing task cannot turn into an all-claimed daily chest.
function project(source, shape, cache) {
  if (shape === null) return scalar(source);
  if (source == null || typeof source !== 'object') return undefined;
  const cached = cache.get(source);
  if (cached) return cached.shape === shape ? cached.value : undefined;
  let array;
  try {
    array = Array.isArray(source);
  } catch {
    return undefined;
  }
  if (array !== Array.isArray(shape)) return undefined;
  const result = array ? [] : Object.create(null);
  cache.set(source, { shape, value: result });
  if (array) {
    const [row, identity] = shape;
    const length = own(source, 'length');
    if (length === 0) return result;
    if (!positive(length) || length > 1024) return undefined;
    const seen = new Set();
    for (let i = 0; i < length; i++) {
      const item = project(own(source, i), row, cache);
      if (!identity && row !== null) {
        result.push(item);
        continue;
      }
      // The cap check requires a complete roster. A dropped invalid row
      // would manufacture an empty slot.
      if (shape === sectFields.disciples && !positive(item?.id)) {
        result.push(undefined);
        continue;
      }
      if (item == null) continue;
      if (shape === sectFields.missions && !isPathTimestamp(item.end)) continue;
      const key = identity ? item[identity] : item;
      if (identity === 'tier') {
        if (!Number.isSafeInteger(key) || key < 0) continue;
      } else if (
        identity === 'id' ||
        identity === 'user_id' ||
        identity === 'region'
      ) {
        if (!positive(key)) continue;
      } else if (identity && !named(key)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
    }
    return result;
  }

  const fields = typeof shape === 'string' ? shape : own(shape, 'fields');
  if (fields) {
    for (const key of fields.split(' ')) result[key] = scalar(own(source, key));
  }
  if (typeof shape === 'object') {
    for (const [key, child] of Object.entries(shape)) {
      if (key === 'fields') continue;
      const value = own(source, key);
      result[key] = project(value, child, cache);
      // A compact snapshot can omit DailyView. A failed read is different.
      if (child === sectFields.daily && value !== undefined && !result[key])
        result[key] = null;
    }
  }
  return result;
}

export function stewardAllianceView(source) {
  return project(source, allianceFields, new WeakMap());
}

export function sectStewardView(input, founded) {
  if (own(input, VIEW) === true) return input;
  const nested = own(input, 'sect');
  const source = nested === undefined ? input : nested;
  const active = founded ?? hasFoundedSect(source);
  if (!active) return { [VIEW]: true, sect: { founded: false } };
  const cache = new WeakMap();
  const sect = project(source, sectFields, cache);
  if (!sect) return { [VIEW]: true, sect: { founded: false } };
  sect.founded = true;
  const rare = sect.grand_array?.next_cost?.rare;
  if (RARES.includes(rare)) {
    const rareSource = own(source, 'rare');
    sect.rare = { [rare]: scalar(own(rareSource, rare)) };
  }
  const time = source === input ? undefined : own(input, 'now');
  const now =
    time === undefined
      ? sect.now
      : isPathTimestamp(time) && isPathTimestamp(sect.now)
        ? Math.max(time, sect.now)
        : null;
  return {
    [VIEW]: true,
    sect,
    now,
    outposts: project(own(input, 'outposts'), outpostFields, cache),
    occupied: project(own(input, 'occupied'), [null], cache),
    agendaTodos:
      project(own(input, 'agendaTodos'), ['key part tab n'], cache) ?? [],
    allianceView: stewardAllianceView(own(input, 'allianceView')),
  };
}

// DailyView.ResetAt is local midnight. Without it, only trust a same-UTC-day
// snapshot until midnight. A bad explicit reset must never extend a claim.
const nextDay = (seconds) => (Math.floor(seconds / DAY) + 1) * DAY;

function localReset(sect) {
  if (sect.daily === null || !isPathTimestamp(sect.now)) return 0;
  const day = sect.daily?.day;
  const reset = sect.daily?.reset_at;
  const utc = new Date(sect.now * 1000).toISOString().slice(0, 10);
  if (reset === undefined)
    return day === undefined || day === utc ? nextDay(sect.now) : 0;
  if (!isPathTimestamp(reset) || reset - sect.now > 26 * 3600) return 0;
  if (day === undefined) return reset;
  // The server's UTC offset can put the local date either side of the UTC date.
  if (!isPathDay(day)) return 0;
  const offset = Date.parse(day) / 1000 + DAY - reset;
  return Math.abs(offset) <= 14 * 3600 ? reset : 0;
}

export function stewardBriefDeadlines(input) {
  const { sect } = sectStewardView(input);
  if (!sect.founded || !isPathTimestamp(sect.now)) return [];
  const times = sectBriefDeadlines({
    ...sect,
    daily: { reset_at: localReset(sect) },
  });
  times.push(sect.recruit_at);
  return [...new Set(times.filter(isPathTimestamp))];
}

export function stewardBoard(input, boundary) {
  const view = sectStewardView(input);
  const sect = view.sect;
  const valid = isPathTimestamp(sect.now) && isPathTimestamp(view.now);
  const now = valid
    ? Math.max(view.now, isPathTimestamp(boundary) ? boundary : 0)
    : 0;
  const reset = localReset(sect);
  const current = {
    __proto__: null,
    ...sect,
    founded: sect.founded && valid,
    daily: { __proto__: null, ...sect.daily, reset_at: reset },
    recruits:
      sect.recruit_at === undefined ||
      (isPathTimestamp(sect.recruit_at) && now < sect.recruit_at)
        ? sect.recruits
        : [],
  };
  const brief = buildSectStewardBrief({ ...view, sect: current, now });
  return { ...view, now, brief, reset };
}

const HOUR = 3600;
const bands = [60, 600, HOUR, 6 * HOUR, DAY];

// Labels change only at these boundaries. Neither display nor ordering needs
// a ticking countdown. The outer brief already tracks readiness and expiry.
export function stewardCheckpoints(input) {
  const view = sectStewardView(input);
  const times = stewardBriefDeadlines(view);
  const checkpoints = new Set();
  for (const at of times) {
    if (at <= view.now) continue;
    checkpoints.add(at);
    for (const span of bands) {
      if (at - span > view.now) checkpoints.add(at - span);
    }
  }
  return [...checkpoints];
}

function taskDeadline(item, board) {
  const { sect, reset } = board;
  const midnight = nextDay(sect.now);
  switch (item.id) {
    case 'daily':
    case 'spirit_spring':
    case 'alliance_boss':
    case 'alliance_assist':
    case 'banquet':
      return reset;
    case 'expedition':
      return item.group === 'today' ? reset : null;
    case 'weekly_exam':
      return sect.weekly_exam.reset_at;
    case 'recruit':
      return sect.recruit_at ?? null;
    case 'merit_stele':
    case 'alliance_gift':
    case 'alliance_wish_claim':
      return midnight;
    default:
      return item.group === 'today'
        ? Math.min(midnight, sect[item.id]?.reset_at ?? midnight)
        : null;
  }
}

function timing(at, now) {
  const remaining = at - now;
  return {
    at,
    remaining,
    band: bands.find((span) => remaining <= span) ?? null,
  };
}

export function deriveSectStewardAdvisor(input, boundary) {
  const view = sectStewardView(input);
  const { sect } = view;
  const ready = [];
  const waiting = [];
  if (!sect.founded || !isPathTimestamp(sect.now) || !isPathTimestamp(view.now))
    return { ready, waiting, missing: true };

  const now = isPathTimestamp(boundary)
    ? Math.max(view.now, boundary)
    : view.now;
  // Reuse a parent brief across label changes, but never across an action
  // boundary (including when an already prepared board is used on its own).
  const reuse =
    Object.hasOwn(view, 'brief') &&
    (now === view.now ||
      !stewardBriefDeadlines(view).some((at) => at > view.now && at <= now));
  const board = reuse ? view : stewardBoard(view, now);
  for (const { items } of board.brief.groups) {
    for (const item of items) {
      const at = taskDeadline(item, board);
      if (at !== null && (!isPathTimestamp(at) || at <= now)) continue;
      const priority =
        at !== null
          ? at - now <= HOUR
            ? 'urgent'
            : 'timed'
          : item.group === 'longTerm'
            ? 'plan'
            : 'ready';
      ready.push({
        ...item,
        priority,
        time: at === null ? null : timing(at, now),
      });
    }
  }
  // At equal deadlines preserve the brief's order (claims before daily work).
  // Undated immediate actions precede capital improvements.
  ready.sort(
    (a, b) =>
      (a.time?.at ?? Infinity) - (b.time?.at ?? Infinity) ||
      Number(a.priority === 'plan') - Number(b.priority === 'plan'),
  );

  for (const [id, rows, field] of [
    ['missions', sect.missions, 'end'],
    ['garden_harvest', sect.garden?.plots, 'ripe'],
  ]) {
    let first = Infinity;
    let count = 0;
    for (const row of rows ?? []) {
      if (!row) continue;
      const at = row[field];
      if (id === 'missions' ? !positive(row.id) : !named(row.crop)) continue;
      if (!isPathTimestamp(at) || at <= now || at > first) continue;
      if (at < first) count = 0;
      first = at;
      count++;
    }
    if (count) waiting.push({ id, count, time: timing(first, now) });
  }
  waiting.sort((a, b) => a.time.at - b.time.at);
  return { ready, waiting, missing: false };
}

export const sectStewardAdvisorView = sectStewardView;
export const sectStewardAdvisorDeadlines = stewardBriefDeadlines;
export const buildSectStewardAdvisor = deriveSectStewardAdvisor;
export const analyzeSectStewardAdvisor = deriveSectStewardAdvisor;
