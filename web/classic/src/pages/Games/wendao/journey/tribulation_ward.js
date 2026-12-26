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

export const wardLimit = 16;
export const sealTargets = [
  [0, 1],
  [1, 2],
  [2, 3],
  [0, 1, 3],
];

export function replayWard(initial, moves) {
  const phases = [...initial];
  for (const seal of moves) {
    for (const gate of sealTargets[seal]) phases[gate] = (phases[gate] + 1) % 4;
  }
  return phases;
}

export function wardTier(phases, steps, par) {
  if (phases.some(Boolean)) return 'steady';
  if (steps <= par) return 'supreme';
  return steps <= par + 4 ? 'refined' : 'steady';
}

const validPhases = (values) =>
  Array.isArray(values) &&
  values.length === 4 &&
  values.every((n) => Number.isInteger(n) && n >= 0 && n < 4);

// 四个相位差决定每枚镇印的次数模 4，实际步数只能在最短距离上加整轮。
function wardDistance(initial, final = [0, 0, 0, 0]) {
  const [east, south, west, north] = initial.map(
    (n, i) => (final[i] - n + 4) % 4,
  );
  const kun = (south - east + 4) % 4;
  const zhen = (west - kun + 4) % 4;
  const xun = (north - zhen + 4) % 4;
  const qian = (east - xun + 4) % 4;
  return qian + kun + zhen + xun;
}

export function validWardView(view, previous) {
  if (typeof view?.day !== 'string') return false;
  const {
    day,
    initial,
    par,
    done,
    full,
    solves,
    milestones,
    tier,
    reward,
    steps,
    final,
    history,
  } = view;
  const start = Date.parse(day);
  if (
    !Number.isFinite(start) ||
    new Date(start).toISOString().slice(0, 10) !== day ||
    !validPhases(initial) ||
    par !== wardDistance(initial) ||
    par < 3 ||
    par > 6 ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every(
      (m, i) => m?.at === [1, 5, 15][i] && m.lit === solves >= m.at,
    )
  )
    return false;

  const elapsed = previous
    ? (start - Date.parse(previous.day)) / 86400000
    : null;
  if (elapsed === 0) {
    if (
      initial.join() !== previous.initial.join() ||
      par !== previous.par ||
      (!done && Boolean(history) !== Boolean(previous.history)) ||
      solves !== previous.solves + Number(done && !previous.done)
    )
      return false;
    if (
      previous.done &&
      (!done ||
        tier !== previous.tier ||
        steps !== previous.steps ||
        reward?.stone !== previous.reward.stone ||
        reward?.ore !== previous.reward.ore ||
        reward?.exp !== previous.reward.exp ||
        !validPhases(final) ||
        final.join() !== previous.final.join())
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
  if (!done) {
    if ([tier, reward, steps, final].some((v) => v !== undefined)) return false;
    // 次日未定阵时服务端必带昨日战报。不能用一份自洽但不同的战报替换已确认的实收。
    const yesterday =
      elapsed === 1 ? previous : elapsed === 0 ? previous.history : null;
    if (history === undefined) {
      return !yesterday?.done && (elapsed !== 1 || solves === previous.solves);
    }
    return (
      history?.done === true &&
      history.solves === solves &&
      validWardView(history, yesterday) &&
      start - Date.parse(history.day) === 86400000
    );
  }

  if (!validPhases(final)) return false;
  const distance = wardDistance(initial, final);
  const rank = ['steady', 'refined', 'supreme'].indexOf(tier) + 1;
  return (
    history === undefined &&
    !full &&
    solves > 0 &&
    Number.isInteger(steps) &&
    steps >= distance &&
    steps <= wardLimit &&
    (steps - distance) % 4 === 0 &&
    tier === wardTier(final, steps, par) &&
    reward?.stone === rank * 12 &&
    reward.ore === rank * 6 &&
    Number.isFinite(reward.exp) &&
    reward.exp >= 0 &&
    reward.exp <= rank * 10
  );
}
