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

// pkg/wendao/activity_chests.go · activityChestsView. Only the daily row
// has a variable ceiling (eligible tasks, up to DailyTaskCount in daily.go).
const dailyTaskCount = 3;
const sourceRules = [
  ['daily', 15, dailyTaskCount],
  ['tide', 20, 1],
  ['tree', 5, 6],
  ['journey', 10, 5],
  ['feed', 5, 3],
  ['arena', 15, 1],
];
const thresholds = [30, 60, 100];
const maxPoints = thresholds.at(-1);

// MaxRealm in content.go. Validate only what the server actually sent.
const maxRealm = 6;
const rewardRules = [
  { stone: [80, 20], herb: [40, 10] },
  { stone: [120, 30], ore: [40, 10], essence: [10] },
  { stone: [200, 40], essence: [20], qi: [1] },
];

const validPoints = (n) => Number.isSafeInteger(n) && n >= 0;
// All six awards and the cap are multiples of five.
const validScore = (n) => validPoints(n) && n <= maxPoints && n % 5 === 0;

function validActivityDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day);
}

// The details list and the advisor should agree even on a partial view.
// Ignore ambiguous duplicate rows instead of granting their points twice.
export function activitySourceRows(rows) {
  if (!Array.isArray(rows) || rows.length > sourceRules.length) return [];
  const sources = [];
  for (const [key, each, limit] of sourceRules) {
    const matches = rows.filter((row) => row?.key === key);
    if (matches.length !== 1) continue;
    const { points, max_points: max } = matches[0];
    if (
      matches[0].each !== each ||
      !validPoints(max) ||
      max > each * limit ||
      max % each !== 0 ||
      (key !== 'daily' && max !== each * limit) ||
      !validPoints(points) ||
      points > max ||
      points % each !== 0
    )
      continue;
    sources.push({ key, each, points: points || 0, max_points: max || 0 });
  }
  return sources;
}

// The travel summary omits activity_chests. Reconcile only on evidence
// of a sect change. Local inventory can veto a claim, never authorize one.
export function sectActivityView(snapshot, daily, arena, qi) {
  const day = daily?.day;
  if (!validActivityDay(day) || !validActivityDay(snapshot?.day))
    return { view: null, refreshKey: '' };
  if (snapshot.day !== day)
    return { view: null, refreshKey: snapshot.day < day ? day : '' };

  let view = snapshot;
  const changes = [];
  const rows = activitySourceRows(snapshot.sources);
  const tasks = daily.tasks;
  const taskRow = rows.find((row) => row.key === 'daily');
  if (
    taskRow &&
    Array.isArray(tasks) &&
    tasks.length > 0 &&
    tasks.length <= dailyTaskCount &&
    tasks.every(
      (task) =>
        typeof task?.key === 'string' &&
        validPoints(task.need) &&
        validPoints(task.have),
    )
  ) {
    const eligible = tasks.filter(
      (task) => task.key !== 'abyss' && task.need > 0,
    );
    const done = eligible.filter((task) => task.have >= task.need).length;
    if (
      taskRow.max_points !== eligible.length * taskRow.each ||
      taskRow.points < done * taskRow.each
    )
      changes.push(`daily:${eligible.length}:${done}`);
  }
  if (
    arena?.day === day &&
    validPoints(arena.day_runs) &&
    arena.day_runs > 0 &&
    rows.some((row) => row.key === 'arena' && row.points === 0)
  )
    changes.push('arena');
  const atCap = validScore(snapshot.points)
    ? snapshot.points === maxPoints
    : rows.length === sourceRules.length &&
      rows.reduce((sum, row) => sum + row.points, 0) >= maxPoints;
  if (
    atCap &&
    validPoints(qi) &&
    Array.isArray(snapshot.tiers) &&
    snapshot.tiers.length <= thresholds.length
  ) {
    const last = snapshot.tiers.find((tier) => tier?.threshold === maxPoints);
    // items.go MaxItemStack, activity_chests.go grants one PillQi.
    const full = qi >= 99;
    if (last && !last.claimed && (last.pill_full === true) !== full) {
      changes.push(`qi:${full}`);
      if (full) {
        const tiers = snapshot.tiers.map((tier) =>
          tier === last ? { ...tier, claimable: false, pill_full: true } : tier,
        );
        view = { ...snapshot, tiers };
      }
    }
  }
  return {
    view,
    refreshKey: changes.length ? day + ':' + changes.join(':') : '',
  };
}

