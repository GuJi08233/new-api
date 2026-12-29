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

import React, {
  useContext,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { ChevronDown, PawPrint } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLeft } from '../../sect/format';
import { WendaoClockContext, WendaoPanelContext } from '../context';
import {
  beastPatrolTime,
  deriveBeastPatrolAdvisor,
  nextBeastPatrolAdvisorBoundary,
  readBeastPatrolView,
} from './beast_patrol_advisor';
import './beast_patrol_advisor.css';

function siteName(t, site) {
  return t(`wendao.beastPatrol.site.${site}`, { defaultValue: site });
}

function rewardText(t, reward) {
  if (!reward) return t('games.wendao.beastPatrolAdvisor.rewardUnavailable');
  return t('games.wendao.beastPatrolAdvisor.reward', reward);
}

const noop = () => {};

function statusText(t, status) {
  switch (status) {
    case 'ready':
      return t('games.wendao.beastPatrolAdvisor.ready');
    case 'patrolling':
    case 'running':
      return t('games.wendao.beastPatrolAdvisor.running');
    case 'claimable':
      return t('games.wendao.beastPatrolAdvisor.claimable');
    case 'idle':
      return t('games.wendao.beastPatrolAdvisor.idle');
    case 'full':
      return t('games.wendao.beastPatrolAdvisor.full');
    case 'expired':
      return t('games.wendao.beastPatrolAdvisor.expired');
    default:
      return t('games.wendao.beastPatrolAdvisor.empty');
  }
}

function emptyHint(report, t) {
  if (report.slots.remaining === 0)
    return t('games.wendao.beastPatrolAdvisor.fullHint');
  if (report.daily.expired)
    return t('games.wendao.beastPatrolAdvisor.expiredHint');
  if (report.idleBeasts.length === 0)
    return t('games.wendao.beastPatrolAdvisor.noIdle');
  return t('games.wendao.beastPatrolAdvisor.noRecommendation');
}

function PatrolRow({ row, t }) {
  const name = siteName(t, row.site);
  return (
    <li
      className='wd-bpa-row'
      data-testid={`beast-patrol-advisor-row-${row.id}`}
    >
      <div className='wd-bpa-line'>
        <strong>{name}</strong>
        <span className={`wd-bpa-state is-${row.status}`}>
          {statusText(t, row.status)}
        </span>
      </div>
      <p className='wd-bpa-muted'>
        {row.ready
          ? t('games.wendao.beastPatrolAdvisor.readyNow')
          : t('games.wendao.beastPatrolAdvisor.remaining', {
              time: formatLeft(row.remaining, t),
            })}
        {' · '}
        {t('games.wendao.beastPatrolAdvisor.bonus', { n: row.bonus_pct })}
      </p>
      <p>{rewardText(t, row.reward)}</p>
    </li>
  );
}

const Report = React.memo(function Report({ report, t }) {
  if (!report.hasSnapshot) {
    return (
      <p className='wd-bpa-muted'>
        {t('games.wendao.beastPatrolAdvisor.unavailable')}
      </p>
    );
  }
  const recommendation = report.recommendation;
  const daily = report.daily;
  return (
    <div className='wd-bpa-report' data-testid='beast-patrol-advisor-report'>
      <section className='wd-bpa-summary' aria-live='polite'>
        <strong>{statusText(t, report.state)}</strong>
        <span>
          {t('games.wendao.beastPatrolAdvisor.slots', {
            used: report.slots.used,
            max:
              report.slots.max == null
                ? t('games.wendao.beastPatrolAdvisor.unknownValue')
                : report.slots.max,
          })}
        </span>
        <span>
          {daily.known && !daily.expired
            ? t('games.wendao.beastPatrolAdvisor.daily', {
                n: daily.remaining,
              })
            : daily.expired
              ? t('games.wendao.beastPatrolAdvisor.dailyExpired')
              : t('games.wendao.beastPatrolAdvisor.dailyUnknown')}
        </span>
        {report.claimable > 0 && (
          <span>
            {t('games.wendao.beastPatrolAdvisor.claimableCount', {
              n: report.claimable,
            })}
          </span>
        )}
      </section>

      {report.patrols.length > 0 ? (
        <section className='wd-bpa-section'>
          <h4>{t('games.wendao.beastPatrolAdvisor.active')}</h4>
          <ul className='wd-bpa-list'>
            {report.patrols.map((row) => (
              <PatrolRow key={row.id} row={row} t={t} />
            ))}
          </ul>
        </section>
      ) : (
        <p className='wd-bpa-muted'>
          {t('games.wendao.beastPatrolAdvisor.noPatrols')}
        </p>
      )}

      {recommendation ? (
        <section className='wd-bpa-recommendation is-ready'>
          <strong>{t('games.wendao.beastPatrolAdvisor.recommendation')}</strong>
          <p>
            {t('games.wendao.beastPatrolAdvisor.dispatch', {
              beast:
                recommendation.beast_name ||
                t('wendao.beastPatrol.unnamedBeast', {
                  id: recommendation.beast_id,
                }),
              site: siteName(t, recommendation.site),
            })}
          </p>
          <p>
            {t('games.wendao.beastPatrolAdvisor.duration', {
              time: formatLeft(recommendation.duration, t),
            })}
            {' · '}
            {t('games.wendao.beastPatrolAdvisor.bonus', {
              n: recommendation.bonus_pct,
            })}
            {' · '}
            {rewardText(t, recommendation.reward)}
          </p>
        </section>
      ) : (
        <p className='wd-bpa-muted'>{emptyHint(report, t)}</p>
      )}
    </div>
  );
});

const BeastPatrolAdvisorPanel = React.memo(function BeastPatrolAdvisorPanel({
  hero,
  info,
  controls,
  now,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const clock = useContext(WendaoClockContext);
  const { isActive = true } = useContext(WendaoPanelContext);
  const getView = useMemo(() => {
    let view;
    return () => {
      if (view === undefined)
        view = readBeastPatrolView({ hero, info }, controls);
      return view;
    };
  }, [hero, info, controls]);
  const view = expanded ? getView() : null;
  const currentTime = () =>
    beastPatrolTime(view.now, now ?? clock?.getSnapshot());
  const getBoundary = () =>
    view ? nextBeastPatrolAdvisorBoundary(view, currentTime()) : null;
  const boundary = useSyncExternalStore(
    expanded && isActive && clock && now == null ? clock.subscribe : noop,
    getBoundary,
    getBoundary,
  );
  // The displayed time is a snapshot. Only recompute on a new view or
  // when the next deadline changes, including after a suspended tab resumes.
  const report = useMemo(
    () => (view ? deriveBeastPatrolAdvisor(view, currentTime()) : null),
    [view, boundary],
  );
  return (
    <section
      className='wd-bpa-panel'
      data-testid='beast-patrol-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        className='wd-bpa-toggle'
        data-testid='beast-patrol-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <PawPrint size={17} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.beastPatrolAdvisor.title')}
        </strong>
        <span className='wd-bpa-toggle-subtitle'>
          {t('games.wendao.beastPatrolAdvisor.subtitle')}
        </span>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <Report report={report} t={t} />}
      </div>
    </section>
  );
});

export default BeastPatrolAdvisorPanel;
