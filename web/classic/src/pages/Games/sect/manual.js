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

export function schoolLabel(key, t) {
  switch (key) {
    case 'sword':
      return t('剑道秘卷');
    case 'alchemy':
      return t('丹道秘卷');
    case 'body':
      return t('体道秘卷');
    case 'spirit':
      return t('灵道秘卷');
    case 'array':
      return t('阵道秘卷');
    default:
      return key;
  }
}

// 宗门大事记和操作结果通知共用的秘卷文案。
export function manualEventSentence(ev, t) {
  if (!ev) return '';
  if (ev.k === 'manual_author') {
    return t('藏经楼自创镇派{{school}}（1 重）', {
      school: schoolLabel(ev.s, t),
    });
  }
  if (ev.k === 'manual_upgrade') {
    return t('镇派{{school}}研习精进至 {{level}} 重', {
      school: schoolLabel(ev.s, t),
      level: ev.n,
    });
  }
  return '';
}

export function manualEffectText(school, bonus, t) {
  const values = bonus ?? {};
  switch (school) {
    case 'sword':
      return t('games.wendao.sectManualAdvisor.effect.sword', {
        combat: values.combat_pct ?? 0,
      });
    case 'alchemy':
      return t('games.wendao.sectManualAdvisor.effect.alchemy', {
        double: values.double_pill_pct ?? 0,
        quality: values.alchemy_score ?? 0,
      });
    case 'body':
      return t('games.wendao.sectManualAdvisor.effect.body', {
        mission: values.mission_pct ?? 0,
        injury: values.injury_reduce_pct ?? 0,
      });
    case 'spirit':
      return t('games.wendao.sectManualAdvisor.effect.spirit', {
        cultivate: values.cultivate_pct ?? 0,
      });
    case 'array':
      return t('games.wendao.sectManualAdvisor.effect.array', {
        production: values.prod_pct ?? 0,
      });
    default:
      return '';
  }
}
