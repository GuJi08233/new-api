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

import { allianceWeekOffset, validDay } from './alliance_advisor';

// pkg/wendao/alliance_bounty.go: the bit index is fixed even if the
// projection contains just one bounty. Only the reward rotates.
const KINDS = ['donate', 'assist', 'attack'];
const REWARDS = [
  { stone: 120, herb: 30, rep: 12 },
  { stone: 160, herb: 40, rep: 16 },
  { stone: 200, herb: 50, rep: 20 },
];
const TARGET = 6;
const CLAIM_CONTRIBUTION = 20;

// pkg/wendao/alliance.go: DonationFunds, AllianceAssistDailyLimit,
// AllianceAssistContrib, AllianceAssistReward and AllianceCap(AllianceMaxLevel).
const DONATIONS = { ore: 3, stone: 1, herb: 1 };
const ASSIST_LIMIT = 3;
const ASSIST_CONTRIBUTION = 20;
const MAX_MEMBERS = 30;

const valid = (n) => Number.isSafeInteger(n) && n >= 0;
const count = (n) => (valid(n) && n > 0 ? n : 0);
const amount = (n, fallback) => (valid(n) ? n || 0 : fallback);
const memberId = (row) =>
  count(typeof row === 'number' ? row : (row?.user_id ?? row?.id));

// Keep the original card and advisor on the same index, progress and
// eligibility. In particular, never turn an invalid index into a claim.
export function bountyBoard(source, offset) {
  if (!Array.isArray(source)) return [];
  const rows = [];
  const seen = new Set();
  const period = REWARDS.length;
  const rotation =
    offset == null ? null : ((offset % period) + period) % period;
  for (const row of source.slice(0, KINDS.length)) {
    const index = row?.index ?? KINDS.indexOf(row?.kind);
    if (!valid(index) || index >= KINDS.length || seen.has(index)) continue;
    const kind = KINDS[index];
    if (row.kind != null && row.kind !== kind) continue;
    seen.add(index);
    const fallback =
      rotation === null ? null : REWARDS[(index + rotation) % period];
    const reward = {};
    for (const key of ['stone', 'herb', 'rep']) {
      reward[key] = amount(row.reward?.[key], fallback?.[key] ?? null);
    }
    const target = count(row.target) || TARGET;
    const progress =
      row.progress == null && row.completed === true
        ? target
        : count(row.progress);
    const completed = progress >= target;
    const claimed = row.claimed === true;
    rows.push({
      index: index || 0,
      kind,
      target,
      progress,
      completed,
      claimed,
      claimable:
        completed &&
        (row.completed ?? true) === true &&
        (row.claimed ?? false) === false &&
        row.claimable === true,
      contribution: amount(row.contribution, CLAIM_CONTRIBUTION),
      reward: Object.values(reward).includes(null) ? null : reward,
    });
  }
  return rows;
}

// A missing roster still leaves the daily quota known. Only count actions
// when we can also establish that there are distinct eligible allies.
export function allianceAssistQuota(view) {
  try {
    const self = memberId(view.self ?? view.member);
    const limit =
      view.assistLimit ??
      view.assist_limit ??
      view.rules?.assist_limit ??
      ASSIST_LIMIT;
    const used = view.assistUsed ?? view.assist_used ?? 0;
    const ids = view.assistedIds ?? view.assisted_ids ?? [];
    if (!Array.isArray(ids) || !valid(used) || !valid(limit)) return null;
    const length = ids.length;
    if (!valid(length) || length > ASSIST_LIMIT) return null;
    const assisted = new Set();
    for (let i = 0; i < length; i++) {
      const id = memberId(ids[i]);
      if (!id || id === self) return null;
      assisted.add(id);
    }
    const left = Math.max(
      0,
      Math.min(limit, ASSIST_LIMIT) - Math.max(used, assisted.size),
    );
    if (!left || !self) return { left, available: 0 };
    const members = view.members;
    if (!Array.isArray(members)) return { left, available: 0 };
    const targets = new Set();
    for (let i = 0; i < Math.min(members.length, MAX_MEMBERS); i++) {
      const id = memberId(members[i]);
      if (id && id !== self && !assisted.has(id)) targets.add(id);
    }
    // A reduced response can omit previously assisted IDs. Do not promise a
    // target who may already have used today's one assist from this player.
    const unknown = Math.max(0, used - assisted.size);
    return {
      left,
      available: Math.min(left, Math.max(0, targets.size - unknown)),
    };
  } catch {
    // A broken roster must not take down the gift or bounty board.
    return null;
  }
}

function attackAvailable(view) {
  const { boss, day, member } = view;
  const attacks =
    boss?.my_attacks ??
    view.array?.my_strokes ??
    (member?.week === view.week ? member?.week_attacks : undefined);
  const last =
    view.attackDay ??
    member?.attack_day ??
    member?.attackDay ??
    (attacks === 0 ? '' : null);
  if (!validDay(day) || !count(boss?.hp) || (view.teamReady ?? true) !== true)
    return 0;
  if (boss.max_hp != null && boss.hp > count(boss.max_hp)) return 0;
  if (attacks != null && (!valid(attacks) || attacks >= 7)) return 0;
  return last === '' || (validDay(last) && last < day) ? 1 : 0;
}

