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

// HeroView does not send the slot cap. Keep the controls and advisor aligned
// with MaxBeastPatrols and BeastPatrolBonusPct (stage + awaken + bond).
const MAX_PATROLS = 2;
const MAX_BONUS = 60 + 40 + 20;
const INVALID = Symbol('invalid field');
const views = new WeakSet();
const controlSnapshots = new WeakSet();

const FALLBACK_RULES = [
  {
    site: 'mist_valley',
    duration: 7200,
    stone: 90,
    herb: 120,
    ore: 0,
    essence: 8,
    rare_pct: 4,
  },
  {
    site: 'star_mine',
    duration: 14400,
    stone: 150,
    herb: 0,
    ore: 150,
    essence: 16,
    rare_pct: 7,
  },
  {
    site: 'ancient_ruin',
    duration: 28800,
    stone: 260,
    herb: 130,
    ore: 90,
    essence: 38,
    rare_pct: 16,
  },
];

const sites = new Set(FALLBACK_RULES.map((rule) => rule.site));

function readOwn(value, key, fallback) {
  try {
    if (value == null || !Object.hasOwn(value, key)) return fallback;
    return value[key];
  } catch {
    // A failed getter must never become a valid zero or an available beast.
    return INVALID;
  }
}

function isArray(value) {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !isArray(value);

const safeInt = (value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= minimum && value <= maximum
    ? value
    : null;

// The daily key uses exactly four digits for the UTC year.
const timestamp = (value) => safeInt(value, 0, 253402300799);

export function beastPatrolTime(snapshotNow, liveNow) {
  return Math.max(snapshotNow ?? 0, timestamp(liveNow) ?? 0);
}

const firstOwn = (values, keys, fallback) => {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    for (const key of keys) {
      const result = readOwn(value, key, undefined);
      if (result !== undefined) return result;
    }
  }
  return fallback;
};

function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return null;
  const at = Date.parse(`${value}T00:00:00Z`) / 1000;
  return utcDay(at) === value ? value : null;
}

function utcDay(now) {
  return timestamp(now) === null
    ? null
    : new Date(now * 1000).toISOString().slice(0, 10);
}

function nextUtcMidnight(now) {
  return timestamp(now) === null
    ? null
    : timestamp(now - (now % 86400) + 86400);
}

