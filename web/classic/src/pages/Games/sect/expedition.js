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

import { Flame, Snowflake, Sparkles } from 'lucide-react';

// 弟子专属佩印默认配置（服务端 sect.charms 下发后优先取服务端数值）。
export const DEFAULT_CHARMS = [
  {
    id: 1,
    key: 'sword',
    cost: { stone: 300, ore: 120 },
    combat_pct: 15,
  },
  {
    id: 2,
    key: 'armor',
    cost: { stone: 600, ore: 280, herb: 100 },
    combat_pct: 25,
  },
  {
    id: 3,
    key: 'jade',
    cost: { stone: 400, herb: 240, ore: 60 },
    cultivate_pct: 20,
  },
];

export function charmName(charmId, t) {
  switch (charmId) {
    case 1:
    case 'sword':
      return t('青锋剑印');
    case 2:
    case 'armor':
      return t('玄铁甲印');
    case 3:
    case 'jade':
      return t('灵玉符印');
    default:
      return '';
  }
}

export function charmEffectLabel(charmId, t) {
  switch (charmId) {
    case 1:
    case 'sword':
      return t('+15% 战力');
    case 2:
    case 'armor':
      return t('+25% 战力');
    case 3:
    case 'jade':
      return t('+20% 修炼速度');
    default:
      return '';
  }
}

export const SITE_VISUALS = {
  ember_ruin: {
    Icon: Flame,
    tone: 'ember',
    name: '焚天古墟',
    desc: '荒古火脉遗迹，赤炎器魂与朱果秘藏隐于断壁之间。',
  },
  frost_palace: {
    Icon: Snowflake,
    tone: 'frost',
    name: '北冥冰宫',
    desc: '万载玄冰仙殿，霜华阵禁深处蕴藏大量器魂与九叶灵芝。',
  },
  star_isle: {
    Icon: Sparkles,
    tone: 'star',
    name: '归墟星岛',
    desc: '悬于星海之巅的古仙残岛，星辰器魂与七彩莲静待强者采撷。',
  },
};

export function expeditionSiteName(siteKey, t) {
  const meta = SITE_VISUALS[siteKey];
  return meta ? t(meta.name) : siteKey || '';
}

// 佩印与苍穹远征事件语句，供宗门大事记与飘字复用（不改动 parts.jsx）。
export function expeditionEventSentence(ev, text, t) {
  if (!ev) return '';
  const who = ev.who ? text.name(ev.who) : '';
  switch (ev.k) {
    case 'charm':
      return t('赐予{{who}}「{{charm}}」', {
        who,
        charm: charmName(ev.n, t),
      });
    case 'expedition_start':
      return t('开启「{{site}}」苍穹远征（{{n}} 人成行）', {
        site: expeditionSiteName(ev.s, t),
        n: ev.n || 2,
      });
    case 'expedition_step': {
      const stage = ev.n || 1;
      if (ev.s === 'bold_win') {
        return t('第 {{stage}} 重强攻夺宝成功，战利品 ×1.6', { stage });
      }
      if (ev.s === 'bold_fail') {
        return t('第 {{stage}} 重强攻受挫，护宝半数撤离', { stage });
      }
      if (ev.s === 'steady_rough') {
        return t('第 {{stage}} 重遇险避锋，携半数战利品稳妥推进', { stage });
      }
      return t('第 {{stage}} 重稳健探查成功，顺利推进', { stage });
    }
    case 'expedition_essence':
      return t('远征斩获器魂 +{{n}}', { n: ev.n || 0 });
    case 'expedition': {
      const site = expeditionSiteName(ev.s, t);
      if (ev.n === 1) {
        return t('通关「{{site}}」苍穹远征，满载而归！', { site });
      }
      if (ev.n === 2) {
        return t('从「{{site}}」见好就收，安全带回全部战利品', { site });
      }
      return t('在「{{site}}」强攻受挫，携半数战利品撤回宗门', { site });
    }
    default:
      return '';
  }
}
