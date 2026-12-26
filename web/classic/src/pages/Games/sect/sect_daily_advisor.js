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

import { getDailyTaskText, PILLS, RARES } from './text';
import { getSkillNames, getWeaponNames } from '../wendao/doufa/text';
import { dailyClaimStatus } from './daily';
import {
  isPathCount,
  isPathDay,
  isPathSect,
  isPathTimestamp,
  nextPathRank,
  pathDuelSummary,
  pathReward,
  pathSects,
  pathStipendAfterMerit,
  pathTrialsUsed,
  sectGoods,
  sectPathAdvisorView,
} from './sect_path_advisor';

const resources = ['stone', 'herb', 'ore'];
const fields = [
  'merit',
  ...resources,
  'rep',
  'essence',
  'qi',
  'rare',
  'marrow',
];
const taskNames = getDailyTaskText((key) => key);
const weapons = Object.keys(getWeaponNames((key) => key));
const skills = Object.keys(getSkillNames((key) => key));
const positive = (n) => isPathCount(n) && n > 0;
const count = (n) => (isPathCount(n) ? n || 0 : null);
const record = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const stockCount = (stock, key) =>
  stock && stock[key] === undefined ? 0 : count(stock?.[key]);

// Only compare server snapshots. DailyView.ResetAt is server-local midnight,
// while spar_bounty.go uses a separate UTC day. Never pass a ticking timestamp.
export function sectDailyAdvisorView(input) {
  const { sect, standing, rules, hero, snapshotAt } = input ?? {};
  const base = sectPathAdvisorView(input);
  const reset = sect?.daily?.reset_at;
  const dated = isPathTimestamp(snapshotAt);
  const expired =
    reset == null || reset === 0
      ? dated &&
        isPathDay(base.daily?.day) &&
        Math.floor(snapshotAt / 86400) !== Date.parse(base.daily.day) / 86400000
      : !isPathTimestamp(reset) || (dated && snapshotAt >= reset);
  // expCapacity (travel.go): any layer before the ninth has at least
  // one whole final layer left, more than the largest award (120).
  const lastLayer =
    positive(hero?.layer) && hero.layer <= 9 ? hero.layer === 9 : null;
  const stock =
    base.identity === 'disciple' && record(sect?.res) ? sect.res : null;
  return {
    ...base,
    expired: expired || (snapshotAt != null && snapshotAt !== 0 && !dated),
    sects: rules?.sects,
    merit: standing?.path?.merit === undefined ? 0 : standing.path.merit,
    rates: rules?.donate_rate,
    stone: stockCount(stock, 'stone'),
    herb: stockCount(stock, 'herb'),
    ore: stockCount(stock, 'ore'),
    activity: hero?.activity_chests,
    lastLayer,
    need: lastLayer ? hero.need : null,
    exp: lastLayer ? hero.exp : null,
    full: hero?.bottleneck === true,
  };
}

// Save.Donate has no per-day counter. Cost omits zero fields. Only whole
// lots leave the storehouse and one resource cannot cover another's residue.
function donationQuote(view) {
  const { rates } = view;
  if (!record(rates)) return null;
  const rows = [];
  let merit = 0;
  for (const key of resources) {
    const amount = count(view[key]);
    const rate = rates[key];
    if (amount === null || !positive(rate)) return null;
    const lots = Math.floor(amount / rate);
    const spent = lots * rate;
    rows.push({
      key,
      amount,
      rate,
      merit: lots,
      spent,
      remainder: amount - spent,
    });
    merit += lots;
  }
  return isPathCount(merit) ? { rows, merit } : null;
}

function totalRewards(rows, projected = false) {
  const total = {};
  for (const key of fields) {
    let value = 0;
    for (const row of rows) {
      const reward = projected && row.defer ? row.defer : row.reward;
      value += reward[key] ?? 0;
    }
    if (!isPathCount(value)) return null;
    total[key] = value || 0;
  }
  return total;
}

