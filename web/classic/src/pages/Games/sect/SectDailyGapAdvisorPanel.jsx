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
import { ChevronDown, Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dailyField } from './daily';
import { formatLeft } from './format';
import { getDailyTaskText } from './text';
import { deriveSectDailyGapAdvisor } from './sect_daily_gap_advisor';
import './sect_daily_gap_advisor.css';

function TaskWindow({ row, t }) {
  const timing = row.window;
  if (timing === undefined) return null;
  if (timing === null)
    return <span>{t('games.wendao.sectDailyGapAdvisor.uncertain')}</span>;
  if (Object.hasOwn(timing, 'short'))
    return (
      <span className='sc-gap-risk'>
        {row.key === 'travel'
          ? t('games.wendao.sectDailyGapAdvisor.tooLate')
          : t('games.wendao.sectDailyGapAdvisor.short', { n: timing.short })}
      </span>
    );
  return (
    <span>
      {timing.wait === 0
        ? t('games.wendao.sectDailyGapAdvisor.ready')
        : t('games.wendao.sectDailyGapAdvisor.window', {
            wait: formatLeft(timing.wait, t),
            left: formatLeft(timing.left, t),
          })}
    </span>
  );
}

function GapReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.sectDailyGapAdvisor.invalid')}</p>;
  if (report.safe)
    return <strong>{t('games.wendao.sectDailyGapAdvisor.safe')}</strong>;

  const names = getDailyTaskText(t);
  const { streak, work, claims } = report;
  let warning = t('games.wendao.sectDailyGapAdvisor.unknown');
  if (streak === 0) warning = t('games.wendao.sectDailyGapAdvisor.start');
  if (streak > 0)
    warning = t('games.wendao.sectDailyGapAdvisor.risk', { n: streak });
  return (
    <>
      <div className='sc-gap-summary'>
        <strong>
          {t('games.wendao.sectDailyGapAdvisor.left', {
            time: formatLeft(report.left, t),
          })}
        </strong>
        <span className={streak > 0 ? 'sc-gap-risk' : undefined}>
          {warning}
        </span>
      </div>
      {work.length > 0 && (
        <div>
          <strong>{t('games.wendao.sectDailyGapAdvisor.work')}</strong>
          <ul>
            {work.map((row) => (
              <li key={row.key}>
                {names[row.key](row.missing)}
                {row.newTrip && (
                  <span>{t('games.wendao.sectDailyGapAdvisor.newTrip')}</span>
                )}
                <TaskWindow row={row} t={t} />
              </li>
            ))}
          </ul>
          {report.canSwap && (
            <p>{t('games.wendao.sectDailyGapAdvisor.swap')}</p>
          )}
        </div>
      )}
      {claims.length > 0 && (
        <div>
          <strong>{t('games.wendao.sectDailyGapAdvisor.claims')}</strong>
          <ul>
            {claims.map(({ key, need }) => (
              <li key={key}>{names[key](need)}</li>
            ))}
          </ul>
        </div>
      )}
      <strong>
        {report.chestReady
          ? t('games.wendao.sectDailyGapAdvisor.chestReady')
          : t('games.wendao.sectDailyGapAdvisor.finish')}
      </strong>
      <p className='sc-gap-note'>
        {t('games.wendao.sectDailyGapAdvisor.snapshot')}
      </p>
    </>
  );
}

const SectDailyGapAdvisorPanel = React.memo(
  function SectDailyGapAdvisorPanel(view) {
    const { t } = useTranslation();
    const id = useId();
    const [opening, setOpening] = useState(null);
    const expanded = opening !== null;
    const report = useMemo(
      () => (opening ? deriveSectDailyGapAdvisor(view, opening.at) : null),
      [opening, view],
    );
    if (!view.daily) return null;
    return (
      <section
        className='sc-daily-gap-advisor'
        aria-labelledby={id + '-title'}
        data-testid='sect-daily-gap-advisor-panel'
      >
        <button
          type='button'
          aria-expanded={expanded}
          aria-controls={id}
          data-testid='sect-daily-gap-advisor-toggle'
          onClick={() =>
            setOpening(
              expanded ? null : { at: dailyField(view.clockRef, 'current') },
            )
          }
        >
          <Hourglass size={17} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.sectDailyGapAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='sc-gap-report'
              data-testid='sect-daily-gap-advisor-report'
            >
              <GapReport report={report} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default SectDailyGapAdvisorPanel;
