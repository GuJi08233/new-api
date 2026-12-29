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
import {
  ChartLine,
  ChevronDown,
  Minus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { lazyAdvisorReport } from '../advisor_report';
import { useTranslation } from 'react-i18next';
import * as riftHistoryAdvisor from './rift_history_advisor';
import './rift_history_advisor.css';

function reviewTip(t, advice) {
  switch (advice) {
    case 'compare':
      return t('games.wendao.riftHistoryAdvisor.compare');
    case 'guide':
      return t('games.wendao.riftHistoryAdvisor.guide');
    case 'retreat':
      return t('games.wendao.riftHistoryAdvisor.retreat');
    case 'success':
      return t('games.wendao.riftHistoryAdvisor.success');
  }
}

function RiftHistoryReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.riftHistoryAdvisor.empty')}</p>;

  const { total, won, stopped, retreats, commonStop, trend } = report;
  const TrendIcon =
    !trend || trend.recent === trend.previous
      ? Minus
      : trend.recent > trend.previous
        ? TrendingUp
        : TrendingDown;
  return (
    <div data-testid='rift-history-advisor-report'>
      <dl>
        <div>
          <dt>{t('games.wendao.riftHistoryAdvisor.rate')}</dt>
          <dd>{report.rate}%</dd>
        </div>
        <div>
          <dt>{t('games.wendao.riftHistoryAdvisor.bestFloor')}</dt>
          <dd>{report.bestFloor}</dd>
        </div>
        <div>
          <dt>{t('games.wendao.riftHistoryAdvisor.bestRooms')}</dt>
          <dd>{report.bestRooms}</dd>
        </div>
      </dl>
      <p>
        {t('games.wendao.riftHistoryAdvisor.outcomes', {
          total,
          won,
          stopped,
          retreats,
        })}
      </p>
      <p className='wd-rift-history-trend'>
        <TrendIcon size={16} aria-hidden />
        {trend
          ? t('games.wendao.riftHistoryAdvisor.trend', trend)
          : t('games.wendao.riftHistoryAdvisor.pending')}
      </p>
      <p className='wd-rift-history-tip'>
        {commonStop && (
          <strong>
            {t('games.wendao.riftHistoryAdvisor.stop', {
              floor: commonStop.floor,
              n: commonStop.count,
            })}
          </strong>
        )}
        {reviewTip(t, report.advice)}
      </p>
    </div>
  );
}

const RiftHistoryAdvisorPanel = React.memo(function RiftHistoryAdvisorPanel({
  history,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const getReport = useMemo(
    () =>
      lazyAdvisorReport(riftHistoryAdvisor.deriveRiftHistoryAdvisor, history),
    [history],
  );
  return (
    <section
      className='wd-rift-history-advisor'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='rift-history-advisor-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <ChartLine size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.riftHistoryAdvisor.title')}
        </strong>
        <ChevronDown size={16} aria-hidden />
      </button>
      <div id={id} hidden={!open}>
        {open && <RiftHistoryReport report={getReport()} t={t} />}
      </div>
    </section>
  );
});

export default RiftHistoryAdvisorPanel;
