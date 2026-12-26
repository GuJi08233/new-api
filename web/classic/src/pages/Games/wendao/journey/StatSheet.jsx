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
import { getRelicText } from '../../dungeon/text';
import { formatAmount } from '../../sect/format';
import { MAX_MERIDIAN_LEVEL, MERIDIAN_IDS } from '../cave/meridian_codex';
import {
  GEAR_MOD_CAPS,
  getEquipElementText,
  getEquipSetNames,
} from '../cave/text';
import { activeModsList } from '../doufa/text';
import StatAdvisorPanel from './StatAdvisorPanel';
import {
  activeStatBeast,
  cultivationStat,
  fightPreview,
  statAdvisorView,
  statAmount,
  statEquipment,
  statParts,
  statTrials,
  MAX_STAT_RELICS,
  SEAL_HP,
  SEAL_DAMAGE,
} from './stat_advisor';
import { getStatPartNames } from './text';

// BeastBondSpecs in beast.go are the permanent combat bonds. The six
// rows in BeastBondsView.bonds describe current cultivation bonuses.
const COMBAT_BONDS = [
  'element_trio',
  'element_full',
  'fox_aura',
  'sage_chorus',
];

const formatModChips = (mods, t) => {
  if (!mods) return [];
  const valid = {};
  for (const [key, cap] of Object.entries(GEAR_MOD_CAPS)) {
    valid[key] = Math.min(cap, statAmount(mods[key]));
  }
  const items = [];
  if (valid.vigor) items.push(t('生命 +{{n}}', { n: valid.vigor }));
  items.push(...activeModsList(valid, t));
  return items;
};

