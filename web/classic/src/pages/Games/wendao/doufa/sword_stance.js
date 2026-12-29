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
  sealSnapshot,
  sealInputs,
  sealRecord,
  validSealDay,
} from '../journey/seal_view';

// 金、木、水、火、土。表项为该剑势克制的对手，与问道大比的五行关系一致。
export const STANCE_TARGETS = [1, 4, 3, 0, 2];

function five(values, valid) {
  return (
    Array.isArray(values) &&
    values.length === 5 &&
    STANCE_TARGETS.every((_, i) => valid(values[i], i))
  );
}

function isElement(value) {
  return (
    Number.isInteger(value) && !Object.is(value, -0) && value >= 0 && value < 5
  );
}

const fields = new Set([
  'day',
  'enemy_stances',
  'solves',
  'done',
  'full',
  'matches',
  'retryable',
  'reward',
  'history',
]);

// 只接受同一天的原谱与连续的累计值。未完成的 GET 不能携带上一次尝试的反馈。
export function validSwordStanceView(view, previous, picks) {
  [view, previous, picks] = sealInputs(view, previous, picks);
  // 同盘重试的校验基准可能是上一轮的未通过回执。
  if (sealRecord(previous) && previous.retryable === true) {
    const { matches, retryable, ...board } = previous;
    if (
      previous.done ||
      previous.full ||
      !(five(matches, (v) => typeof v === 'boolean') && !matches.every(Boolean))
    )
      return false;
    previous = sealSnapshot(board);
  }
  if (
    !sealRecord(view) ||
    !validSealDay(view.day) ||
    (previous !== null && !validSwordStanceView(previous)) ||
    (picks !== undefined && (!previous || previous.done || previous.full)) ||
    Object.keys(view).some((k) => !fields.has(k))
  )
    return false;
  const {
    day,
    enemy_stances: enemy,
    solves,
    done,
    full,
    reward,
    matches,
    retryable,
    history,
  } = view;
  const date = Date.parse(day);
  if (
    !five(enemy, isElement) ||
    new Set(enemy).size !== 5 ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean')
  )
    return false;

  const elapsed = previous
    ? (date - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      enemy.join() !== previous.enemy_stances.join() ||
      (previous.done && !done) ||
      (!done && !!history !== !!previous.history) ||
      solves !== previous.solves + Number(done && !previous.done)
    )
      return false;
  } else if (previous) {
    const gained = solves - previous.solves;
    if (
      elapsed < 0 ||
      gained < Number(done) ||
      gained > elapsed - Number(previous.done) + Number(done)
    )
      return false;
  }
  if (picks !== undefined) {
    if (
      elapsed !== 0 ||
      full ||
      !five(picks, isElement) ||
      !five(
        matches,
        (match, i) => match === (STANCE_TARGETS[picks[i]] === enemy[i]),
      ) ||
      done !== matches.every(Boolean) ||
      (!done && retryable !== true)
    )
      return false;
  } else if (!done && (matches !== undefined || retryable !== undefined)) {
    return false;
  }
  if (done) {
    return (
      !full &&
      solves > 0 &&
      history === undefined &&
      retryable === undefined &&
      five(matches, (v) => v === true) &&
      sealRecord(reward) &&
      reward.exp === 10 &&
      Object.keys(reward).length === 1
    );
  }
  if (reward !== undefined) return false;
  if (history === undefined) {
    return (
      !previous ||
      elapsed === 0 ||
      solves - previous.solves <= elapsed - 1 - Number(previous.done)
    );
  }
  return (
    sealRecord(history) &&
    history.done === true &&
    history.solves === solves &&
    validSwordStanceView(
      history,
      elapsed === 0 ? previous.history : previous,
    ) &&
    date - Date.parse(history.day) === 86400000
  );
}

export function swordStanceRequest(day, picks) {
  picks = sealSnapshot(picks);
  if (!validSealDay(day) || !five(picks, isElement)) return null;
  return Object.freeze({
    request_id: `sword:${day}:${picks.join('')}`,
    expected_day: day,
    picks,
  });
}

export const swordStancePuzzle = {
  slug: 'sword-stance',
  submitPath: '/solve',
  result: 'sword_stance_result',
  request: swordStanceRequest,
  validate: validSwordStanceView,
  validateSubmission: validSwordStanceView,
};
