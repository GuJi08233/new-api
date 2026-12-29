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
export const MAX_PRACTICE_RECORDS = 5;

export const appendPracticeRecord = (records, record) =>
  [record, ...(Array.isArray(records) ? records : [])].slice(
    0,
    MAX_PRACTICE_RECORDS,
  );

export const clearPracticeHistory = () => [];

export const selectPracticeBaseline = (records) => {
  const list = Array.isArray(records) ? records : [];
  return (
    list
      .filter((record) => record?.complete)
      .sort((a, b) => (b.dps || 0) - (a.dps || 0))[0]?.id ??
    list[0]?.id ??
    null
  );
};

export const choosePracticeBaseline = (records, id) =>
  (Array.isArray(records) ? records : []).some((record) => record?.id === id)
    ? id
    : selectPracticeBaseline(records);

export const calcPracticeDpsDelta = (dps, baselineDps) => {
  const value = Number(dps);
  const baseline = Number(baselineDps);
  if (!Number.isFinite(value) || !Number.isFinite(baseline) || baseline <= 0) {
    return null;
  }
  return ((value - baseline) / baseline) * 100;
};

// 手选基准只在本靶最近五轮内有效。淘汰后恢复自动择优，不把自动基准锁成手选。
export function practiceHistoryReducer(state, { type, target, record, id }) {
  const current = state[target];
  if (type === 'clear') {
    return { ...state, [target]: { records: clearPracticeHistory() } };
  }
  if (type === 'pin') {
    if (!current?.records.some((item) => item.id === id)) return state;
    return { ...state, [target]: { ...current, pinnedId: id } };
  }
  if (type !== 'append') return state;
  const records = appendPracticeRecord(current?.records, record);
  const pinnedId = current?.pinnedId;
  const keepPin =
    pinnedId != null && records.some((item) => item.id === pinnedId);
  return {
    ...state,
    [target]: { records, pinnedId: keepPin ? pinnedId : null },
  };
}

function roundedDamagePercent(damage, total) {
  // 常规战斗走数值快路径。大数在半个百分点附近可能先被浮点运算进位。
  if (Number.isSafeInteger(total * 200))
    return Math.round((damage * 100) / total);
  const sum = BigInt(total);
  return Number((BigInt(damage) * 200n + sum) / (2n * sum));
}

// 只在展示时换算。舍入两条分界线，避免三段各自四舍五入后合计为 99% 或 101%。
export function practiceDamageShares(weapon = 0, skill = 0, beast = 0) {
  if (
    !Number.isSafeInteger(weapon) ||
    !Number.isSafeInteger(skill) ||
    !Number.isSafeInteger(beast) ||
    weapon < 0 ||
    skill < 0 ||
    beast < 0
  ) {
    return { weaponPct: 0, skillPct: 0, beastPct: 0 };
  }
  const total = weapon + skill + beast;
  if (!Number.isSafeInteger(total) || total === 0) {
    return { weaponPct: 0, skillPct: 0, beastPct: 0 };
  }
  const weaponPct = roundedDamagePercent(weapon, total);
  const throughSkill = roundedDamagePercent(weapon + skill, total);
  return {
    weaponPct,
    skillPct: throughSkill - weaponPct,
    beastPct: 100 - throughSkill,
  };
}