// Each donation advances exactly one slot, regardless of size. Split into
// one-unit gifts, preferring the highest personal contribution per unit.
function donationPlan(inventory, times) {
  const gifts = [];
  for (const [resource, contribution] of Object.entries(DONATIONS)) {
    const n = Math.min(times, count(inventory?.[resource]));
    if (n) gifts.push({ resource, times: n, contribution });
    times -= n;
    if (!times) break;
  }
  return gifts;
}

function emptyReport(status = 'unavailable') {
  return {
    status,
    advice: [status],
    rows: [],
    total: {
      progress: 0,
      target: 0,
      gap: 0,
      completed: 0,
      claimed: 0,
      claimable: 0,
      claimableContribution: 0,
    },
    nextMilestone: null,
    minimumPlan: [],
    recommendations: [],
    claimable: [],
  };
}

export function deriveBountyAdvisor(snapshot) {
  if (
    snapshot?.alliance === null ||
    (snapshot?.alliance?.id != null && !count(snapshot.alliance.id)) ||
    (!snapshot?.alliance && Array.isArray(snapshot?.list))
  )
    return emptyReport('join');
  if (!snapshot) return emptyReport();

  const week = snapshot.bounty_week ?? snapshot.week;
  const serverWeek = snapshot.serverWeek ?? snapshot.week;
  const offset = allianceWeekOffset(week, snapshot.day);
  if (
    week != null &&
    (offset === null || (serverWeek != null && serverWeek !== week))
  )
    return emptyReport('stale');
  const board = bountyBoard(snapshot.bounties ?? snapshot.rows, offset);
  if (!board.length) return emptyReport();

  const active = (snapshot.bounty_active ?? snapshot.active) === true;
  const inventory =
    snapshot.inventory ?? snapshot.resources ?? snapshot.sect?.res;
  const assistReward = snapshot.assistReward ?? snapshot.rules?.assist_reward;
  const capacities = {
    assist: allianceAssistQuota(snapshot)?.available ?? 0,
    attack: attackAvailable(snapshot),
  };
  const report = emptyReport('ready');
  const { total, rows, claimable } = report;
  const needsParticipation =
    !active && board.some((row) => !row.claimed && row.completed);
  for (const item of board) {
    const progress = Math.min(item.progress, item.target);
    const gapActions = item.target - progress;
    const pending = !item.claimed && gapActions > 0;
    // Even a completed bounty still accepts an action to establish activity.
    const useful = pending ? gapActions : Number(needsParticipation);
    const gifts = item.kind === 'donate' ? donationPlan(inventory, useful) : [];
    const remainingExecutable =
      item.kind === 'donate'
        ? gifts.reduce((sum, gift) => sum + gift.times, 0)
        : Math.min(useful, capacities[item.kind]);
    const row = {
      ...item,
      progress,
      gapActions,
      gifts,
      remainingExecutable,
      claimable: active && offset !== null && item.claimable,
      canFinish: pending && remainingExecutable === gapActions,
    };
    if (item.kind === 'assist') {
      row.actionReward = {
        contribution: ASSIST_CONTRIBUTION,
        stone: amount(assistReward?.stone, 80),
        rep: amount(assistReward?.rep, 10),
      };
    }
    rows.push(row);
    if (row.claimable) {
      claimable.push(row);
      total.claimableContribution = Math.min(
        Number.MAX_SAFE_INTEGER,
        total.claimableContribution + item.contribution,
      );
    }
    total.progress = Math.min(
      Number.MAX_SAFE_INTEGER,
      total.progress + progress,
    );
    total.target = Math.min(
      Number.MAX_SAFE_INTEGER,
      total.target + item.target,
    );
    total.gap = Math.min(Number.MAX_SAFE_INTEGER, total.gap + gapActions);
    if (item.completed) total.completed++;
    if (item.claimed) total.claimed++;
  }
  total.claimable = claimable.length;

  // Counters are independent. Other actions cannot close a bounty's gap.
  // Choose the fewest actions achievable today, then save inventory, then
  // prefer the larger stone reward. Never budget unclaimed future rewards.
  const pending = rows.filter((row) => !row.completed && !row.claimed);
  pending.sort(
    (a, b) =>
      Number(b.canFinish) - Number(a.canFinish) ||
      a.gapActions - b.gapActions ||
      Number(a.kind === 'donate') - Number(b.kind === 'donate') ||
      (b.reward?.stone ?? 0) - (a.reward?.stone ?? 0) ||
      a.index - b.index,
  );
  const next = pending[0] ?? null;
  report.nextMilestone = next;
  if (next?.canFinish) {
    report.minimumPlan = [
      {
        index: next.index,
        kind: next.kind,
        times: next.gapActions,
        gifts: next.gifts,
      },
    ];
  }

  let recommendations = pending.filter((row) => row.remainingExecutable > 0);
  if (needsParticipation && !recommendations.length) {
    const eligible = rows.filter((row) => row.remainingExecutable > 0);
    const first =
      eligible.find((row) => row.kind === 'assist') ??
      eligible.find((row) => row.kind === 'attack') ??
      eligible[0];
    if (first) recommendations = [first];
  }
  report.recommendations = recommendations.map((row) => ({
    index: row.index,
    kind: row.kind,
    times: row.remainingExecutable,
  }));
  report.advice = [];
  if (total.claimed === rows.length) report.advice.push('complete');
  else if (!active) report.advice.push('participate');
  if (claimable.length) report.advice.push('claim');
  if (!report.advice.length && !recommendations.length)
    report.advice.push(next ? 'wait' : 'stale');
  return report;
}
