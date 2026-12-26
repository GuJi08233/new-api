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

// 每日封印的公开战报共用道印、三档实收与跨日连续性校验。
export function validSealView(view, previous, rules) {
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
    !rules.validInitial(initial, par) ||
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
        !rules.validBoard(final) ||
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
    // 次日未结算时服务端必带昨日战报。不能用一份自洽但不同的战报替换已确认的实收。
    if (history === undefined) {
      if (!previous || elapsed === 0) return true;
      // 跨多日恢复时，无昨日战报意味着昨天也没有增加道印。
      return solves - previous.solves <= elapsed - 1 - Number(previous.done);
    }
    return (
      history?.done === true &&
      history.solves === solves &&
      validSealView(
        history,
        elapsed === 0 ? previous.history : previous,
        rules,
      ) &&
      start - Date.parse(history.day) === 86400000
    );
  }

  if (!rules.validBoard(final)) return false;
  const distance = rules.distance(initial, final);
  const rank = ['steady', 'refined', 'supreme'].indexOf(tier) + 1;
  return (
    history === undefined &&
    !full &&
    solves > 0 &&
    Number.isInteger(steps) &&
    steps >= distance &&
    steps <= rules.limit &&
    (steps - distance) % rules.period === 0 &&
    tier === rules.tier(final, steps, par) &&
    rank > 0 &&
    reward?.stone === rank * 12 &&
    (rules.validReward
      ? rules.validReward(reward, rank)
      : reward.ore === rank * 6 &&
        Number.isFinite(reward.exp) &&
        reward.exp >= 0 &&
        reward.exp <= rank * 10)
  );
}
