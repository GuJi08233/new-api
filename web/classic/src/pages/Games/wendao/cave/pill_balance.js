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

import { dailyPuzzleSnapshot, isPuzzleRecord } from '../world/qi_slide';

export const pills = [0, 1, 2, 3, 4, 5, 6, 7, 8];

const isPill = (n) =>
  Number.isInteger(n) && !Object.is(n, -0) && n >= 0 && n < 9;
const samePan = (a, b) =>
  a.length === b.length && a.every((n) => b.includes(n));

export function canWeigh(placement, probes) {
  placement = dailyPuzzleSnapshot(placement);
  if (!isPuzzleRecord(placement)) return false;
  const { left, right } = placement;
  probes = dailyPuzzleSnapshot(probes);
  if (
    !Array.isArray(probes) ||
    probes.length >= 2 ||
    !Array.isArray(left) ||
    !Array.isArray(right) ||
    !left.length ||
    left.length > 4 ||
    left.length !== right.length
  )
    return false;
  const placed = [...left, ...right];
  return (
    placed.every(isPill) &&
    new Set(placed).size === placed.length &&
    !probes.some(
      (p) =>
        !isPuzzleRecord(p) ||
        !Array.isArray(p.left) ||
        !Array.isArray(p.right) ||
        (samePan(left, p.left) && samePan(right, p.right)) ||
        (samePan(left, p.right) && samePan(right, p.left)),
    )
  );
}

// 每次取重盘，平衡时取未上秤的丹，再与之前的候选求交集。
export function pillCandidates(probes) {
  return pills.filter((pill) =>
    probes.every(({ left, right, result }) => {
      const side = left.includes(pill)
        ? 'left'
        : right.includes(pill)
          ? 'right'
          : 'balanced';
      return result === side;
    }),
  );
}

const viewKeys = ['day', 'done', 'full', 'solves', 'probes'];
const reportKeys = [...viewKeys, 'target', 'pick', 'reward'];

function samePlacement(a, b) {
  return a.left.join() === b.left.join() && a.right.join() === b.right.join();
}

export function validPillBalanceView(view, previous) {
  view = dailyPuzzleSnapshot(view);
  if (previous != null) {
    previous = dailyPuzzleSnapshot(previous);
    if (!validPillBalanceView(previous)) return false;
  }
  if (!isPuzzleRecord(view) || typeof view.day !== 'string') return false;
  const { day, done, full, solves, probes, target, pick, reward } = view;
  const date = Date.parse(day);
  const allowed = done ? reportKeys : viewKeys;
  if (
    !Object.keys(view).every((key) => allowed.includes(key)) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < Number(done) ||
    Object.is(solves, -0) ||
    !Array.isArray(probes) ||
    probes.length > 2
  )
    return false;
  for (let i = 0; i < probes.length; i++) {
    const probe = probes[i];
    if (
      !isPuzzleRecord(probe) ||
      Object.keys(probe).length !== 3 ||
      !canWeigh(probe, probes.slice(0, i)) ||
      !['left', 'right', 'balanced'].includes(probe.result)
    )
      return false;
  }
  const candidates = pillCandidates(probes);
  if (!candidates.length) return false;
  if (
    done &&
    (full ||
      !isPill(pick) ||
      !candidates.includes(target) ||
      !isPill(target) ||
      !isPuzzleRecord(reward) ||
      reward.exp !== (pick === target ? 10 : 2) ||
      reward.herb !== (pick === target ? 6 : 1) ||
      Object.keys(reward).length !== 2)
  )
    return false;
  if (!previous) return true;
  if (day !== previous.day) {
    const days = (date - Date.parse(previous.day)) / 86400000;
    const gained = solves - previous.solves;
    return (
      days > 0 &&
      gained >= Number(done) &&
      gained <= days - Number(previous.done) + Number(done)
    );
  }
  return (
    solves === previous.solves + Number(done && !previous.done) &&
    previous.probes.every(
      (p, i) => p.result === probes[i]?.result && samePlacement(p, probes[i]),
    ) &&
    (!previous.done ||
      (done &&
        pick === previous.pick &&
        target === previous.target &&
        probes.length === previous.probes.length))
  );
}

export function pillBalanceRequest(day, move) {
  move = dailyPuzzleSnapshot(move);
  if (!isPuzzleRecord(move)) return null;
  const { pick } = move;
  const fields = Object.keys(move).length;
  if (pick === undefined) {
    if (fields !== 2 || !canWeigh(move, [])) return null;
  } else if (fields !== 1 || !isPill(pick)) return null;
  const step =
    pick === undefined
      ? 'probe:' + move.left.join('') + ':' + move.right.join('')
      : 'settle:' + pick;
  return {
    expected_day: day,
    request_id: 'pill-balance:' + day + ':' + step,
    ...move,
  };
}

export const pillBalancePuzzle = {
  slug: 'pill-balance',
  result: 'pill_balance_result',
  isProbe: (move) => !Object.hasOwn(move, 'pick'),
  request: pillBalanceRequest,
  validate: validPillBalanceView,
  // 读回时另一标签页可能已经称过第二次。只在新增的公开记录中核对原操作。
  hasProbe(next, start, move) {
    return next.probes
      .slice(start.probes.length)
      .some((probe) => samePlacement(probe, move));
  },
  validateSubmission(next, start, move) {
    next = dailyPuzzleSnapshot(next);
    start = dailyPuzzleSnapshot(start);
    move = dailyPuzzleSnapshot(move);
    if (
      !isPuzzleRecord(move) ||
      !isPuzzleRecord(start) ||
      start.done ||
      start.full ||
      !validPillBalanceView(next, start) ||
      next.day !== start.day
    )
      return false;
    if (move.pick !== undefined) return next.done && next.pick === move.pick;
    return (
      canWeigh(move, start.probes) &&
      !next.done &&
      next.probes.length === start.probes.length + 1 &&
      samePlacement(next.probes.at(-1), move)
    );
  },
};
