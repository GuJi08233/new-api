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

import { FPS } from './engine';

// Keep these values in lockstep with the local MasteryTrials checks and the
// fixed order/rewards in pkg/wendao/mastery_trials.go. The server view remains
// the only source of reward amounts.
export const MASTERY_TRIAL_RULES = Object.freeze({
  footwork: Object.freeze({
    target: 'armored',
    goal: Object.freeze({ seconds: 20, hits: 2 }),
    priority: 0,
  }),
  combo: Object.freeze({
    target: 'dummy',
    goal: Object.freeze({ n: 8 }),
    priority: 1,
  }),
  burst: Object.freeze({
    target: 'dummy',
    goal: Object.freeze({ total: 350, hit: 40 }),
    priority: 2,
  }),
  cleave: Object.freeze({
    target: 'swarm',
    goal: Object.freeze({ n: 4 }),
    priority: 3,
  }),
});

export const MASTERY_TRIAL_KEYS = Object.freeze(
  Object.keys(MASTERY_TRIAL_RULES).sort(
    (a, b) => MASTERY_TRIAL_RULES[a].priority - MASTERY_TRIAL_RULES[b].priority,
  ),
);

const GRADUATION_INDEX = MASTERY_TRIAL_KEYS.length;
const ALL_TRIALS_MASK = (1 << GRADUATION_INDEX) - 1;
const REWARD_KEYS = Object.freeze(['stone', 'essence', 'herb']);
const COST_FIELDS = [...REWARD_KEYS, 'ore', 'rep'];
const EXPECTED_REWARDS = Object.freeze([
  Object.freeze({ stone: 150, essence: 8 }),
  Object.freeze({ stone: 200, essence: 12 }),
  Object.freeze({ stone: 250, essence: 15 }),
  Object.freeze({ stone: 300, essence: 20 }),
  Object.freeze({ stone: 500, essence: 30, herb: 120 }),
]);
const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const safeInteger = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const validStock = (amount = 0) => safeInteger(amount);
export const isMasteryMask = (value) => safeInteger(value, 0, ALL_TRIALS_MASK);

// Cost omits zero fields. Never substitute the reference values for missing
// amounts, accept a different reward order, or display unexpected resources.
function copyReward(reward, index) {
  if (!isRecord(reward)) return null;
  const key = reward.key;
  if (key !== (MASTERY_TRIAL_KEYS[index] ?? 'graduation')) return null;
  const expected = EXPECTED_REWARDS[index];
  const copy = { key };
  for (const field of COST_FIELDS) {
    const amount = reward[field];
    if (amount !== expected[field]) return null;
    if (amount !== undefined) copy[field] = amount;
  }
  return copy;
}

const missingView = Object.freeze({
  mask: null,
  qualifiedMask: 0,
  graduated: false,
  graduationClaimed: false,
  rewards: Object.freeze([]),
  expired: false,
  hasData: false,
  valid: false,
});

// A day rollover does not reset mastery. Only an explicit expiry invalidates
// the snapshot. Copy live fields once, before rendering controls or advice.
export function masteryAdvisorView(input) {
  try {
    if (!isRecord(input)) return missingView;
    const expired = input.expired;
    if (expired === true) return { ...missingView, expired: true };
    const source =
      'view' in input
        ? input.view
        : 'mastery_trials' in input
          ? input.mastery_trials
          : input;
    if (!isRecord(source)) return missingView;
    const nestedExpired = source !== input ? source.expired : undefined;
    if (nestedExpired === true) return { ...missingView, expired: true };

    const { mask, graduated, graduation_claimed: claimed, rewards } = source;
    const { qualifiedMask = 0, res, essence } = input;
    const hasData = [mask, graduated, claimed, rewards].some(
      (value) => value !== undefined,
    );
    if (!hasData) return missingView;
    const maskValid = isMasteryMask(mask);
    const qualifiedValid = isMasteryMask(qualifiedMask);
    const complete = mask === ALL_TRIALS_MASK;
    const entries = [];
    const length = Array.isArray(rewards) ? rewards.length : 0;
    if (safeInteger(length, 0, EXPECTED_REWARDS.length)) {
      const seen = new Set();
      for (let index = 0; index < length; index += 1) {
        const reward = rewards[index];
        entries.push(seen.has(reward) ? null : copyReward(reward, index));
        seen.add(reward);
      }
    }
    // A stock near Go's int64 limit cannot be represented safely in JS.
    // Never promise a claim from a rounded or malformed balance.
    const stockValid =
      (res === undefined ||
        (isRecord(res) &&
          validStock(res.stone) &&
          (!complete || validStock(res.herb)))) &&
      validStock(essence);
    const valid =
      maskValid &&
      qualifiedValid &&
      stockValid &&
      (expired === undefined || expired === false) &&
      (nestedExpired === undefined || nestedExpired === false) &&
      graduated === complete &&
      typeof claimed === 'boolean' &&
      (!claimed || complete) &&
      entries.length === EXPECTED_REWARDS.length &&
      entries.every(Boolean);
    return {
      mask: maskValid ? mask : null,
      qualifiedMask: qualifiedValid ? qualifiedMask : 0,
      graduated: complete,
      graduationClaimed: complete && claimed === true,
      rewards: entries,
      expired: false,
      hasData,
      valid,
    };
  } catch {
    // A throwing accessor must never be treated as an omitted false flag.
    return missingView;
  }
}

