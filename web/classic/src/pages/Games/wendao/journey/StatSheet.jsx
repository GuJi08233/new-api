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

import React from 'react';
import { Gem, Hammer, PawPrint, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDungeonText } from '../../dungeon/parts';
import { formatAmount } from '../../sect/parts';
import { getEquipElementText, getEquipSetNames } from '../cave/text';
import { activeModsList } from '../doufa/text';
import { getStatPartNames } from './text';

const formatModChips = (mods, t) => {
  if (!mods) return [];
  const items = [];
  if (mods.vigor) items.push(t('生命 +{{n}}', { n: mods.vigor }));
  items.push(...activeModsList(mods, t));
  return items;
};

// 属性来源：最大生命、开战力量与护体、闭关速度各由哪些来源加起来。数与来源都来自服务端(hero.sheet、hero.rate)，这里只
// 负责写出来：祭炼标「佩戴」(换下法宝就没有)，丹药的药力标还管几场，没标的都是永久的；超过战斗上限的部分不生效，单独
// 写一句。
const StatSheet = ({
  sheet,
  rate,
  hp,
  mods,
  beastMods,
  relicBonuses,
  equipSummary,
  meridianSummary,
  beastBondSummary,
  tribulation,
}) => {
  const { t } = useTranslation();
  const dungeonText = useDungeonText();
  const names = getStatPartNames(t);
  const elementNames = getEquipElementText(t);
  const setNames = getEquipSetNames(t);
  const beastChips = formatModChips(beastMods, t);
  const eq = equipSummary || sheet?.equip || null;
  const equipChips = formatModChips(eq?.total_mods, t);
  const equippedCount = eq?.equipped ? Object.keys(eq.equipped).length : 0;
  const activeSets = eq?.sets || [];
  const meridian = meridianSummary || sheet?.meridian || null;
  const meridianChips = formatModChips(meridian?.mods, t);
  if (meridian?.beast_pct > 0) {
    meridianChips.push(t('出战灵兽力道 +{{n}}%', { n: meridian.beast_pct }));
  }
  if (meridian?.cultivate_pct > 0) {
    meridianChips.push(t('自然闭关 +{{n}}%', { n: meridian.cultivate_pct }));
  }
  if (meridian?.forge_luck_pct > 0) {
    meridianChips.push(
      t('锻造高品福缘 +{{n}}%', { n: meridian.forge_luck_pct }),
    );
  }
  const beastBond = beastBondSummary || sheet?.beast_bond || null;
  const beastBondChips = formatModChips(beastBond?.mods, t);
  if (beastBond?.power_pct > 0) {
    beastBondChips.push(t('灵兽灵技威力 +{{n}}%', { n: beastBond.power_pct }));
  }
  const activeRelics = (relicBonuses || []).filter((item) => {
    const modItems = formatModChips(item.mods, t);
    return (
      modItems.length > 0 || item.hp > 0 || item.block > 0 || item.strength > 0
    );
  });
  const seals = tribulation?.trials.filter((trial) => trial.seal).length || 0;
  const rows = [
    { key: 'hp', label: t('修行生命'), parts: sheet.hp, cap: sheet.hp_cap },
    {
      key: 'strength',
      label: t('修行力量'),
      parts: sheet.strength,
      cap: sheet.strength_cap,
    },
    {
      key: 'block',
      label: t('修行护体'),
      parts: sheet.block,
      cap: sheet.block_cap,
    },
  ];
  const pace = Object.fromEntries(sheet.rate.map((part) => [part.key, part.n]));
  if (pace.meridian_resonance > 0) {
    pace.meridian = (pace.meridian ?? 0) + pace.meridian_resonance;
    meridianChips.push(
      `${t('wendao.meridianResonance.title')} · ${t('wendao.meridianResonance.cultivateBonus', { n: pace.meridian_resonance })}`,
    );
  }
  return (
    <dl className='jn-sheet'>
      <div className='jn-sheet-row'>
        <dt>{t('斗法基础')}</dt>
        <dd className='jn-sheet-parts jn-sheet-span'>
          <span>
            {t('生命 {{hp}} · 伤害 +{{damage}}% · 护心 {{ward}} 次', {
              hp,
              damage: mods.damage || 0,
              ward: mods.ward || 0,
            })}
          </span>
          <span className='jn-muted'>
            {t(
              '下面是修行来源原值，折算为斗法加成；本场丹符、随行弟子与灵兽另计。',
            )}
          </span>
        </dd>
      </div>
      {rows.map((row) => {
        const sum = row.parts.reduce((total, part) => total + part.n, 0);
        return (
          <div key={row.key} className='jn-sheet-row'>
            <dt>{row.label}</dt>
            <dd className='jn-sheet-total'>{Math.min(sum, row.cap)}</dd>
            <dd className='jn-sheet-parts'>
              {row.parts
                .filter((part) => part.n > 0)
                .map((part) => (
                  <span key={part.key} className='jn-sheet-part'>
                    {names[part.key]} {part.key === 'class' ? '' : '+'}
                    {part.n}
                    {part.key === 'refine' && <em>{t('戴着才有')}</em>}
                    {part.left > 0 && (
                      <em>{t('还管 {{n}} 场', { n: part.left })}</em>
                    )}
                  </span>
                ))}
              {sum === 0 && <span className='jn-sheet-part'>—</span>}
              {sum > row.cap && (
                <span className='jn-sheet-cap'>
                  {t('上限 {{cap}}，多出的 {{n}} 不生效', {
                    cap: row.cap,
                    n: sum - row.cap,
                  })}
                </span>
              )}
            </dd>
          </div>
        );
      })}
      <div className='jn-sheet-row'>
        <dt>{t('闭关')}</dt>
        <dd className='jn-sheet-total'>
          {t('{{n}}/时', { n: formatAmount(Math.round(rate)) })}
        </dd>
        <dd className='jn-sheet-parts'>
          <span className='jn-sheet-part'>
            {pace.sect > 0 && pace.meridian > 0
              ? t(
                  '基数 {{base}} × 境界 {{mult}} 倍 × (1 + 聚灵阵 {{array}}% + 静室 {{quiet}}% + 门派 {{sect}}% + 经脉 {{meridian}}%)',
                  {
                    base: pace.base,
                    mult: pace.realm,
                    array: pace.array,
                    quiet: pace.quiet,
                    sect: pace.sect,
                    meridian: pace.meridian,
                  },
                )
              : pace.sect > 0
                ? t(
                    '基数 {{base}} × 境界 {{mult}} 倍 × (1 + 聚灵阵 {{array}}% + 静室 {{quiet}}% + 门派 {{sect}}%)',
                    {
                      base: pace.base,
                      mult: pace.realm,
                      array: pace.array,
                      quiet: pace.quiet,
                      sect: pace.sect,
                    },
                  )
                : pace.meridian > 0
                  ? t(
                      '基数 {{base}} × 境界 {{mult}} 倍 × (1 + 聚灵阵 {{array}}% + 静室 {{quiet}}% + 经脉 {{meridian}}%)',
                      {
                        base: pace.base,
                        mult: pace.realm,
                        array: pace.array,
                        quiet: pace.quiet,
                        meridian: pace.meridian,
                      },
                    )
                  : t(
                      '基数 {{base}} × 境界 {{mult}} 倍 × (1 + 聚灵阵 {{array}}% + 静室 {{quiet}}%)',
                      {
                        base: pace.base,
                        mult: pace.realm,
                        array: pace.array,
                        quiet: pace.quiet,
                      },
                    )}
          </span>
          {sheet.meditation_pct > 0 && (
            <span className='jn-sheet-part'>
              {t('基础闭关公式 × (1 + 灵脉 {{pct}}%)', {
                pct: sheet.meditation_pct,
              })}
            </span>
          )}
        </dd>
      </div>
      {(equippedCount > 0 ||
        equipChips.length > 0 ||
        activeSets.length > 0) && (
        <div className='jn-sheet-row' data-testid='stat-sheet-equip'>
          <dt>{t('本命法器与套装')}</dt>
          <dd className='jn-sheet-parts jn-sheet-span'>
            <div className='jn-sheet-bonuses'>
              <span className='jn-sheet-bonus-tag'>
                <Hammer size={12} aria-hidden />
                {t('已穿戴 {{n}} / 4 件', { n: equippedCount })}
                {eq?.score > 0 ? ` · ${t('评分 {{n}}', { n: eq.score })}` : ''}
                {equipChips.length > 0 ? `：${equipChips.join(' · ')}` : ''}
              </span>
              {activeSets.map((setBonus) => (
                <span
                  key={`${setBonus.element}-${setBonus.pieces}`}
                  className='jn-sheet-bonus-tag'
                >
                  {elementNames[setBonus.element]} ·{' '}
                  {setNames[setBonus.element]}{' '}
                  {t('{{n}}件', { n: setBonus.pieces })}：
                  {formatModChips(setBonus.mods, t).join(' · ')}
                </span>
              ))}
            </div>
          </dd>
        </div>
      )}
      {seals > 0 && (
        <div className='jn-sheet-row'>
          <dt>{t('wendao.tribulation.seals', { n: seals })}</dt>
          <dd className='jn-sheet-parts jn-sheet-span'>
            {t('wendao.tribulation.bonus', {
              hp: seals * tribulation.seal_hp,
              damage: seals * tribulation.seal_damage,
            })}
          </dd>
        </div>
      )}
      {meridian && meridian.total_levels > 0 && (
        <div className='jn-sheet-row' data-testid='stat-sheet-meridian'>
          <dt>{t('奇经八脉')}</dt>
          <dd className='jn-sheet-parts jn-sheet-span'>
            <div className='jn-sheet-bonuses'>
              <span className='jn-sheet-bonus-tag'>
                <Sparkles size={12} aria-hidden />
                {t('已贯通 {{n}} / {{max}} 重', {
                  n: meridian.total_levels,
                  max: meridian.max_levels || 24,
                })}
                {meridianChips.length > 0
                  ? `：${meridianChips.join(' · ')}`
                  : ''}
              </span>
            </div>
          </dd>
        </div>
      )}
      {beastBond &&
        ((beastBond.active_ids?.length || 0) > 0 ||
          beastBondChips.length > 0) && (
          <div className='jn-sheet-row' data-testid='stat-sheet-beast-bond'>
            <dt>{t('万灵羁绊')}</dt>
            <dd className='jn-sheet-parts jn-sheet-span'>
              <div className='jn-sheet-bonuses'>
                <span className='jn-sheet-bonus-tag'>
                  <PawPrint size={12} aria-hidden />
                  {t('已激活 {{n}} / {{max}} 项', {
                    n: beastBond.active_ids?.length || 0,
                    max: beastBond.bonds?.length || 4,
                  })}
                  {beastBondChips.length > 0
                    ? `：${beastBondChips.join(' · ')}`
                    : ''}
                </span>
              </div>
            </dd>
          </div>
        )}
      {(beastChips.length > 0 || activeRelics.length > 0) && (
        <div className='jn-sheet-row'>
          <dt>{t('额外被动')}</dt>
          <dd className='jn-sheet-parts jn-sheet-span'>
            <div className='jn-sheet-bonuses'>
              {beastChips.length > 0 && (
                <span className='jn-sheet-bonus-tag'>
                  <PawPrint size={12} aria-hidden />
                  {t('出战灵兽')}：{beastChips.join(' · ')}
                </span>
              )}
              {activeRelics.map((relic) => {
                const relicName =
                  dungeonText.relics[relic.id]?.name || relic.id;
                const parts = formatModChips(relic.mods, t);
                if (relic.hp > 0)
                  parts.push(t('修行生命 +{{n}}', { n: relic.hp }));
                if (relic.block > 0)
                  parts.push(t('修行护体 +{{n}}', { n: relic.block }));
                if (relic.strength > 0)
                  parts.push(t('修行力量 +{{n}}', { n: relic.strength }));
                return (
                  <span key={relic.id} className='jn-sheet-bonus-tag'>
                    <Gem size={12} aria-hidden />
                    {relicName}
                    {relic.level > 0 ? `+${relic.level}` : ''}：
                    {parts.join(' · ')}
                  </span>
                );
              })}
            </div>
          </dd>
        </div>
      )}
    </dl>
  );
};

export default StatSheet;
