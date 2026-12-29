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
import { ChevronDown, ListOrdered } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLeft } from '../sect/format';
import { getResourceNames } from '../sect/text';
import {
  deriveDailyPlannerAdvisor,
  plannerField,
} from './daily_planner_advisor';
import './daily_planner_advisor.css';

function PlannerReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.dailyPlannerAdvisor.invalid')}</p>;
  const { daily, weekly, order, ready, unknown } = report;
  const headings = {
    expiring: t('games.wendao.dailyPlannerAdvisor.expiring'),
    claimable: t('games.wendao.dailyPlannerAdvisor.claimable'),
    daily: t('games.wendao.dailyPlannerAdvisor.daily'),
    optional: t('games.wendao.dailyPlannerAdvisor.optional'),
  };
  const resources = {
    ...getResourceNames(t),
    qi: t('聚气丹'),
    exp: t('games.wendao.travelAdvisor.exp'),
  };
  const groups = Object.entries(order).filter(([, items]) => items.length);
  return (
    <>
      <div className='wd-dpa-summary'>
        {[daily, weekly].map((summary, index) => (
          <span key={index}>
            <strong>
              {index
                ? t('wendao.dailyPlanner.week')
                : t('wendao.dailyPlanner.today')}
            </strong>{' '}
            {summary.total
              ? t('games.wendao.dailyPlannerAdvisor.progress', summary)
              : '—'}
          </span>
        ))}
      </div>
      {ready > 0 && (
        <strong className='wd-dpa-risk'>
          {t('games.wendao.dailyPlannerAdvisor.reminder', { n: ready })}
        </strong>
      )}
      {unknown > 0 && (
        <p>{t('games.wendao.dailyPlannerAdvisor.unknown', { n: unknown })}</p>
      )}
      {!groups.length && <p>{t('games.wendao.dailyPlannerAdvisor.empty')}</p>}
      {groups.map(([category, items]) => (
        <div key={category} data-priority={category} className='wd-dpa-group'>
          <h3>{headings[category]}</h3>
          <ol>
            {items.map((item) => (
              <li key={item.key}>
                <div className='wd-dpa-row'>
                  <b>{t(`wendao.dailyPlanner.item.${item.key}`)}</b>
                  {item.claimable && (
                    <strong>{t('wendao.dailyPlanner.claimable')}</strong>
                  )}
                  {item.remaining !== undefined && (
                    <span>
                      {t('games.wendao.dailyPlannerAdvisor.attempts', {
                        n: item.remaining,
                      })}
                    </span>
                  )}
                  {item.unclaimed !== undefined && (
                    <span>
                      {t('games.wendao.dailyPlannerAdvisor.chests', {
                        n: item.unclaimed,
                        ready: item.ready,
                      })}
                    </span>
                  )}
                </div>
                {item.rewards?.length > 0 && (
                  <p className='wd-dpa-rewards'>
                    {t('games.wendao.dailyPlannerAdvisor.preview', {
                      gains: item.rewards
                        .map(
                          ([name, amount]) => `${resources[name]} +${amount}`,
                        )
                        .join(' · '),
                    })}
                  </p>
                )}
                {item.period && (
                  <span className='wd-dpa-reset'>
                    {item.left === null
                      ? t('games.wendao.dailyPlannerAdvisor.server')
                      : t('games.wendao.dailyPlannerAdvisor.reset', {
                          time: formatLeft(item.left, t),
                        })}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </>
  );
}

const DailyPlannerAdvisorPanel = React.memo(
  function DailyPlannerAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    // Keep the focused button mounted and discard the old day before deriving.
    const [expandedDay, setExpandedDay] = useState(null);
    const expanded =
      expandedDay !== null &&
      Object.is(expandedDay.key, plannerField(props, 'dayKey') ?? '');
    if (expandedDay !== null && !expanded) setExpandedDay(null);
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined)
          report = deriveDailyPlannerAdvisor(plannerField(props, 'planner'));
        return report;
      };
    }, [props]);

    return (
      <section
        className='wd-daily-planner-advisor'
        data-testid='daily-planner-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='daily-planner-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() =>
            setExpandedDay(
              expanded ? null : { key: plannerField(props, 'dayKey') ?? '' },
            )
          }
        >
          <ListOrdered size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.dailyPlannerAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-dpa-report'
              data-testid='daily-planner-advisor-report'
            >
              <PlannerReport report={getReport()} t={t} />
              <p className='wd-dpa-note'>
                {t('games.wendao.dailyPlannerAdvisor.readOnly')}
              </p>
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default DailyPlannerAdvisorPanel;
