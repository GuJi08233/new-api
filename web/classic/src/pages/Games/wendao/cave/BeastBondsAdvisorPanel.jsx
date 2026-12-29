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
import { ChevronDown, PawPrint } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveBeastBondsAdvisor, snapshotReader } from './beast_bonds_advisor';
import { formatGearModDelta, getBeastText } from './text';
import './beast_bonds_advisor.css';

function bondName(t, id) {
  return id === 'sage_chorus'
    ? t('圣兽齐鸣')
    : t(`wendao.beastBonds.bond.${id}.name`);
}

function bonusText(t, bonus) {
  return Object.entries(bonus)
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

function goalText(t, { id, candidates, gap }, kinds, permanent) {
  if (candidates.length) {
    const goal = id === 'sage_chorus' ? id : 'collect';
    return t(`wendao.beastSynergy.goal.${goal}`, {
      n: gap,
      kinds: candidates.map((kind) => kinds[kind].name).join(' / '),
    });
  }
  if (permanent && id === 'element_trio')
    return t('games.wendao.beastSynergyAdvisor.anyThree');
  if (id === 'sage_chorus') return t('games.wendao.beastBondsAdvisor.sacred');
  if (['sacred_chorus', 'awakened_echo', 'heart_companions'].includes(id))
    return t(`wendao.beastSynergy.goal.${id}`, { n: gap });
  return t(`wendao.beastBonds.bond.${id}.condition`);
}

function BondGroup({ t, group, kinds, permanent = false }) {
  const { active, oneAway, unstarted, total, priority, blocked } = group;
  return (
    <div className='wd-bba-group'>
      <h6>
        {permanent
          ? t('games.wendao.beastBondsAdvisor.permanent')
          : t('games.wendao.beastBondsAdvisor.cultivation')}
      </h6>
      <p>
        {t('games.wendao.beastBondsAdvisor.summary', {
          active: active.length,
          total: group.count,
          one: oneAway,
          zero: unstarted,
        })}
      </p>
      <div className='wd-bba-total'>
        {active.length ? (
          <>
            <strong>{bonusText(t, total)}</strong>
            <p>{active.map((id) => bondName(t, id)).join(' · ')}</p>
          </>
        ) : (
          t('games.wendao.beastSynergyAdvisor.none')
        )}
      </div>
      {priority.length > 0 && (
        <>
          <strong>{t('games.wendao.beastBondsAdvisor.priority')}</strong>
          <ol>
            {priority.map((row) => (
              <li key={row.id}>
                <div className='wd-bba-goal'>
                  <strong>{bondName(t, row.id)}</strong>
                  <span>
                    {row.progress}/{row.target}
                  </span>
                </div>
                <p>{goalText(t, row, kinds, permanent)}</p>
                <p className='wd-bba-gain'>
                  {t('games.wendao.beastBondsAdvisor.gain', {
                    effects: bonusText(t, row.bonus),
                  })}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
      {blocked && (
        <p className='wd-bba-note'>
          {t('games.wendao.beastBondsAdvisor.limit', {
            name: bondName(t, blocked.id),
            have: blocked.progress,
            need: blocked.target,
            max: blocked.slotLimit,
          })}
        </p>
      )}
    </div>
  );
}

function BondsReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.beastBondsAdvisor.unavailable')}</p>;
  const kinds = getBeastText(t);
  return (
    <>
      <p>{t('games.wendao.beastBondsAdvisor.scope')}</p>
      <div className='wd-bba-columns'>
        {report.permanent && (
          <BondGroup t={t} group={report.permanent} kinds={kinds} permanent />
        )}
        {report.cultivation && (
          <BondGroup t={t} group={report.cultivation} kinds={kinds} />
        )}
      </div>
      <p className='wd-bba-note'>
        {t('games.wendao.beastBondsAdvisor.readOnly')}
      </p>
    </>
  );
}

const BeastBondsAdvisorPanel = React.memo(
  function BeastBondsAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    const [open, setOpen] = useState(false);
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined) {
          const read = snapshotReader();
          const snapshot = read(props, 'snapshot');
          report =
            snapshot === undefined
              ? deriveBeastBondsAdvisor(
                  read(props, 'hero'),
                  read(props, 'info'),
                )
              : deriveBeastBondsAdvisor(undefined, undefined, snapshot);
        }
        return report;
      };
    }, [props]);

    return (
      <section
        className='wd-bba-panel'
        data-testid='beast-bonds-advisor-panel'
        aria-labelledby={id}
      >
        <button
          id={id}
          type='button'
          data-testid='beast-bonds-advisor-toggle'
          aria-expanded={open}
          aria-controls={id + '-report'}
          onClick={() => setOpen((value) => !value)}
        >
          <PawPrint size={17} aria-hidden />
          <strong>{t('games.wendao.beastBondsAdvisor.title')}</strong>
          <ChevronDown size={16} aria-hidden />
        </button>
        <div id={id + '-report'} hidden={!open}>
          {open && (
            <div
              className='wd-bba-report'
              data-testid='beast-bonds-advisor-report'
            >
              <BondsReport t={t} report={getReport()} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default BeastBondsAdvisorPanel;
