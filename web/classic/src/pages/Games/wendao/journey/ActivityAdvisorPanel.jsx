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
import { ChevronDown, Gift } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveActivityAdvisor } from './activity_advisor';
import './activity_advisor.css';

function tierStatus(tier, t) {
  if (tier.claimed) return t('wendao.activityChests.claimed');
  if (tier.blocked) return t('wendao.activityChests.pillFull');
  if (tier.ready) return t('games.wendao.activityAdvisor.ready');
  if (tier.gap === null) return '—';
  if (!tier.gap) return t('games.wendao.activityAdvisor.reached');
  return t('games.wendao.activityAdvisor.gap', { n: tier.gap });
}

function ActivityReport({ report, t }) {
  const { points, maxPoints, earned, sources, tiers, routes, rewards } = report;
  const available = sources.filter((source) => source.left > 0);
  return (
    <div className='jn-aa-report' data-testid='activity-advisor-report'>
      {report.partial && <p>{t('games.wendao.activityAdvisor.partial')}</p>}
      <div className='jn-aa-summary'>
        <strong>
          {t('games.wendao.activityAdvisor.score', {
            points: points ?? '—',
            max: maxPoints,
          })}
        </strong>
        <span>
          {report.allClaimed
            ? t('games.wendao.activityAdvisor.cleared')
            : t('games.wendao.activityAdvisor.readyCount', {
                pending: report.pendingCount,
                n: report.readyCount,
              })}
        </span>
      </div>
      {points === maxPoints && report.readyCount > 0 && (
        <p>{t('games.wendao.activityAdvisor.claimNow')}</p>
      )}
      {earned > maxPoints && (
        <p>
          {t('games.wendao.activityAdvisor.capped', {
            n: earned,
            max: maxPoints,
          })}
        </p>
      )}
      <ul className='jn-aa-tiers'>
        {tiers.map((tier) => (
          <li key={tier.threshold}>
            <span>
              {tier.threshold} ·{' '}
              {t(`wendao.activityChests.tier.${tier.threshold}`)}
            </span>
            <b className={tier.ready ? 'is-ready' : undefined}>
              {tierStatus(tier, t)}
            </b>
          </li>
        ))}
      </ul>
      {routes.length > 0 && (
        <section>
          <h4>{t('games.wendao.activityAdvisor.paths')}</h4>
          <p>{t('games.wendao.activityAdvisor.method')}</p>
          <div className='jn-aa-grid'>
            {routes.map(({ threshold, gap, plan }) => (
              <div className='jn-aa-route' key={threshold}>
                <strong>
                  {threshold === maxPoints
                    ? t('games.wendao.activityAdvisor.full', { gap })
                    : t('games.wendao.activityAdvisor.next', {
                        threshold,
                        gap,
                      })}
                </strong>
                {plan ? (
                  <>
                    <ul>
                      {plan.steps.map(({ key, count }) => (
                        <li key={key}>
                          <span>
                            {t(`wendao.activityChests.source.${key}`)}
                          </span>
                          <b>×{count}</b>
                        </li>
                      ))}
                    </ul>
                    <b>
                      {t('games.wendao.activityAdvisor.gain', {
                        actions: plan.actions,
                        n: plan.gain,
                      })}
                    </b>
                    {plan.gain > report.fullGap && (
                      <p>
                        {t('games.wendao.activityAdvisor.credit', {
                          n: report.fullGap,
                        })}
                      </p>
                    )}
                  </>
                ) : (
                  <p>
                    {t('games.wendao.activityAdvisor.short', {
                      n: gap - report.remaining,
                    })}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {available.length > 0 && (
        <section>
          <h4>
            {t('games.wendao.activityAdvisor.sources', { max: maxPoints })}
          </h4>
          <ul className='jn-aa-grid'>
            {available.map(({ key, each, left, remaining }) => (
              <li key={key}>
                {t(`wendao.activityChests.source.${key}`)}
                <b>
                  {t('games.wendao.activityAdvisor.left', {
                    each,
                    left,
                    remaining,
                  })}
                </b>
              </li>
            ))}
          </ul>
        </section>
      )}
      {Object.keys(rewards).length > 0 && (
        <section className='jn-aa-rewards'>
          <h4>{t('games.wendao.activityAdvisor.rewards')}</h4>
          <ul>
            {Object.entries(rewards).map(([key, n]) => (
              <li key={key}>
                {t(`wendao.activityChests.reward.${key}`, { n })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const ActivityAdvisorPanel = React.memo(function ActivityAdvisorPanel({
  day,
  points,
  max_points,
  tiers,
  sources,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () =>
      expanded
        ? deriveActivityAdvisor({ day, points, max_points, tiers, sources })
        : null,
    [expanded, day, points, max_points, tiers, sources],
  );
  return (
    <section
      className='jn-activity-advisor'
      data-testid='activity-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        data-testid='activity-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Gift size={19} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.activityAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <ActivityReport report={report} t={t} />}
      </div>
    </section>
  );
});

export default ActivityAdvisorPanel;