// Exchange spends Merit, promotion checks Earned. Skip rank-locked items
// and unique library items whose ownership cannot be verified.
function nextExchange(view, npc) {
  if (!isPathCount(view.merit)) return null;
  let target = null;
  for (const item of sectGoods(npc)) {
    const { id, merit } = item;
    if (
      (item.rank ?? 0) > view.rank ||
      merit <= view.merit ||
      (target && merit >= target.merit)
    )
      continue;
    const type = id.split('_', 1)[0];
    const key = id.slice(type.length + 1);
    if (type === 'pill' && !PILLS.includes(key)) continue;
    if (type === 'rare' && !RARES.includes(key)) continue;
    if (type === 'arm' || type === 'skill') {
      const arm = type === 'arm';
      const known = arm ? weapons : skills;
      const owned = view.book?.arms?.[arm ? 'weapons' : 'skills'];
      if (
        !known.includes(key) ||
        !Array.isArray(owned) ||
        owned.length > known.length ||
        owned.includes(undefined) ||
        !owned.every((entry) => known.includes(entry)) ||
        owned.includes(key)
      )
        continue;
    }
    target = { id, type, key, merit, gap: merit - view.merit };
  }
  return target;
}

// Each daily pays the same contribution. For any given number of claims,
// choose the fewest repetitions. For a given number of contract wins,
// choose the highest payouts. Claim-all and mixed donations each take one
// action. Never budget resources that have yet to arrive.
function meritRoute(gap, rows, dailyMerit, donation) {
  const contracts = rows.filter((row) => row.kind === 'task');
  const work = rows
    .filter(
      (row) => row.kind === 'work' || (row.kind === 'bounty' && row.linked),
    )
    .sort((a, b) => (a.left ?? 1) - (b.left ?? 1));
  const ready = rows.find((row) => row.kind === 'claim')?.claims ?? 0;
  const routes = [];
  for (let n = 0; n <= contracts.length; n++) {
    const wins = contracts.slice(0, n);
    const payout = wins.reduce((sum, row) => sum + row.payout.merit, 0);
    const unlocked = ready + Number(!!wins[0]?.linked);
    // -1 skips the claim entirely, 0 claims only already unlocked tasks.
    for (let k = -1; k <= work.length; k++) {
      if (k === 0 && !unlocked) continue;
      const extra = work.slice(0, Math.max(0, k));
      const claim = k < 0 ? 0 : unlocked + k;
      const need = Math.max(0, gap - (payout + dailyMerit * claim));
      const donate = Math.min(need, donation?.merit ?? 0);
      const steps =
        n +
        extra.reduce((sum, row) => sum + (row.left ?? 1), 0) +
        Number(claim > 0) +
        Number(donate > 0);
      routes.push({
        actions: [...wins, ...extra],
        claim,
        donate,
        steps,
        short: need - donate,
      });
    }
  }
  routes.sort(
    (a, b) => a.short - b.short || a.steps - b.steps || a.donate - b.donate,
  );
  const best = routes[0];
  const gift = {};
  let left = best.donate;
  for (const { key, rate, merit } of donation?.rows ?? []) {
    const lots = Math.min(left, merit);
    if (lots) gift[key] = lots * rate;
    left -= lots;
  }
  return { ...best, gift };
}

// sparBountyReward (spar_bounty.go). Only the actual result is credited,
// including fractional cultivation when reaching the ninth-layer cap.
function sparBounty(view, challenge) {
  if (!challenge || view.sparUtcDay == null) return null;
  if (challenge.claimed) {
    const receipt = view.sparBounty.result;
    if (receipt != null && receipt.day !== challenge.day) return null;
    return { ...challenge, outcomes: [] };
  }
  if (view.lastLayer == null && !view.full) return null;
  let room = view.full ? 0 : 120;
  if (view.lastLayer && !view.full) {
    if (
      !positive(view.need) ||
      !Number.isFinite(view.exp) ||
      view.exp < 0 ||
      view.exp > view.need
    )
      return null;
    room = view.need - view.exp;
  }
  return {
    ...challenge,
    outcomes: [
      { stone: 15, herb: 8, exp: Math.min(25, room) },
      { stone: 50, herb: 20, exp: Math.min(70, room) },
      { stone: 80, herb: 30, exp: Math.min(120, room) },
    ],
  };
}

