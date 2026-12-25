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

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import './activity_chests.css';

const chestIcon = (
  <svg viewBox='0 0 40 36' width='36' height='33' aria-hidden='true'>
    <g stroke='currentColor' strokeWidth='1.7' strokeLinejoin='round'>
      <path
        fill='var(--box)'
        d='M4 13Q4 4 12 4H28Q36 4 36 13V30L33 33H7L4 30Z'
      />
      <path fill='var(--lid)' d='M3 16V13Q3 4 12 4H28Q37 4 37 13V16Z' />
      <path fill='none' d='M11 5L10 13V32M29 5L30 13V32M4 28H36' />
      <path fill='currentColor' d='M20 11L26 17L20 24L14 17Z' />
      <path stroke='none' fill='var(--box)' d='M20 14L23 17L20 21L17 17Z' />
    </g>
  </svg>
);

function ActivityChestsBar({ view, busy, act }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  if (!view?.day || !view.tiers?.length) return null;

  const { day, points, max_points: max, tiers, sources } = view;
  // 放生灵兽后喂养分可能回落，已经领取的档位不再提示。
  const next = tiers.find((tier) => !tier.claimed && tier.threshold > points);
  const full = tiers.some((tier) => tier.pill_full);
  const claim = (tier) =>
    act('claim_activity_chest', { tier, expected_day: day });
  const title = t('wendao.activityChests.title');

  return (
    <section className='jn-activity' aria-label={title}>
      <div className='jn-activity-head'>
        <strong>{title}</strong>
        <span aria-live='polite'>
          {points} / {max}
        </span>
        <button
          type='button'
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          {t('wendao.activityChests.details')}
          <span aria-hidden='true'>{expanded ? '▴' : '▾'}</span>
        </button>
      </div>
      <div className='jn-activity-track'>
        <div
          className='jn-activity-meter'
          role='progressbar'
          aria-label={title}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={points}
        >
          <div style={{ width: `${(points / max) * 100}%` }} />
        </div>
        {tiers.map(({ tier, threshold, claimed, claimable, pill_full }) => {
          const state = claimed ? 'claimed' : claimable ? 'claim' : 'locked';
          const name = t(`wendao.activityChests.tier.${threshold}`);
          const action = pill_full ? 'pillFull' : state;
          const label = `${threshold} · ${name} · ${t(`wendao.activityChests.${action}`)}`;
          return (
            <button
              key={tier}
              type='button'
              className={`jn-activity-node is-${state}`}
              style={{ left: `${(threshold / max) * 100}%` }}
              aria-label={label}
              title={label}
              disabled={busy || !claimable}
              onClick={() => claim(tier)}
            >
              {chestIcon}
              <b>{threshold}</b>
              {claimed && <span aria-hidden='true'>✓</span>}
            </button>
          );
        })}
      </div>
      <p className='jn-activity-hint'>
        {full
          ? t('wendao.activityChests.pillFull')
          : next
            ? t('wendao.activityChests.next', {
                n: next.threshold - points,
                name: t(`wendao.activityChests.tier.${next.threshold}`),
              })
            : t('wendao.activityChests.complete')}
      </p>
      {expanded && (
        <div className='jn-activity-details'>
          <ul>
            {sources.map(
              ({ key, points, max_points, each }) =>
                max_points > 0 && (
                  <li key={key}>
                    <span>
                      {t(`wendao.activityChests.source.${key}`)}{' '}
                      <em>+{each}</em>
                    </span>
                    <b>
                      {points} / {max_points}
                    </b>
                  </li>
                ),
            )}
          </ul>
          {tiers.map(({ tier, threshold, reward, claimed, claimable }) => (
            <div key={tier} className='jn-activity-reward'>
              <strong>
                {threshold} · {t(`wendao.activityChests.tier.${threshold}`)}
              </strong>
              {claimed && t('wendao.activityChests.claimed')}
              {claimable && (
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => claim(tier)}
                >
                  {t('wendao.activityChests.claim')}
                </button>
              )}
              <span>
                {Object.entries(reward)
                  .map(([key, n]) =>
                    t(`wendao.activityChests.reward.${key}`, { n }),
                  )
                  .join(' · ')}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default React.memo(ActivityChestsBar);
