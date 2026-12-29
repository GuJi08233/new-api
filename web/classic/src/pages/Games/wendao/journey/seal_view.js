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

// 可选标记区分缺失与不可读。遇到访问器或失效代理时，调用方可要求重新读盘。
export function sealField(source, key, unreadable) {
  if (!source || typeof source !== 'object') return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (!descriptor) return undefined;
    return Object.hasOwn(descriptor, 'value') ? descriptor.value : unreadable;
  } catch {
    return unreadable;
  }
}

export const isSealUnauthorized = (error) =>
  sealField(sealField(error, 'response'), 'status') === 401;

// 同一次校验中的别名共用一份拷贝。只复用我们自己冻结的对象，
// 不缓存外部引用，下一次读盘仍须重新核对网络数据。
const frozen = new WeakSet();
export function sealSnapshot(source) {
  if (!source || typeof source !== 'object') return null;
  if (frozen.has(source)) return source;
  const copies = new WeakMap();
  // 最多两份含昨日战报的盘面和一份 16 步手顺。最深为 inputs[i].history.clues[r][c]。
  let budget = 256;
  function copy(value, depth) {
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (Number.isFinite(value) && !Object.is(value, -0))
    )
      return value;
    if (typeof value !== 'object' || depth > 4)
      throw Error('Invalid seal field');
    if (frozen.has(value)) return value;
    if (copies.has(value)) {
      const prior = copies.get(value);
      if (!prior) throw Error('Circular seal');
      return prior;
    }
    copies.set(value, null);
    const list = Array.isArray(value);
    const keys = Reflect.ownKeys(value);
    budget -= keys.length;
    if (budget < 0 || keys.length > 17) throw Error('Oversized seal');
    const target = list ? [] : Object.create(null);
    if (list) {
      const length = Object.getOwnPropertyDescriptor(value, 'length');
      if (
        !length ||
        !Object.hasOwn(length, 'value') ||
        length.value !== keys.length - 1
      )
        throw Error('Sparse seal');
    }
    for (let i = 0; i < keys.length - Number(list); i++) {
      const key = list ? String(i) : keys[i];
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (
        typeof key !== 'string' ||
        !field?.enumerable ||
        !Object.hasOwn(field, 'value')
      )
        throw Error('Invalid seal property');
      const child = copy(field.value, depth + 1);
      if (list)
        Object.defineProperty(target, key, { value: child, enumerable: true });
      else target[key] = child;
    }
    Object.freeze(target);
    frozen.add(target);
    copies.set(value, target);
    return target;
  }
  try {
    return copy(source, 0);
  } catch {
    return null;
  }
}

export function sealInputs(view, previous, play) {
  const values = [view, previous ?? null];
  if (play !== undefined) values.push(play);
  return sealSnapshot(values) ?? [];
}

export const sealRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function validSealDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = Date.parse(day);
  return (
    Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === day
  );
}

const fields = new Set([
  'day',
  'initial',
  'par',
  'done',
  'full',
  'solves',
  'milestones',
  'tier',
  'reward',
  'steps',
  'final',
  'history',
]);

// 每日封印的公开战报共用道印、三档实收与跨日连续性校验。
export function validSealView(view, previous, rules) {
  [view, previous] = sealInputs(view, previous);
  if (
    !sealRecord(view) ||
    !validSealDay(view.day) ||
    Object.keys(view).some((key) => !fields.has(key)) ||
    (previous !== null && !validSealView(previous, null, rules))
  )
    return false;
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
    !rules.validInitial(initial, par) ||
    typeof done !== 'boolean' ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every(
      (m, i) =>
        sealRecord(m) &&
        Object.keys(m).length === 2 &&
        m.at === [1, 5, 15][i] &&
        m.lit === solves >= m.at,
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
        !sealRecord(reward) ||
        reward.stone !== previous.reward.stone ||
        reward.ore !== previous.reward.ore ||
        reward.exp !== previous.reward.exp ||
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
      sealRecord(history) &&
      history.done === true &&
      history.solves === solves &&
      validSealView(
        history,
        elapsed === 0 ? previous.history : previous,
        rules,
      ) &&
      start - Date.parse(history.day) === 86400000
    );
  }

  if (
    !rules.validBoard(final) ||
    !sealRecord(reward) ||
    Object.keys(reward).length !== 3
  )
    return false;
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
    (!Object.hasOwn(rules, 'validSteps') || rules.validSteps(initial, steps)) &&
    reward.stone === rank * 12 &&
    (Object.hasOwn(rules, 'validReward')
      ? rules.validReward(reward, rank)
      : reward.ore === rank * 6 &&
        Number.isFinite(reward.exp) &&
        reward.exp >= 0 &&
        reward.exp <= rank * 10)
  );
}