function emptyReport(state = 'missing') {
  return {
    state,
    status: state,
    valid: false,
    partial: true,
    mask: 0,
    completed: 0,
    total: GRADUATION_INDEX,
    progress: { done: 0, total: GRADUATION_INDEX, percent: 0, mask: 0 },
    trials: [],
    pending: [],
    claimable: [],
    recommendations: [],
    recommendation: null,
    graduation: {
      unlocked: false,
      claimed: false,
      claimable: false,
      reward: null,
    },
    graduated: false,
    graduationClaimed: false,
    rewardTotal: null,
  };
}

export function deriveMasteryAdvisor(input) {
  return masteryReport(masteryAdvisorView(input));
}

// The trial controls already need a validated view while the advisor is
// closed. Reuse that same copy when it opens.
export function masteryReport(view, qualifiedMask = view.qualifiedMask) {
  if (view.expired) return emptyReport('expired');
  if (!view.hasData || view.mask === null) return emptyReport('missing');

  const partial = !view.valid || !isMasteryMask(qualifiedMask);
  const trials = MASTERY_TRIAL_KEYS.map((key, index) => {
    const rule = MASTERY_TRIAL_RULES[key];
    const claimed = Boolean(view.mask & (1 << index));
    const qualified = !partial && Boolean(qualifiedMask & (1 << index));
    const claimable = !claimed && qualified;
    const reward = view.rewards[index];
    return {
      index,
      key,
      target: rule.target,
      goal: rule.goal,
      reward: reward ? { stone: reward.stone, essence: reward.essence } : null,
      claimed,
      qualified,
      claimable,
      status: claimed ? 'claimed' : claimable ? 'claimable' : 'pending',
    };
  });
  const { graduated, graduationClaimed } = view;
  const gift = view.rewards[GRADUATION_INDEX];
  const graduation = {
    unlocked: graduated,
    claimed: graduationClaimed,
    claimable: !partial && graduated && !graduationClaimed,
    reward: gift
      ? { stone: gift.stone, essence: gift.essence, herb: gift.herb }
      : null,
  };

  const claimable = trials.filter((item) => item.claimable);
  const pending = trials.filter((item) => !item.claimed);
  const completed = GRADUATION_INDEX - pending.length;
  let recommendation = null;
  if (graduation.claimable) {
    recommendation = {
      kind: 'claim_graduation',
      index: GRADUATION_INDEX,
      key: 'graduation',
      reward: graduation.reward,
    };
  } else if (claimable.length) {
    const { index, key, reward } = claimable[0];
    recommendation = { kind: 'claim_trial', index, key, reward };
  } else if (!partial && pending.length) {
    const { index, key, target, goal } = pending[0];
    recommendation = { kind: 'challenge_trial', index, key, target, goal };
  }

  const rewardTotal = partial ? null : { stone: 0, essence: 0, herb: 0 };
  if (rewardTotal) {
    for (const reward of view.rewards) {
      for (const key of REWARD_KEYS) rewardTotal[key] += reward[key] ?? 0;
    }
  }

  const state = partial
    ? 'partial'
    : completed === GRADUATION_INDEX
      ? 'complete'
      : 'ready';
  return {
    state,
    status: state,
    valid: !partial,
    partial,
    mask: view.mask,
    completed,
    total: GRADUATION_INDEX,
    progress: {
      done: completed,
      total: GRADUATION_INDEX,
      percent: Math.round((completed / GRADUATION_INDEX) * 100),
      mask: view.mask,
    },
    trials,
    pending,
    claimable,
    recommendations: recommendation ? [recommendation] : [],
    recommendation,
    graduation,
    graduated,
    graduationClaimed,
    rewardTotal,
  };
}

// The same strict numeric checks are used by the local trial result display.
// A malformed run can never turn into a success merely through JS coercion.
export function passesMasteryTrial(key, target, run) {
  try {
    if (!MASTERY_TRIAL_KEYS.includes(key) || !isRecord(run)) return false;
    const rule = MASTERY_TRIAL_RULES[key];
    if (rule.target !== target) return false;
    switch (key) {
      case 'footwork':
        return (
          safeInteger(run.hp, 1) &&
          safeInteger(run.tick, rule.goal.seconds * FPS) &&
          safeInteger(run.hitsTaken, 0, rule.goal.hits)
        );
      case 'combo':
        return safeInteger(run.peakCombo, rule.goal.n);
      case 'burst': {
        const { dealt, maxHit } = run;
        return (
          (dealt === undefined || safeInteger(dealt)) &&
          (maxHit === undefined || safeInteger(maxHit)) &&
          (dealt >= rule.goal.total || maxHit >= rule.goal.hit)
        );
      }
      case 'cleave':
        return safeInteger(run.kills, rule.goal.n);
      default:
        return false;
    }
  } catch {
    return false;
  }
}

export const MASTERY_GRADUATION_INDEX = GRADUATION_INDEX;
export const MASTERY_ALL_TRIALS_MASK = ALL_TRIALS_MASK;
export const MASTERY_EXPECTED_REWARDS = EXPECTED_REWARDS;
