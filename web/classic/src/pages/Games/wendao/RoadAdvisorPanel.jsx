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

import React, { useCallback, useId, useMemo, useState } from 'react';
import { ChevronDown, Flag, Milestone } from 'lucide-react';
import { lazyAdvisorReport } from './advisor_report';
import { useTranslation } from 'react-i18next';
import { deriveRoadAdvisor } from './road_advisor';
import './road_advisor.css';

function RoadReport({ report, t, language }) {
  if (report.status === 'unavailable') {
    return (
      <p className='rd-muted'>{t('games.wendao.roadAdvisor.unavailable')}</p>
    );
  }
  const format = new Intl.NumberFormat(language).format;
  const { nextMilestone } = report;
  return (
    <>
      <div className='rd-progress'>
        <strong>
          {t('games.wendao.roadAdvisor.progress', {
            claimed: report.claimed,
            pending: report.pending,
            locked: report.locked,
          })}
        </strong>
        <progress
          value={Math.min(report.points, report.maxPoints)}
          max={report.maxPoints}
          aria-label={t('问道路引进度')}
        />
        <span className='rd-points'>
          {t('games.wendao.roadAdvisor.points', {
            points: format(report.points),
            max: format(report.maxPoints),
          })}
        </span>
      </div>

      {nextMilestone ? (
        <div className='rd-milestone'>
          <Milestone size={16} aria-hidden />
          <div>
            <strong>
              {nextMilestone.unlocked
                ? t('games.wendao.roadAdvisor.milestoneReady', {
                    tier: nextMilestone.number,
                  })
                : t('games.wendao.roadAdvisor.nextMilestone', {
                    tier: nextMilestone.number,
                    gap: format(report.distanceToNext),
                  })}
            </strong>
            <span>
              {t('games.wendao.roadAdvisor.milestonePoints', {
                points: format(nextMilestone.points),
              })}
            </span>
          </div>
        </div>
      ) : report.complete ? (
        <p className='rd-muted'>{t('games.wendao.roadAdvisor.allDone')}</p>
      ) : null}

      {report.order.length > 0 && (
        <div className='rd-order'>
          <strong>{t('games.wendao.roadAdvisor.order')}</strong>
          <ol>
            {report.order.map((node) => (
              <li
                key={node.id}
                className={node.unlocked ? 'is-pending' : 'is-locked'}
              >
                <span>
                  {t('games.wendao.roadAdvisor.tier', { tier: node.number })}
                </span>
                <span>
                  {node.unlocked
                    ? t('games.wendao.roadAdvisor.claim')
                    : t('games.wendao.roadAdvisor.locked')}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

const RoadAdvisorPanel = React.memo(function RoadAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const toggle = useCallback(() => setExpanded((open) => !open), []);
  const getReport = useMemo(
    () => lazyAdvisorReport(deriveRoadAdvisor, view),
    [view],
  );
  const report = expanded ? getReport() : null;
  return (
    <section
      className='rd-road-advisor'
      data-testid='road-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        data-testid='road-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={toggle}
      >
        <Flag size={19} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.roadAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div className='rd-road-report' data-testid='road-advisor-report'>
            <RoadReport
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          </div>
        )}
      </div>
    </section>
  );
});

export default RoadAdvisorPanel;