// 属性来源：最大生命、开战力量与护体、闭关速度各由哪些来源加起来。数与来源都来自服务端(hero.sheet、hero.rate)，这里只
// 负责写出来：祭炼标「佩戴」(换下法宝就没有)，丹药的药力标还管几场，没标的都是永久的；超过战斗上限的部分不生效，单独
// 写一句。
const StatSheet = (props) => {
  const view = statAdvisorView(props);
  const {
    sheet,
    relic_bonuses: relicBonuses,
    equip_summary: eq,
    meridian_summary: meridian,
    beast_bonds: beastBond,
  } = view;
  const rate = props.rate ?? props.hero?.rate;
  const hourly = Number.isFinite(rate) ? statAmount(Math.round(rate)) : 0;
  const { t } = useTranslation();
  const relicNames = React.useMemo(() => getRelicText(t), [t]);
  const names = getStatPartNames(t);
  const elementNames = getEquipElementText(t);
  const setNames = getEquipSetNames(t);
  const beastChips = formatModChips(activeStatBeast(view)?.mods, t);
  const equipChips = formatModChips(eq?.total_mods, t);
  const { worn: equippedCount, sets: activeSets } = statEquipment(eq);
  const meridianChips = formatModChips(meridian?.mods, t);
  const maxLevels = MERIDIAN_IDS.length * MAX_MERIDIAN_LEVEL;
  const totalLevels = Math.min(maxLevels, statAmount(meridian?.total_levels));
  if (statAmount(meridian?.beast_pct)) {
    meridianChips.push(t('出战灵兽力道 +{{n}}%', { n: meridian.beast_pct }));
  }
  if (statAmount(meridian?.cultivate_pct)) {
    meridianChips.push(t('自然闭关 +{{n}}%', { n: meridian.cultivate_pct }));
  }
  if (statAmount(meridian?.forge_luck_pct)) {
    meridianChips.push(
      t('锻造高品福缘 +{{n}}%', { n: meridian.forge_luck_pct }),
    );
  }
  const beastBondChips = formatModChips(beastBond?.mods, t);
  const activeBonds = Array.isArray(beastBond?.active_ids)
    ? new Set(
        beastBond.active_ids
          .slice(0, COMBAT_BONDS.length)
          .filter((id) => COMBAT_BONDS.includes(id)),
      ).size
    : 0;
  if (statAmount(beastBond?.power_pct)) {
    beastBondChips.push(t('灵兽灵技威力 +{{n}}%', { n: beastBond.power_pct }));
  }
  const activeRelics = (
    Array.isArray(relicBonuses) ? relicBonuses.slice(0, MAX_STAT_RELICS) : []
  ).filter((item) => {
    if (typeof item?.id !== 'string' || !item.id) return false;
    const modItems = formatModChips(item.mods, t);
    return (
      modItems.length > 0 ||
      statAmount(item.hp) ||
      statAmount(item.block) ||
      statAmount(item.strength)
    );
  });
  const seals = statTrials(view).filter((trial) => trial.seal).length;
  const rows = [
    { key: 'hp', label: t('修行生命') },
    { key: 'strength', label: t('修行力量') },
    { key: 'block', label: t('修行护体') },
  ];
  const pace = {
    base: '—',
    realm: '—',
    array: '—',
    quiet: '—',
    ...Object.fromEntries(
      statParts(sheet, 'rate').map((part) => [part.key, part.n]),
    ),
  };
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
            {t(
              '生命 {{hp}} · 伤害 +{{damage}}% · 护心 {{ward}} 次',
              fightPreview(view),
            )}
          </span>
          <span className='jn-muted'>
            {t(
              '下面是修行来源原值，折算为斗法加成；本场丹符、随行弟子与灵兽另计。',
            )}
          </span>
          <StatAdvisorPanel {...view} />
        </dd>
      </div>
      {rows.map(({ key, label }) => {
        const { parts, buff, row } = cultivationStat(view, key);
        return (
          <div key={row.key} className='jn-sheet-row'>
            <dt>{label}</dt>
            <dd className='jn-sheet-total'>
              {row.value}
              {buff > 0 && (
                <span title={t('games.wendao.statAdvisor.buff')}> +{buff}</span>
              )}
            </dd>
            <dd className='jn-sheet-parts'>
              {parts
                .filter((part) => part.n > 0)
                .map((part) => (
                  <span key={part.key} className='jn-sheet-part'>
                    {names[part.key]} {part.key === 'class' ? '' : '+'}
                    {part.n}
                    {part.key === 'refine' && <em>{t('戴着才有')}</em>}
                    {statAmount(part.left) > 0 && (
                      <em>{t('还管 {{n}} 场', { n: part.left })}</em>
                    )}
                  </span>
                ))}
              {!parts.some((part) => part.n > 0) && (
                <span className='jn-sheet-part'>—</span>
              )}
              {row.overflow > 0 && (
                <span className='jn-sheet-cap'>
                  {t('上限 {{cap}}，多出的 {{n}} 不生效', {
                    cap: row.cap,
                    n: row.overflow,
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
          {t('{{n}}/时', { n: formatAmount(hourly) })}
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
          {statAmount(sheet?.meditation_pct) > 0 && (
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
                {statAmount(eq?.score)
                  ? ` · ${t('评分 {{n}}', { n: eq.score })}`
                  : ''}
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
              hp: seals * SEAL_HP,
              damage: seals * SEAL_DAMAGE,
            })}
          </dd>
        </div>
      )}
      {totalLevels > 0 && (
        <div className='jn-sheet-row' data-testid='stat-sheet-meridian'>
          <dt>{t('奇经八脉')}</dt>
          <dd className='jn-sheet-parts jn-sheet-span'>
            <div className='jn-sheet-bonuses'>
              <span className='jn-sheet-bonus-tag'>
                <Sparkles size={12} aria-hidden />
                {t('已贯通 {{n}} / {{max}} 重', {
                  n: totalLevels,
                  max: maxLevels,
                })}
                {meridianChips.length > 0
                  ? `：${meridianChips.join(' · ')}`
                  : ''}
              </span>
            </div>
          </dd>
        </div>
      )}
      {(activeBonds > 0 || beastBondChips.length > 0) && (
        <div className='jn-sheet-row' data-testid='stat-sheet-beast-bond'>
          <dt>{t('万灵羁绊')}</dt>
          <dd className='jn-sheet-parts jn-sheet-span'>
            <div className='jn-sheet-bonuses'>
              <span className='jn-sheet-bonus-tag'>
                <PawPrint size={12} aria-hidden />
                {t('已激活 {{n}} / {{max}} 项', {
                  n: activeBonds,
                  max: COMBAT_BONDS.length,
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
                const relicName = relicNames[relic.id]?.name || relic.id;
                const parts = formatModChips(relic.mods, t);
                if (statAmount(relic.hp))
                  parts.push(t('修行生命 +{{n}}', { n: relic.hp }));
                if (statAmount(relic.block))
                  parts.push(t('修行护体 +{{n}}', { n: relic.block }));
                if (statAmount(relic.strength))
                  parts.push(t('修行力量 +{{n}}', { n: relic.strength }));
                return (
                  <span key={relic.id} className='jn-sheet-bonus-tag'>
                    <Gem size={12} aria-hidden />
                    {relicName}
                    {statAmount(relic.level) ? `+${relic.level}` : ''}：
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

export default React.memo(StatSheet);
