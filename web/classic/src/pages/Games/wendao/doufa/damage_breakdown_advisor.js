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

import { practiceDamageShares } from './practice_history';

const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

// hitFoe 记入整次伤害，但结算没有每次命中前的气血。每击至少消耗 1 点
// 气血，且只有致命一击可能溢出，所以取两个上限中较小的一个。
function overkillLimit(sources, total, hits, kills, maxHit) {
  if (
    !isCount(hits) ||
    !isCount(kills) ||
    !isCount(maxHit) ||
    hits < 1 ||
    hits > total ||
    kills > hits ||
    maxHit < 1 ||
    maxHit - 1 > total - hits ||
    !sources.some(({ damage }) => damage >= maxHit)
  ) {
    return null;
  }
  // 每次命中只属于一个来源，各来源所需的最少命中次数不能合并取整。
  const minHits = sources.reduce(
    (sum, { damage }) => sum + Math.ceil(damage / maxHit),
    0,
  );
  if (hits < minHits) return null;
  const excess = total - hits;
  if (maxHit === 1 || kills === 0) return 0;
  if (kills > Math.floor(excess / (maxHit - 1))) return excess;
  return kills * (maxHit - 1);
}

export function deriveDamageBreakdownAdvisor(snapshot) {
  const invalid = { status: 'invalid' };
  if (!snapshot || typeof snapshot !== 'object') return invalid;

  // 只提取所需标量，每个字段至多读一次，不遍历或修改原始快照。
  let weaponDmg, skillDmg, beastDmg, dealt, hits, kills, maxHit, skillKind;
  try {
    if (Array.isArray(snapshot)) return invalid;
    const read = (key) =>
      Object.hasOwn(snapshot, key) ? snapshot[key] : undefined;
    weaponDmg = read('weaponDmg');
    skillDmg = read('skillDmg');
    beastDmg = read('beastDmg');
    dealt = read('dealt');
    hits = read('hits');
    kills = read('kills');
    maxHit = read('maxHit');
    skillKind = read('skillKind');
  } catch {
    return invalid;
  }
  if (![weaponDmg, skillDmg, beastDmg].every(isCount)) return invalid;
  const total = weaponDmg + skillDmg + beastDmg;
  if (!isCount(total) || (dealt !== undefined && dealt !== total)) {
    return invalid;
  }
  if (total === 0) return { status: 'empty' };

  const { weaponPct, skillPct, beastPct } = practiceDamageShares(
    weaponDmg,
    skillDmg,
    beastDmg,
  );
  const sources = [
    { id: 'weapon', damage: weaponDmg, pct: weaponPct },
    { id: 'skill', damage: skillDmg, pct: skillPct },
    { id: 'beast', damage: beastDmg, pct: beastPct },
  ];
  // 以实际伤害判定并列，避免整数占比的舍入残差改变排名。
  const peak = Math.max(weaponDmg, skillDmg, beastDmg);
  const leaders = sources.filter((source) => source.damage === peak);
  // 护体法术、未出战或只提供治疗与护盾的灵兽，不按零伤判作短板。
  const attackers = sources.filter((source) => {
    if (source.damage > 0) return true;
    if (source.id === 'beast') return false;
    return source.id !== 'skill' || skillKind !== 'lotus_ward';
  });
  return {
    status: 'ready',
    total,
    sources,
    leaders,
    singleSource: peak === total,
    weak: attackers.filter((source) => source.damage < peak / 2),
    overkillLimit: overkillLimit(sources, total, hits, kills, maxHit),
  };
}