function dailyActivity(activity, day, battle) {
  // Activity points are earned on completion, never again on claim.
  // Use only claimable server quotes. A full pill stack blocks the tier.
  const rows = [];
  let activityLeft = null;
  let partial = false;
  if (!activity || activity.day !== day)
    return { rows, activityLeft, partial: !!activity };
  if (Array.isArray(activity.sources)) {
    const source = activity.sources.slice(0, 6).find((s) => s?.key === 'daily');
    if (
      isPathCount(source?.max_points) &&
      isPathCount(source.points, source.max_points) &&
      isPathCount(activity.max_points) &&
      isPathCount(activity.points, activity.max_points)
    ) {
      activityLeft =
        Math.min(
          source.max_points - source.points,
          activity.max_points - activity.points,
        ) || 0;
    }
  }
  if (Array.isArray(activity.tiers)) {
    for (let i = 0; i < Math.min(3, activity.tiers.length); i++) {
      const tier = activity.tiers[i];
      if (
        tier?.tier !== i ||
        tier.claimed ||
        tier.pill_full ||
        tier.claimable !== true ||
        !positive(tier.threshold) ||
        !isPathCount(activity.points) ||
        activity.points < tier.threshold
      )
        continue;
      // Hero actions other than sync and flee are unavailable in battle.
      if (battle) {
        partial = true;
        continue;
      }
      const cost = pathReward(tier.reward);
      const essence = stockCount(tier.reward, 'essence');
      const qi = stockCount(tier.reward, 'qi');
      if (cost && isPathCount(essence) && isPathCount(qi))
        rows.push({
          kind: 'activity',
          threshold: tier.threshold,
          ready: true,
          reward: { ...cost, essence, qi },
        });
      else partial = true;
    }
  }
  return { rows, activityLeft, partial };
}

