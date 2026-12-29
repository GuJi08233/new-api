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

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { BEAST_KINDS as KIND_ORDER } from './beast_advisor';
import BeastBondsAdvisorPanel from './BeastBondsAdvisorPanel';
import { readBeastBondsSnapshot } from './beast_bonds_advisor';
import './beast_bonds.css';

const legacyNames = {
  element_trio: '五行聚灵',
  element_full: '五行圆满',
  fox_aura: '九尾灵韵',
  awakened_echo: '觉醒回响',
  heart_companions: '同心相伴',
};

const litKindsForBond = (bondId, beasts) => {
  const lit = new Set();
  for (const beast of beasts) {
    if (!beast || beast.hatch) continue;
    if (
      (bondId === 'sacred_chorus' && beast.stage >= 1) ||
      (bondId === 'awakened_echo' && beast.awaken >= 1) ||
      (bondId === 'heart_companions' && beast.bond >= 80) ||
      !['sacred_chorus', 'awakened_echo', 'heart_companions'].includes(bondId)
    ) {
      lit.add(beast.kind);
    }
  }
  return lit;
};

const bondName = (t, id) =>
  id === 'sage_chorus'
    ? t('圣兽齐鸣')
    : t(`wendao.beastBonds.bond.${id}.name`, {
        defaultValue: Object.hasOwn(legacyNames, id) ? legacyNames[id] : id,
      });

const bondCondition = (t, { id, unlocked }) => {
  if (id === 'sage_chorus') return t('games.wendao.beastBondsAdvisor.sacred');
  if (unlocked === undefined && id === 'element_trio')
    return t('games.wendao.beastSynergyAdvisor.anyThree');
  return t(`wendao.beastBonds.bond.${id}.condition`, { defaultValue: '' });
};

const bonusText = (t, bonus) => {
  const parts = [];
  if (bonus && Object.hasOwn(bonus, 'cultivate_pct') && bonus.cultivate_pct) {
    parts.push(
      t('wendao.beastBonds.bonusCultivate', {
        defaultValue: '闭关修为 +{{n}}%',
        n: bonus.cultivate_pct,
      }),
    );
  }
  if (bonus && Object.hasOwn(bonus, 'travel_pct') && bonus.travel_pct) {
    parts.push(
      t('wendao.beastBonds.bonusTravel', {
        defaultValue: '游历收益 +{{n}}%',
        n: bonus.travel_pct,
      }),
    );
  }
  if (bonus && Object.hasOwn(bonus, 'feed_exp_pct') && bonus.feed_exp_pct) {
    parts.push(
      t('wendao.beastBonds.bonusFeed', {
        defaultValue: '喂养经验 +{{n}}%',
        n: bonus.feed_exp_pct,
      }),
    );
  }
  return parts.join(' · ');
};

const BeastBondsPanel = React.memo(function BeastBondsPanel({
  hero,
  info,
  kinds,
  stages,
}) {
  const { t } = useTranslation();
  const snapshot = useMemo(
    () => readBeastBondsSnapshot(hero, info),
    [hero, info],
  );
  const { data, beasts: currentBeasts } = snapshot;
  const bonds = data.bonds;
  const active = bonds.filter((bond) => bond.unlocked ?? bond.active).length;
  const total = data.total_count || KIND_ORDER.length;
  const owned = data.current_owned_count;
  const summary = data.summary;

  return (
    <section className='beast-bonds-panel' data-testid='beast-dex-panel'>
      <div className='beast-bonds-summary-bar'>
        <div>
          <h5 className='cv-title'>
            {t('wendao.beastBonds.title', { defaultValue: '万灵图鉴与羁绊' })}
          </h5>
          <span className='beast-bonds-count na-tabular-nums'>
            {t('wendao.beastBonds.codex', {
              defaultValue:
                '图鉴 {{have}} / {{total}} · 羁绊 {{active}} / {{bonds}}',
              have: owned,
              total,
              active,
              bonds: bonds.length,
            })}
          </span>
        </div>
        <span className='beast-bonds-bonus'>
          {bonusText(t, summary) ||
            t('wendao.beastBonds.noBonus', {
              defaultValue: '尚未激活洞府加成',
            })}
        </span>
      </div>
      <p className='cv-room-desc'>
        {bonds.some((bond) => bond.unlocked === undefined)
          ? t('games.wendao.beastBondsAdvisor.scope')
          : t('wendao.beastBonds.subtitle', {
              defaultValue:
                '羁绊由当前已孵化灵兽实时派生，放生后会重新计算。加成只作用于洞府修行，不进入九幽秘境。',
            })}
      </p>
      <details className='beast-bonds-details'>
        <summary>
          {t('wendao.beastBonds.expand', { defaultValue: '展开羁绊画卷' })}
        </summary>
        <div className='beast-bonds-codex'>
          {KIND_ORDER.map((kind) => {
            const tier = data.dex[kind] || 0;
            const kindInfo = kinds?.[kind];
            const stage =
              tier > 0
                ? stages?.[Math.min(tier - 1, (stages?.length || 1) - 1)]
                : t('wendao.beastBonds.unrecorded', { defaultValue: '未收录' });
            return (
              <div
                key={kind}
                className={`beast-bonds-kind${tier > 0 ? ' is-owned' : ''}`}
                data-testid={`beast-dex-${kind}`}
              >
                <div className='beast-bonds-kind-head'>
                  <strong>{kindInfo?.name || kind}</strong>
                  {kindInfo?.element >= 0 ? (
                    <span className='beast-bonds-element' aria-hidden>
                      {kindInfo.element + 1}
                    </span>
                  ) : null}
                </div>
                <span>{stage}</span>
              </div>
            );
          })}
        </div>
        <div className='beast-bonds-grid'>
          {bonds.map((bond) => {
            const unlocked = bond.unlocked ?? bond.active;
            const requiredKinds = bond.required_kinds || [];
            const condition = bondCondition(t, bond);
            const litKinds = litKindsForBond(bond.id, currentBeasts);
            return (
              <article
                key={bond.id}
                className={`beast-bond-card${unlocked ? ' is-unlocked' : ' is-locked'}`}
                data-testid={`beast-bond-${bond.id}`}
              >
                <div className='beast-bond-card-head'>
                  <strong>{bondName(t, bond.id)}</strong>
                  <span className='beast-bond-state na-tabular-nums'>
                    {unlocked
                      ? t('wendao.beastBonds.unlocked', {
                          defaultValue: '已激活',
                        })
                      : t('wendao.beastBonds.progress', {
                          defaultValue: '未激活 {{have}} / {{need}}',
                          have: bond.progress || 0,
                          need: bond.target || 1,
                        })}
                  </span>
                </div>
                <p className='beast-bond-condition'>
                  {condition || bond.summary || ''}
                </p>
                <div className='beast-bond-required'>
                  {requiredKinds.map((kind) => (
                    <span
                      key={kind}
                      className={`beast-bond-kind-dot${litKinds.has(kind) ? ' is-lit' : ''}`}
                    >
                      {kinds?.[kind]?.name || kind}
                    </span>
                  ))}
                </div>
                <span className='beast-bond-bonus'>
                  {bonusText(t, bond.bonus)}
                </span>
              </article>
            );
          })}
        </div>
      </details>
      <BeastBondsAdvisorPanel snapshot={snapshot} />
    </section>
  );
});

export default BeastBondsPanel;