// Both claim controls and the report use the same score, tier IDs and
// eligibility. Keep path planning and reward totals out of the collapsed bar.
export function activityChestProgress(snapshot, details = true) {
  const score = snapshot?.points;
  const hasScore = validScore(score);
  const rows =
    details || !hasScore ? activitySourceRows(snapshot?.sources) : [];
  const earned = rows.reduce((sum, row) => sum + row.points, 0);
  const complete = rows.length === sourceRules.length;
  const points = hasScore
    ? score || 0
    : complete
      ? Math.min(earned, maxPoints)
      : null;
  const day = snapshot?.day;
  const dated = validActivityDay(day);
  let partial =
    !dated ||
    !complete ||
    !hasScore ||
    points !== Math.min(earned, maxPoints) ||
    snapshot?.max_points !== maxPoints;
  const chests =
    Array.isArray(snapshot?.tiers) && snapshot.tiers.length <= thresholds.length
      ? snapshot.tiers
      : [];
  const tiers = [];
  const realms = new Set();
  for (const [tier, threshold] of thresholds.entries()) {
    const matches = chests.filter((row) => row?.threshold === threshold);
    if (matches.length !== 1) continue;
    const chest = matches[0];
    if (chest.tier !== undefined && chest.tier !== tier) continue;
    if (
      [chest.claimed, chest.claimable, chest.pill_full].some(
        (flag) => flag !== undefined && typeof flag !== 'boolean',
      )
    )
      continue;
    // Releasing a fed beast can lower points without undoing a claim.
    const claimed = chest.claimed === true;
    const gap = claimed
      ? 0
      : points === null
        ? null
        : Math.max(0, threshold - points);
    const reached = !claimed && gap === 0;
    const blocked =
      reached && threshold === maxPoints && chest.pill_full === true;
    const ready =
      reached && dated && !chest.pill_full && chest.claimable === true;
    if (
      chest.tier === undefined ||
      chest.claimed === undefined ||
      chest.claimable !== (reached && !blocked) ||
      !!chest.pill_full !== blocked
    )
      partial = true;
    const items = [];
    if (details) {
      for (const [key, [base, increment]] of Object.entries(
        rewardRules[tier],
      )) {
        const n = chest.reward?.[key];
        if (!Number.isSafeInteger(n)) continue;
        if (increment) {
          const realm = (n - base) / increment;
          if (!validPoints(realm) || realm > maxRealm) continue;
          realms.add(realm);
        } else if (n !== base) continue;
        items.push([key, n]);
      }
      if (items.length !== Object.keys(rewardRules[tier]).length)
        partial = true;
    }
    tiers.push({ tier, threshold, claimed, gap, ready, blocked, items });
  }
  // Every tier in one Go view uses the same realm. In a conflicting
  // snapshot the fixed rewards are the only unambiguous amounts.
  if (realms.size > 1) {
    partial = true;
    for (const row of tiers) {
      row.items = row.items.filter(([key]) => !rewardRules[row.tier][key][1]);
    }
  }
  return {
    day: dated ? day : null,
    points,
    maxPoints,
    rows,
    earned,
    tiers,
    partial: partial || tiers.length !== thresholds.length,
  };
}

// One best combination per exact sum. Extend the previous stage only, so
// no source can be spent twice. At most 19 scoring actions and 175 points.
function activityPlans(sources) {
  const plans = new Map([[0, { actions: 0, gain: 0, steps: [] }]]);
  for (const { key, each, left } of sources) {
    for (const base of [...plans.values()]) {
      for (let count = 1; count <= left; count++) {
        const gain = base.gain + each * count;
        const actions = base.actions + count;
        const prior = plans.get(gain);
        if (
          prior &&
          (prior.actions < actions ||
            (prior.actions === actions &&
              prior.steps.length <= base.steps.length + 1))
        )
          continue;
        plans.set(gain, {
          actions,
          gain,
          steps: [...base.steps, { key, count }],
        });
      }
    }
  }
  // Fewest actions, then least excess. Equal sums prefer fewer different activities.
  return [...plans.values()].sort(
    (a, b) => a.actions - b.actions || a.gain - b.gain,
  );
}

// The server has already applied the accounting day to every source and
// claim bit. Never carry a previous day's tasks or claims into this view.
export function deriveActivityAdvisor(snapshot) {
  const progress = activityChestProgress(snapshot);
  const { points, earned, rows, partial } = progress;
  const sources = rows.map(({ key, each, points, max_points: max }) => ({
    key,
    each,
    points,
    max,
    left: (max - points) / each,
    remaining: max - points,
  }));
  const remaining = sources.reduce((sum, row) => sum + row.remaining, 0);
  const tiers = [];
  const rewards = {};
  for (const {
    threshold,
    claimed,
    gap,
    ready,
    blocked,
    items,
  } of progress.tiers) {
    tiers.push({ threshold, claimed, gap, ready, blocked });
    if (claimed) continue;
    for (const [key, n] of items) rewards[key] = (rewards[key] ?? 0) + n;
  }

  const locked = tiers.filter((tier) => tier.gap > 0);
  const next = locked[0] ?? null;
  const targets = locked.filter(
    (tier) => tier === next || tier.threshold === maxPoints,
  );
  const plans = targets.length ? activityPlans(sources) : [];
  const routes = targets.map(({ threshold, gap }) => ({
    threshold,
    gap,
    plan: plans.find(({ gain }) => gain >= gap) ?? null,
  }));

  return {
    points,
    maxPoints,
    earned,
    remaining,
    sources,
    tiers,
    rewards,
    locked,
    pendingCount: tiers.filter((tier) => !tier.claimed && tier.gap === 0)
      .length,
    readyCount: tiers.filter((tier) => tier.ready).length,
    allClaimed:
      tiers.length === thresholds.length && tiers.every((tier) => tier.claimed),
    nextGap: next?.gap ?? null,
    fullGap: points == null ? null : maxPoints - points,
    routes,
    partial,
  };
}