export function beastPatrolReward(rule, bonus) {
  if (!rule || safeInt(bonus, 0, MAX_BONUS) === null) return null;
  const factor = BigInt(100 + bonus);
  const reward = Object.create(null);
  for (const key of ['stone', 'herb', 'ore', 'essence']) {
    const value = safeInt(readOwn(rule, key, 0));
    if (value === null) return null;
    const amount = (BigInt(value) * factor) / 100n;
    if (amount > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    reward[key] = Number(amount);
  }
  return reward;
}

function rewardScore(reward) {
  if (!reward) return null;
  let total = 0n;
  for (const key of ['stone', 'herb', 'ore', 'essence'])
    total += BigInt(reward[key]);
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null;
}

function normalizeRule(value, index) {
  if (!isRecord(value)) return null;
  const site = readOwn(value, 'site', null);
  const duration = safeInt(readOwn(value, 'duration', null), 1);
  if (!sites.has(site) || duration === null) return null;
  const rule = {
    index,
    site,
    duration,
    stone: safeInt(readOwn(value, 'stone', 0), 0),
    herb: safeInt(readOwn(value, 'herb', 0), 0),
    ore: safeInt(readOwn(value, 'ore', 0), 0),
    essence: safeInt(readOwn(value, 'essence', 0), 0),
    rare_pct: safeInt(readOwn(value, 'rare_pct', 0), 0, 100),
  };
  if (Object.values(rule).some((item) => item === null)) return null;
  return rule;
}

function normalizePatrol(value, index) {
  if (!isRecord(value)) return null;
  const id = safeInt(readOwn(value, 'id', null), 1);
  const beastId = safeInt(readOwn(value, 'beast_id', null), 1);
  const site = readOwn(value, 'site', null);
  const startAt = timestamp(readOwn(value, 'start_at', null));
  const endAt = timestamp(readOwn(value, 'end_at', null));
  const bonusPct = safeInt(readOwn(value, 'bonus_pct', null), 0, MAX_BONUS);
  if (
    id === null ||
    beastId === null ||
    !sites.has(site) ||
    startAt === null ||
    endAt === null ||
    endAt <= startAt ||
    bonusPct === null
  )
    return null;
  return {
    index,
    id,
    beast_id: beastId,
    site,
    start_at: startAt,
    end_at: endAt,
    bonus_pct: bonusPct,
  };
}

function normalizeBeast(value, index, deployed, patrolling) {
  if (!isRecord(value)) return null;
  const id = safeInt(readOwn(value, 'id', null), 1);
  if (id === null) return null;
  const hatch = timestamp(readOwn(value, 'hatch', 0));
  const bonus = firstOwn([value], ['patrol_bonus_pct', 'patrolBonusPct'], 0);
  const bonusPct = safeInt(bonus, 0, MAX_BONUS);
  if (bonusPct === null || hatch === null) return null;
  const name = readOwn(value, 'name', null);
  return {
    index,
    id,
    name: typeof name === 'string' && name.trim() ? name : null,
    awaken: safeInt(readOwn(value, 'awaken', 0), 0, 3) ?? 0,
    hatched: hatch === 0,
    patrol_bonus_pct: bonusPct,
    deployed: deployed === id,
    patrolling: patrolling.has(id),
  };
}

// Do not invoke array methods on a snapshot. Holes, inherited entries and
// duplicate references must not cause extra getter reads or extra slots.
function readRows(raw, normalize, key) {
  const rows = [];
  const seen = new Set();
  const keys = new Set();
  // Bound work even if a sparse array claims billions of entries.
  const length = isArray(raw) ? safeInt(readOwn(raw, 'length'), 0, 1024) : null;
  if (length === null) return { rows: Object.freeze([]), valid: false };
  for (let index = 0; index < length; index++) {
    const value = readOwn(raw, index);
    if (!isRecord(value) || seen.has(value)) continue;
    seen.add(value);
    const row = normalize(value, index, keys);
    if (!row || keys.has(row[key])) continue;
    keys.add(row[key]);
    rows.push(Object.freeze(row));
  }
  return { rows: Object.freeze(rows), valid: rows.length === length };
}

// These fields also drive the existing dispatch form. Read them once per
// snapshot, without consulting daily data or calculating advice while closed.
export function readBeastPatrolControls(hero, info, source = hero) {
  const now = timestamp(
    firstOwn([source, hero], ['now', 'current_now', 'currentNow'], null),
  );
  const rawRules = firstOwn(
    [source, hero],
    ['rules', 'beastPatrolRules', 'beast_patrol_rules', 'beast_patrol'],
    null,
  );
  let ruleList = readRows(rawRules ?? [], normalizeRule, 'site');
  if (ruleList.valid && !ruleList.rows.length) {
    const infoRules = firstOwn([info], ['beast_patrol', 'beast_patrol_rules']);
    if (infoRules !== rawRules)
      ruleList = readRows(infoRules ?? [], normalizeRule, 'site');
  }
  const hasRules = ruleList.rows.length > 0;
  // Preserve the form's legacy site list. Advice and reward estimates need
  // actual rules from HeroView or the game info response.
  if (ruleList.valid && !hasRules)
    ruleList = readRows(FALLBACK_RULES, normalizeRule, 'site');
  const rawPatrols = firstOwn([source, hero], ['patrols', 'beast_patrols']);
  const patrolling = new Set();
  const patrolList = readRows(
    rawPatrols === undefined ? [] : rawPatrols,
    (value, index, ids) => {
      const patrol = normalizePatrol(value, index);
      if (
        !patrol ||
        ids.has(patrol.id) ||
        patrolling.has(patrol.beast_id) ||
        patrolling.size >= MAX_PATROLS ||
        (now !== null && patrol.start_at > now)
      )
        return null;
      patrolling.add(patrol.beast_id);
      return patrol;
    },
    'id',
  );
  const deployed = safeInt(
    firstOwn([source, hero], ['beast_out', 'deployed_beast'], 0),
  );
  const rawBeasts = firstOwn([source, hero], ['beasts']);
  const beastList = readRows(
    rawBeasts === undefined ? [] : rawBeasts,
    (value, index) => normalizeBeast(value, index, deployed, patrolling),
    'id',
  );
  // A known roster must agree with the patrols. Eggs, deployed beasts and
  // missing beasts cannot be on a team, even when its end time has passed.
  const eligibleIds = new Set(
    beastList.rows
      .filter((beast) => beast.hatched && !beast.deployed)
      .map((beast) => beast.id),
  );
  const patrols = patrolList.rows.filter(
    (row) =>
      row.beast_id !== deployed &&
      (rawBeasts === undefined || eligibleIds.has(row.beast_id)),
  );
  const maxSlots = safeInt(
    firstOwn(
      [source, hero, info],
      ['maxSlots', 'max_slots', 'beast_patrol_slots', 'beast_patrol_limit'],
      MAX_PATROLS,
    ),
    0,
    MAX_PATROLS,
  );
  const idleBeasts = beastList.rows.filter(
    (beast) => beast.hatched && !beast.deployed && !beast.patrolling,
  );
  const snapshot = Object.freeze({
    now,
    hasRules,
    hasSnapshot:
      now !== null &&
      isRecord(hero) &&
      (isArray(rawBeasts) || isArray(rawPatrols)),
    rules: ruleList.rows,
    patrols: Object.freeze(patrols),
    beasts: beastList.rows,
    idleBeasts: Object.freeze(idleBeasts),
    max_slots: maxSlots,
    canDispatch:
      ruleList.valid &&
      patrolList.valid &&
      patrols.length === patrolList.rows.length &&
      beastList.valid &&
      deployed !== null &&
      maxSlots !== null &&
      patrolList.rows.length < maxSlots,
  });
  controlSnapshots.add(snapshot);
  return snapshot;
}

function dailySource(source, hero) {
  const direct = firstOwn(
    [source, hero],
    [
      'beast_patrol_daily',
      'beast_patrol_daily_state',
      'beast_patrol_today',
      'daily_beast_patrol',
    ],
    undefined,
  );
  if (isRecord(direct)) return direct;
  if (direct !== undefined) return { remaining: direct };
  const remaining = firstOwn(
    [source, hero],
    ['beast_patrol_daily_remaining', 'beast_patrol_remaining_today'],
    undefined,
  );
  const limit = firstOwn(
    [source, hero],
    ['beast_patrol_daily_limit', 'beast_patrol_limit_today'],
    undefined,
  );
  const used = firstOwn(
    [source, hero],
    ['beast_patrol_daily_used', 'beast_patrol_used_today'],
    undefined,
  );
  if (remaining !== undefined || limit !== undefined || used !== undefined)
    return { remaining, limit, used };
  return null;
}

// Current HeroView has no daily cap. Only report an allowance when the
// snapshot explicitly supplies a consistent remaining count or limit + used.
function normalizeDaily(source, hero, now) {
  const raw = dailySource(source, hero);
  const snapshotDay = utcDay(now);
  const explicitDay = firstOwn([raw], ['day', 'date', 'utc_day']);
  const day =
    explicitDay === undefined && raw !== null
      ? firstOwn(
          [source, hero].filter((item) => item !== raw),
          ['utcDay', 'utc_day', 'currentDay', 'day'],
          snapshotDay,
        )
      : explicitDay;
  const limit = firstOwn([raw], ['limit', 'max', 'daily_limit', 'total']);
  const used = firstOwn([raw], ['used', 'count', 'spent']);
  const remaining = firstOwn([raw], ['remaining', 'left', 'remaining_today']);
  const reset = firstOwn([raw], ['reset_at', 'resetAt', 'expires_at']);
  const valid =
    raw !== null &&
    snapshotDay !== null &&
    validDay(day) !== null &&
    day <= snapshotDay &&
    [limit, used, remaining].every(
      (v) => v === undefined || safeInt(v) !== null,
    ) &&
    (reset === undefined || timestamp(reset) !== null) &&
    (limit === undefined ||
      ((used ?? 0) <= limit && (remaining ?? 0) <= limit)) &&
    (remaining !== undefined || (limit !== undefined && used !== undefined)) &&
    (remaining === undefined ||
      used === undefined ||
      limit === undefined ||
      remaining === limit - used);
  return {
    known: valid,
    invalid: raw !== null && !valid,
    day: valid ? day : null,
    limit: valid ? (limit ?? null) : null,
    used: valid ? (used ?? null) : null,
    remaining: valid ? (remaining ?? limit - used) : null,
    reset_at: valid ? (reset ?? null) : null,
  };
}

function refreshDaily(daily, now) {
  const currentDay = utcDay(now);
  const expired =
    daily.known &&
    ((daily.reset_at !== null && now >= daily.reset_at) ||
      (currentDay !== null && daily.day !== currentDay));
  const midnight = nextUtcMidnight(now);
  return {
    ...daily,
    current_day: currentDay,
    expired,
    used: expired ? 0 : daily.used,
    remaining: expired ? daily.limit : daily.remaining,
    next_reset_at:
      !expired &&
      daily.reset_at > now &&
      (midnight === null || daily.reset_at < midnight)
        ? daily.reset_at
        : midnight,
  };
}

export function readBeastPatrolView(input, controls) {
  const source = isRecord(input) ? input : {};
  const hero = readOwn(source, 'hero', source);
  const snapshot = controlSnapshots.has(controls)
    ? controls
    : readBeastPatrolControls(hero, readOwn(source, 'info'), source);
  const daily = normalizeDaily(source, hero, snapshot.now);
  const view = Object.freeze({
    ...snapshot,
    rules: snapshot.hasRules ? snapshot.rules : Object.freeze([]),
    daily: Object.freeze(refreshDaily(daily, snapshot.now)),
  });
  views.add(view);
  return view;
}

function chooseRecommendation(view) {
  const { idleBeasts, daily } = view;
  if (
    !view.hasSnapshot ||
    !view.canDispatch ||
    daily.invalid ||
    daily.expired ||
    daily.remaining === 0
  )
    return null;
  if (!idleBeasts.length || !view.rules.length) return null;
  const beast = [...idleBeasts].sort(
    (a, b) => b.patrol_bonus_pct - a.patrol_bonus_pct || a.id - b.id,
  )[0];
  const choices = view.rules
    .map((rule) => {
      const reward = beastPatrolReward(rule, beast.patrol_bonus_pct);
      const score = rewardScore(reward);
      return score !== null && score > 0
        ? { site: rule.site, duration: rule.duration, reward, score }
        : null;
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.duration - b.duration ||
        a.site.localeCompare(b.site),
    );
  const site = choices[0];
  if (!site) return null;
  return {
    kind: 'dispatch',
    beast_id: beast.id,
    beast_name: beast.name,
    site: site.site,
    duration: site.duration,
    bonus_pct: beast.patrol_bonus_pct,
    reward: site.reward,
    score: site.score,
  };
}

export function deriveBeastPatrolAdvisor(input = {}, nowOverride) {
  const snapshot = views.has(input) ? input : readBeastPatrolView(input);
  const now = beastPatrolTime(snapshot.now, nowOverride);
  const view =
    now === snapshot.now
      ? snapshot
      : {
          ...snapshot,
          now,
          daily: refreshDaily(snapshot.daily, now),
        };
  const ruleMap = new Map(view.rules.map((rule) => [rule.site, rule]));
  const rows = view.patrols.map((patrol) => {
    const rule = ruleMap.get(patrol.site);
    const remaining = Math.max(0, patrol.end_at - view.now);
    const ready = view.now >= patrol.end_at;
    const reward = rule ? beastPatrolReward(rule, patrol.bonus_pct) : null;
    return {
      ...patrol,
      status: ready ? 'ready' : 'running',
      ready,
      remaining,
      rule: rule ?? null,
      reward,
      score: rewardScore(reward),
    };
  });
  const running = rows.filter((row) => !row.ready);
  const ready = rows.filter((row) => row.ready);
  const nextPatrolAt = running.reduce(
    (next, row) => (next === null || row.end_at < next ? row.end_at : next),
    null,
  );
  const nextChangeAt = nextBeastPatrolAdvisorBoundary(snapshot, now);
  const recommendation = chooseRecommendation(view);
  let state = 'empty';
  if (ready.length) state = 'claimable';
  else if (running.length) state = 'patrolling';
  else if (recommendation) state = 'idle';
  else if (view.daily.expired) state = 'expired';
  else if (view.max_slots !== null && rows.length >= view.max_slots)
    state = 'full';
  return {
    hasSnapshot: view.hasSnapshot,
    state,
    status: state,
    now: view.now,
    patrols: rows,
    running,
    ready,
    claimable: ready.length,
    patrol_count: rows.length,
    slots: {
      used: rows.length,
      max: view.max_slots,
      remaining:
        view.max_slots === null
          ? null
          : Math.max(0, view.max_slots - rows.length),
    },
    daily: view.daily,
    idleBeasts: view.idleBeasts,
    recommendation,
    nextChangeAt,
    nextPatrolAt,
    empty: rows.length === 0,
  };
}

// A stable primitive for useSyncExternalStore. Recompute midnight from the
// live clock so a long-lived view also notices the second and later days.
export function nextBeastPatrolAdvisorBoundary(view, now) {
  const current = timestamp(now);
  if (current === null) return null;
  let next = nextUtcMidnight(current);
  const patrols = readOwn(view, 'patrols');
  const length = isArray(patrols)
    ? safeInt(readOwn(patrols, 'length'), 0, MAX_PATROLS)
    : null;
  for (let index = 0; index < length; index++) {
    const end = timestamp(readOwn(readOwn(patrols, index), 'end_at'));
    if (end > current && (next === null || end < next)) next = end;
  }
  const daily = readOwn(view, 'daily');
  const reset = timestamp(
    readOwn(daily, 'next_reset_at') ?? readOwn(daily, 'reset_at'),
  );
  if (reset > current && (next === null || reset < next)) next = reset;
  return next;
}
