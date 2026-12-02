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

import React, { createContext, useContext, useMemo } from 'react';
import { Tooltip } from '@douyinfe/semi-ui';
import {
  Coins,
  FlaskConical,
  Gem,
  HeartPulse,
  Package,
  ShieldPlus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  fxText,
  getCardNames,
  getItemText,
  getPotionText,
  getRelicText,
  getStatusNames,
} from './text';

// 整个页面共用一份文案表，组件里直接取。
const TextContext = createContext(null);

export function DungeonTextProvider({ children }) {
  const { t } = useTranslation();
  const text = useMemo(
    () => ({
      cards: getCardNames(t),
      statuses: getStatusNames(t),
      relics: getRelicText(t),
      potions: getPotionText(t),
      items: getItemText(t),
    }),
    [t],
  );
  return <TextContext.Provider value={text}>{children}</TextContext.Provider>;
}

export const useDungeonText = () => useContext(TextContext);

// 商店道具的图标。
export const ITEM_ICONS = {
  elixir: HeartPulse,
  potion_crate: FlaskConical,
  gold_pouch: Coins,
  relic_box: Package,
  ward: ShieldPlus,
};

export function cardName(card, text) {
  return `${text.cards[card.id] || card.id}${card.up ? '+' : ''}`;
}

// 一张牌的牌面：费用、牌名、类型与效果。手牌里计入力量、虚弱后变大或变小的数值整行标出颜色。
export const CardFace = ({
  card,
  onClick,
  selected = false,
  disabled = false,
  dim = false,
  small = false,
  className = '',
  style,
  onMouseEnter,
  onMouseLeave,
  hotkey,
}) => {
  const { t } = useTranslation();
  const text = useDungeonText();
  const typeNames = {
    attack: t('攻伐'),
    skill: t('秘术'),
    power: t('心法'),
    curse: t('心魔'),
  };
  const classes = [
    'dg-card',
    `is-${card.type}`,
    `rarity-${card.rarity}`,
    card.up ? 'is-up' : '',
    selected ? 'is-selected' : '',
    dim ? 'is-dim' : '',
    small ? 'is-small' : '',
    onClick ? 'is-clickable' : '',
    hotkey !== undefined ? 'has-hotkey' : '',
    className,
  ];
  const lines = card.fx.map((fx, index) => (
    <span
      key={index}
      className={fx.b ? (fx.n > fx.b ? 'is-buffed' : 'is-nerfed') : undefined}
    >
      {fxText(fx, t, text.cards, text.statuses)}
    </span>
  ));
  if (card.type === 'power')
    lines.push(<em key='power'>{t('心法：持续整场战斗')}</em>);
  if (card.exhaust) lines.push(<em key='exhaust'>{t('消耗')}</em>);
  if (card.type === 'curse') lines.push(<em key='curse'>{t('无法打出')}</em>);
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      className={classes.join(' ')}
      style={style}
      disabled={onClick ? disabled : undefined}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onFocus={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onBlur={onMouseLeave}
    >
      {card.cost >= 0 && <span className='dg-card-cost'>{card.cost}</span>}
      {hotkey !== undefined && <kbd className='dg-hotkey'>{hotkey}</kbd>}
      <span className='dg-card-name'>{cardName(card, text)}</span>
      <span className='dg-card-type'>{typeNames[card.type]}</span>
      <span className='dg-card-text'>{lines}</span>
    </Tag>
  );
};

// 状态与遗物展示只保留仍被问道页面复用的 RelicChip。
export const RelicChip = ({ id, fresh = false }) => {
  const text = useDungeonText();
  const relic = text.relics[id];
  return (
    <Tooltip content={relic?.desc}>
      <span className={`dg-relic ${fresh ? 'is-fresh' : ''}`}>
        <Gem size={14} />
        {relic?.name || id}
      </span>
    </Tooltip>
  );
};