export function deriveSectDailyAdvisor(snapshot) {
  const view = snapshot?.sect ? sectDailyAdvisorView(snapshot) : snapshot;
  const daily = view?.daily;
  const status = dailyClaimStatus(daily);
  // daily.go DailyTasks never requires more than three repetitions.
  if (
    !status ||
    !daily.tasks.every(
      (task) =>
        Object.hasOwn(taskNames, task.key) &&
        task.need <= 3 &&
        (!['bounty', 'sect'].includes(task.key) || task.need === 1),
    )
  )
    return null;
  const disciple = view.identity === 'disciple';
  const knownRank =
    disciple && isPathSect(view.sectId) && isPathCount(view.rank, 3);
  const { book, activity } = view;
  if (
    view.expired ||
    !isPathDay(daily.day) ||
    (book != null && book.day !== daily.day) ||
    (daily.chest !== undefined && typeof daily.chest !== 'boolean') ||
    (daily.chest && daily.tasks.some((task) => !task.claimed))
  ) {
    return { stale: true };
  }

  const sects = pathSects(view.sects);
  const donation = disciple ? donationQuote(view) : null;
  const duels = pathDuelSummary(view);
  const rows = [];
  const boards = [];
  let partial =
    (!duels.day && !!view.identity) ||
    (disciple && (!knownRank || typeof view.stipendReady !== 'boolean'));
  const merit = disciple ? count(view.dailyMerit) : 0;
  // Compact snapshots can omit a reward quote or the disciple bonus.
  // Retain independently known amounts and flag the incomplete total.
  const cost = pathReward(daily.reward, merit ?? 0);
  const reward = cost ?? (merit ? { merit } : null);
  const pending = daily.tasks.filter((task) => !task.claimed);
  const ready = status.claimableCount;
  const work = pending.filter((task) => task.have < task.need);
  if (pending.length && (!cost || merit === null)) partial = true;
  if (ready && reward) {
    const combined = totalRewards(Array(ready).fill({ reward }));
    if (combined)
      rows.push({
        kind: 'claim',
        claims: ready,
        ready: true,
        reward: combined,
      });
    else partial = true;
  }
  for (const board of [duels.tasks, duels.bounties]) {
    if (!board || !duels.day) continue;
    const { kind } = board;
    const key = kind === 'task' ? 'sect' : 'bounty';
    const linkedTask = work.find((task) => task.key === key);
    const available = board.rows.filter((c) => c.status === 'ready');
    const done = board.rows.filter((c) => c.status === 'done').length;
    boards.push({
      kind,
      done,
      total: board.rows.length,
      ready: available.length,
    });
    if (board.partial || board.rows.some((c) => c.status === 'unknown'))
      partial = true;
    // FinishDuel grants one quote and advances the matching daily. Its
    // separate claim is attached to the first win only, never to each try.
    for (const [i, c] of available.entries()) {
      const linked = !!reward && !!linkedTask && i === 0;
      const combined = linked
        ? totalRewards([{ reward: c.payout }, { reward }])
        : c.payout;
      if (!combined) {
        partial = true;
        continue;
      }
      rows.push({
        kind,
        id: c.id,
        region: c.region || 0,
        tier: c.tier,
        payout: c.payout,
        linked,
        reward: combined,
      });
    }
  }
  let canOpen = daily.chest === false && (!!reward || !pending.length);
  if (daily.chest === undefined) partial = true;
  for (const task of work) {
    if (task.key === 'sect' || task.key === 'bounty') {
      const kind = task.key === 'sect' ? 'task' : 'bounty';
      if (!rows.some((row) => row.kind === kind && row.linked)) {
        canOpen = false;
        partial = true;
      }
      continue;
    }
    if (reward)
      rows.push({
        kind: 'work',
        key: task.key,
        left: task.need - task.have,
        reward,
      });
  }

  const streak = count(daily.streak);
  const interval = daily.streak_bonus;
  const days =
    streak !== null && positive(interval)
      ? interval - (streak % interval)
      : null;
  const chest = {
    opened: daily.chest === true,
    ready: daily.chest === false && status.chestReady,
    streak,
    days,
    bonus: daily.chest === false && days === 1,
  };
  if (!chest.opened && canOpen) {
    if (days === null) partial = true;
    rows.push({
      kind: 'chest',
      ready: chest.ready,
      reward: { qi: 1, rare: 1, marrow: Number(chest.bonus) },
    });
  }

  if (knownRank && view.stipendReady === true) {
    const stipend = Array.isArray(view.rankStipend)
      ? pathReward(view.rankStipend[view.rank])
      : null;
    if (stipend) {
      const gain = rows.reduce((sum, row) => sum + (row.reward.merit ?? 0), 0);
      const defer = pathStipendAfterMerit(view, stipend, gain);
      rows.push({ kind: 'stipend', ready: true, reward: stipend, defer });
    } else partial = true;
  }

  const activityRewards = dailyActivity(activity, daily.day, view.battle);
  rows.push(...activityRewards.rows);
  rows.sort(
    (a, b) =>
      (b.reward.merit ?? 0) - (a.reward.merit ?? 0) ||
      (b.reward.stone ?? 0) - (a.reward.stone ?? 0) ||
      Number(!!b.ready) - Number(!!a.ready),
  );
  // Contribution comes first in this order, before collecting the stipend.
  const remaining = totalRewards(rows, true);
  const claimable = totalRewards(rows.filter((row) => row.ready));
  const goals = [];
  if (knownRank) {
    const gate = nextPathRank(view.rank, view.rankMerit, view.rankRealm);
    if (gate && isPathCount(view.earned) && isPathCount(view.realm, 6)) {
      goals.push({
        ...gate,
        need: gate.need || 0,
        gap: Math.max(0, gate.threshold - view.earned),
        realmReady: view.realm >= gate.need,
      });
    }
    const npc = sects.find((s) => s.id === view.sectId);
    const exchange = nextExchange(view, npc);
    if (exchange) goals.push(exchange);
    for (const goal of goals) {
      // Even with enough lifetime merit, promote runs on a positive grant.
      if (goal.realmReady !== false && remaining && merit !== null)
        goal.route = meritRoute(Math.max(1, goal.gap), rows, merit, donation);
    }
  }
  const trials = [];
  if (view.identity === 'loose' && duels.day) {
    if (view.rejoinAt == null) partial = true;
    for (const sect of sects) {
      const used = pathTrialsUsed(book, sect.id, view.trialTries);
      if (used !== null)
        trials.push({ id: sect.id, left: view.trialTries - used });
    }
  }
  const spar = duels.spar;
  const mirror = spar && {
    remaining: spar.remaining,
    limit: spar.limit,
    step: spar.perRealm,
    blocked: spar.blocked,
    minimum: {
      stone: spar.remaining * spar.base,
      rep: spar.remaining * spar.rep,
      essence: spar.remaining * spar.essence,
    },
  };
  return {
    stale: false,
    disciple,
    donation,
    goals,
    rows,
    boards,
    chest,
    done: daily.tasks.length - pending.length,
    total: daily.tasks.length,
    claimable,
    remaining,
    activityLeft: activityRewards.activityLeft,
    partial: partial || !remaining || activityRewards.partial,
    blocked: duels.blockers.length > 0,
    trials,
    rejoinAt:
      trials.length && isPathTimestamp(view.rejoinAt) ? view.rejoinAt : null,
    mirror:
      mirror && Object.values(mirror.minimum).every((n) => isPathCount(n))
        ? mirror
        : null,
    challenge: sparBounty(view, duels.challenge),
  };
}
