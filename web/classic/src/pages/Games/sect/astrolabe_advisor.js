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

// pkg/wendao/alliance_astrolabe.go · AllianceAstrolabeTiers and
// AllianceAstrolabeDaily*. Older views can omit the reward previews.
export const STAR_GIFTS = [
  { target: 3, stone: 50, herb: 10, contribution: 10 },
  { target: 8, stone: 90, herb: 20, contribution: 18 },
  { target: 15, stone: 140, herb: 35, contribution: 30 },
];

const amount = (value, fallback) =>
  Number.isSafeInteger(value) && value >= 0 ? value || 0 : fallback;

// Use the same reward previews for the action labels and the projections.
// The older contribution field is the daily award, not the member's balance.
export function infusionReward(chart) {
  return {
    stone: amount(chart.infuse_reward?.stone, 30),
    rep: amount(chart.infuse_reward?.rep, 3),
    contribution: amount(
      chart.infuse_contribution,
      amount(chart.contribution, 6),
    ),
  };
}

export function starGiftReward(row, rule) {
  return {
    stone: amount(row?.reward?.stone, rule.stone),
    herb: amount(row?.reward?.herb, rule.herb),
    contribution: amount(row?.contribution, rule.contribution),
  };
}

// A claim sends the index in AllianceAstrolabeTiers, even if a compact
// response omits earlier tiers. Conflicting duplicates have no reliable mask.
function starGiftRows(tiers) {
  const rows = new Array(STAR_GIFTS.length);
  if (!Array.isArray(tiers)) return rows;
  for (let i = 0; i < Math.min(tiers.length, STAR_GIFTS.length); i++) {
    const row = tiers[i];
    const index = STAR_GIFTS.findIndex((rule) => rule.target === row?.target);
    if (index >= 0) rows[index] = rows[index] === undefined ? row : null;
  }
  return rows;
}

// The Thursday of an ISO week determines its year, including across New Year.
// Only the astrolabe uses this UTC period here, not the alliance page's day.
function daysThroughSunday(day, week) {
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    typeof week !== 'string' ||
    !/^\d{4}-W\d{2}$/.test(week)
  )
    return 0;
  const date = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(day))
    return 0;
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const year = date.getUTCFullYear();
  const dayOfYear = (date.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1;
  const number = String(Math.ceil(dayOfYear / 7)).padStart(2, '0');
  return week === year + '-W' + number ? 8 - weekday : 0;
}

// Retain the last reported progress while waiting for a fresh UTC snapshot.
export function astrolabeState(chart, utcDay) {
  if (!chart) return null;
  const days = daysThroughSunday(chart.day, chart.week);
  const current =
    days > 0 &&
    (utcDay == null || utcDay === chart.day) &&
    Number.isSafeInteger(chart.points) &&
    (chart.infused == null || typeof chart.infused === 'boolean') &&
    (chart.participated == null || typeof chart.participated === 'boolean') &&
    (chart.claimable == null || typeof chart.claimable === 'boolean') &&
    !(chart.infused && chart.participated === false);
  return {
    current,
    days,
    points: amount(chart.points, 0),
    participated: chart.participated === true || chart.infused === true,
    claimable: chart.claimable !== false,
    rows: starGiftRows(chart.tiers),
  };
}

export function canClaimStarGift(state, row) {
  return (
    state.current &&
    state.participated &&
    state.claimable &&
    state.points >= row.target &&
    row.reached === true &&
    (row.claimed == null || row.claimed === false) &&
    (row.claimable == null || row.claimable === true)
  );
}

function addGift(total, gift) {
  total.stone += gift.stone;
  total.herb += gift.herb;
  total.contribution += gift.contribution;
}

// The personal claim mask survives an alliance change. Keep it separate
// from the new alliance's progress, even if this tier is no longer reached.
function giftEligibility(row, gap, today, state) {
  if (row?.claimed === true) return 'claimed';
  if (gap > today) return 'pending';
  if (
    !row ||
    (row.claimed != null && row.claimed !== false) ||
    (row.reached != null && row.reached !== (gap === 0)) ||
    (row.claimable != null && typeof row.claimable !== 'boolean')
  )
    return 'unknown';

  // Match the host's claim controls. A first infusion also qualifies the
  // player for earlier tiers, even when claimable was false before it.
  if (!gap && state.participated)
    return canClaimStarGift(state, row) ? 'ready' : 'unknown';
  return today ? 'after' : 'unknown';
}

