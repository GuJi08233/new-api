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

import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, Layers } from 'lucide-react';
import { lazyAdvisorReport } from '../advisor_report';
import { useTranslation } from 'react-i18next';
import { formatGearModDelta, getBeastText } from '../cave/text';
import { deriveBeastSynergyAdvisor } from './beast_synergy_advisor';
import './beast_synergy_advisor.css';

function effectText(t, effects) {
  return Object.entries(effects)
    .map(([stat, n]) => {
      switch (stat) {
        case 'power_pct':
          return t('games.wendao.beastSynergyAdvisor.power', { n });
        case 'cultivate_pct':
          return t('wendao.beastBonds.bonusCultivate', { n });
        case 'travel_pct':
          return t('wendao.beastBonds.bonusTravel', { n });
        case 'feed_exp_pct':
          return t('wendao.beastBonds.bonusFeed', { n });
        default:
          return formatGearModDelta(t, stat, n);
      }
    })
    .join(' · ');
}

function BondLine({ row, t, names, combat }) {
  const { id, active, planned, target, missing, goal, candidates, bonus } = row;
  const name =
    id === 'sage_chorus'
      ? t('圣兽齐鸣')
      : t(`wendao.beastBonds.bond.${id}.name`);
  let hint = '';
  if (!active && goal === 'collect' && !candidates.length) {
    if (id !== 'element_trio')
      hint = t(`wendao.beastBonds.bond.${id}.condition`);
  } else if (!active) {
    const key =
      goal === 'collect' && candidates.length === missing ? 'missing' : goal;
    hint = t(`wendao.beastSynergy.goal.${key}`, {
      n: missing,
      kinds: names(candidates),
    });
  }
  return (
    <li data-planned={planned}>
      <div className='df-bsa-label'>
        <strong>{name}</strong>
        <span>
          {active
            ? t('wendao.beastBonds.unlocked')
            : t('wendao.beastBonds.progress', {
                have: target - missing,
                need: target,
              })}
        </span>
      </div>
      <div>{effectText(t, bonus)}</div>
      {id === 'element_trio' && (
        <p>
          {combat
            ? t('games.wendao.beastSynergyAdvisor.anyThree')
            : t('wendao.beastBonds.bond.element_trio.condition')}
        </p>
      )}
      {hint && <p>{hint}</p>}
      {planned && (
        <strong className='df-bsa-gain'>
          {t('games.wendao.beastSynergyAdvisor.inPlan')}
        </strong>
      )}
    </li>
  );
}

function BondGroup({ t, title, group, names, combat = false }) {
  const { active, rows, total, gain } = group;
  return (
    <div className='df-bsa-group'>
      <h5>
        {title} · {active}/{rows.length}
      </h5>
      <p>
        {active
          ? t('games.wendao.beastSynergyAdvisor.total', {
              effects: effectText(t, total),
            })
          : t('games.wendao.beastSynergyAdvisor.none')}
      </p>
      {Object.keys(gain).length > 0 && (
        <p className='df-bsa-gain'>
          {t('games.wendao.beastSynergyAdvisor.gain', {
            effects: effectText(t, gain),
          })}
        </p>
      )}
      <ul>
        {rows.map((row) => (
          <BondLine
            key={row.id}
            row={row}
            t={t}
            names={names}
            combat={combat}
          />
        ))}
      </ul>
    </div>
  );
}

function SynergyReport({ report, t }) {
  if (!report)
    return <p>{t('games.wendao.beastSynergyAdvisor.unavailable')}</p>;

  const kinds = getBeastText(t);
  const names = (ids) => ids.map((id) => kinds[id].name).join(' / ');
  const { plan, combat, cultivation } = report;
  return (
    <>
      <p>{t('games.wendao.beastSynergyAdvisor.scope')}</p>
      {plan && (
        <div className='df-bsa-plan'>
          <strong>
            {plan.slotLimit
              ? t('games.wendao.beastSynergyAdvisor.overLimit', {
                  max: plan.slotLimit,
                  kinds: names(plan.kinds),
                  n: plan.unlocks.length,
                })
              : t('games.wendao.beastSynergyAdvisor.combo', {
                  kinds: names(plan.kinds),
                  n: plan.unlocks.length,
                })}
          </strong>
          {plan.hatching.length > 0 && (
            <p>
              {t('games.wendao.beastSynergyAdvisor.hatching', {
                kinds: names(plan.hatching),
              })}
            </p>
          )}
          {plan.extraSlots > 0 && (
            <p>
              {t('games.wendao.beastSynergyAdvisor.slots', {
                n: plan.extraSlots,
              })}
            </p>
          )}
        </div>
      )}
      <div className='df-bsa-columns'>
        <BondGroup
          t={t}
          title={t('wendao.beastSynergy.combat')}
          group={combat}
          names={names}
          combat
        />
        <BondGroup
          t={t}
          title={t('wendao.beastSynergy.cultivation')}
          group={cultivation}
          names={names}
        />
      </div>
    </>
  );
}

const BeastSynergyAdvisorPanel = React.memo(function BeastSynergyAdvisorPanel({
  hero,
  snapshot,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const getReport = useMemo(
    () => lazyAdvisorReport(deriveBeastSynergyAdvisor, hero, snapshot),
    [hero, snapshot],
  );
  return (
    <section
      className='df-bsa'
      data-testid='beast-synergy-advisor'
      aria-labelledby={id}
    >
      <button
        type='button'
        id={id}
        data-testid='beast-synergy-advisor-toggle'
        aria-expanded={open}
        aria-controls={`${id}-report`}
        onClick={() => setOpen((value) => !value)}
      >
        <Layers size={17} aria-hidden='true' />
        <span>{t('games.wendao.beastSynergyAdvisor.title')}</span>
        <ChevronDown size={16} aria-hidden='true' />
      </button>
      <div id={`${id}-report`} hidden={!open}>
        {open && (
          <div
            className='df-bsa-report'
            data-testid='beast-synergy-advisor-report'
          >
            <SynergyReport report={getReport()} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default BeastSynergyAdvisorPanel;