// Cost.cappedByStock uses Go's MaxInt. Don't predict a balance if the
// inventory or the result is outside the exact integer range of JSON in JS.
function projectedBalance(stock, gain) {
  if (!Number.isSafeInteger(stock) || stock < 0) return null;
  return Number.isSafeInteger(stock + gain) ? stock + gain : null;
}

// updateSectAllianceAstrolabe rejects a contribution balance >= 2^53.
export function canReceiveContribution(balance, gain) {
  return balance == null || projectedBalance(balance, gain) !== null;
}

export function deriveAstrolabeAdvisor(snapshot) {
  // sectAllianceView returns list and caps without an alliance for nonmembers.
  if (
    snapshot?.alliance === null ||
    (!snapshot?.alliance &&
      !snapshot?.astrolabe &&
      Array.isArray(snapshot?.list))
  )
    return { advice: ['join'] };
  const chart =
    snapshot && Object.hasOwn(snapshot, 'astrolabe')
      ? snapshot.astrolabe
      : snapshot;
  const state = astrolabeState(chart, snapshot?.utcDay);
  if (!state?.current) return { advice: ['refresh'] };

  // Fifteen unlocks the last gift. It does not cap points or daily infusions.
  const { days, points, rows } = state;
  const today = chart.infused ? 0 : 1;
  const remaining = days - 1 + today;
  const unlocked = { stone: 0, herb: 0, contribution: 0 };
  const gain = { stone: 0, herb: 0, rep: 0, contribution: 0 };
  if (today) Object.assign(gain, infusionReward(chart));

  let stage = 0;
  let ready = 0;
  let after = 0;
  const tiers = STAR_GIFTS.map((rule, index) => {
    const { target } = rule;
    const row = rows[index];
    const gift = starGiftReward(row, rule);
    const gap = Math.max(0, target - points);
    if (!gap) {
      stage++;
      addGift(unlocked, gift);
    }

    const status = giftEligibility(row, gap, today, state);
    if (status === 'ready') ready++;
    if (status === 'after') after++;
    if (status === 'ready' || status === 'after') addGift(gain, gift);
    return { target, gap, status };
  });

  if (
    !Object.values(gain).every(Number.isSafeInteger) ||
    !Object.values(unlocked).every(Number.isSafeInteger) ||
    !canReceiveContribution(snapshot.memberContribution, gain.contribution)
  )
    return { advice: ['refresh'] };

  const next = tiers.find((tier) => tier.gap > 0);
  let goal = null;
  if (next) {
    const { target, gap } = next;
    const help = Math.max(0, gap - remaining);
    goal = { target, gap, help, soloDate: null };
    if (!help) {
      const finish = new Date(chart.day + 'T00:00:00Z');
      finish.setUTCDate(finish.getUTCDate() + gap - today);
      goal.soloDate = finish.toISOString().slice(0, 10);
    }
  }

  const advice = [];
  if (today) advice.push(goal ? 'infuse' : 'keep');
  if (after) advice.push('claimAfter');
  else if (ready) advice.push('claim');
  if (tiers.some((tier) => tier.status === 'unknown')) advice.push('refresh');
  if (goal?.help) advice.push('help');
  if (!advice.length) advice.push(goal && remaining ? 'tomorrow' : 'done');

  const balance = {
    stone: projectedBalance(snapshot.stone, gain.stone),
    herb: projectedBalance(snapshot.herb, gain.herb),
    rep: projectedBalance(snapshot.rep, gain.rep),
    contribution: projectedBalance(
      snapshot.memberContribution,
      gain.contribution,
    ),
  };
  return {
    points,
    stage,
    tiers,
    unlocked,
    today,
    remaining,
    goal,
    ready,
    after,
    gain,
    balance: Object.values(balance).includes(null) ? null : balance,
    advice,
  };
}
