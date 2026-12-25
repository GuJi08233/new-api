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

import React from 'react';
import { useTranslation } from 'react-i18next';
import './alliance_astrolabe.css';

const RING_RADIUS = 42;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const EMPTY_TIERS = [];

function AllianceAstrolabePanel({
  astrolabe,
  busy = false,
  onInfuse,
  onClaim,
  onRefresh,
}) {
  const { t } = useTranslation();
  if (!astrolabe) return null;

  const tiers = Array.isArray(astrolabe.tiers) ? astrolabe.tiers : EMPTY_TIERS;
  const target = Math.max(Number(astrolabe.target) || 15, 1);
  const points = Math.max(Number(astrolabe.points) || 0, 0);
  const progress = Math.min(points / target, 1);
  const offset = RING_LENGTH * (1 - progress);
  const canInfuse =
    !busy && !astrolabe.infused && Boolean(astrolabe.week && astrolabe.day);
  const infuseLabel = astrolabe.infused
    ? t('wendao.astrolabe.infused')
    : t('wendao.astrolabe.infuse');

  return (
    <section
      className='sc-astrolabe'
      aria-label={t('wendao.astrolabe.title')}
      data-testid='alliance-astrolabe'
    >
      <header className='sc-astrolabe-head'>
        <svg
          className='sc-astrolabe-orbit'
          aria-hidden='true'
          viewBox='0 0 100 100'
          focusable='false'
        >
          <circle
            className='sc-astrolabe-ring-bg'
            cx='50'
            cy='50'
            r={RING_RADIUS}
          />
          <circle
            className='sc-astrolabe-ring-value'
            cx='50'
            cy='50'
            r={RING_RADIUS}
            strokeDasharray={RING_LENGTH}
            strokeDashoffset={offset}
          />
          <path
            className='sc-astrolabe-star'
            d='M50 24l2.3 7.2 7.6.1-6.1 4.5 2.2 7.3-6-4.2-6 4.2 2.2-7.3-6.1-4.5 7.6-.1z'
          />
          <circle className='sc-astrolabe-spark' cx='25' cy='48' r='1.8' />
          <circle className='sc-astrolabe-spark' cx='75' cy='52' r='1.8' />
          <circle className='sc-astrolabe-spark' cx='34' cy='73' r='1.2' />
          <circle className='sc-astrolabe-spark' cx='66' cy='27' r='1.2' />
        </svg>
        <div className='sc-astrolabe-heading'>
          <h4>{t('wendao.astrolabe.title')}</h4>
          <p>{t('wendao.astrolabe.subtitle')}</p>
          <span className='sc-astrolabe-week'>
            {t('wendao.astrolabe.week', { week: astrolabe.week })}
          </span>
        </div>
        {onRefresh && (
          <button
            type='button'
            className='sc-astrolabe-refresh'
            aria-label={t('wendao.astrolabe.refresh')}
            title={t('wendao.astrolabe.refresh')}
            disabled={busy}
            onClick={onRefresh}
          >
            ↻
          </button>
        )}
      </header>

      <div className='sc-astrolabe-summary'>
        <div
          className='sc-astrolabe-progress'
          role='progressbar'
          aria-label={t('wendao.astrolabe.progress')}
          aria-valuemin={0}
          aria-valuemax={target}
          aria-valuenow={Math.min(points, target)}
        >
          <strong>{points}</strong>
          <span>/ {target}</span>
        </div>
        <div className='sc-astrolabe-summary-copy'>
          <strong>{t('wendao.astrolabe.points')}</strong>
          <span>
            {t('wendao.astrolabe.dailyReward', {
              stone: astrolabe.infuse_reward?.stone || 0,
              rep: astrolabe.infuse_reward?.rep || 0,
              contribution:
                astrolabe.infuse_contribution || astrolabe.contribution || 0,
            })}
          </span>
        </div>
        <button
          type='button'
          className='sc-astrolabe-action'
          disabled={!canInfuse}
          onClick={() =>
            onInfuse?.({
              expected_day: astrolabe.day,
              expected_week: astrolabe.week,
            })
          }
        >
          {infuseLabel}
        </button>
      </div>

      <div className='sc-astrolabe-tiers'>
        {tiers.map((tier, index) => {
          const reached = Boolean(tier.reached);
          const claimed = Boolean(tier.claimed);
          const claimable =
            reached &&
            !claimed &&
            Boolean(astrolabe.week && astrolabe.participated) &&
            tier.claimable !== false;
          const tierLabel = t('wendao.astrolabe.tier', { n: tier.target });
          const claimLabel = claimed
            ? t('wendao.astrolabe.claimed')
            : t('wendao.astrolabe.claim');
          const tierProgress = Math.min(points, tier.target || 1);
          return (
            <div
              className={`sc-astrolabe-tier${reached ? ' is-reached' : ''}${claimed ? ' is-claimed' : ''}`}
              key={tier.target || index}
            >
              <div className='sc-astrolabe-tier-head'>
                <strong>{tierLabel}</strong>
                <span>
                  {claimed
                    ? t('wendao.astrolabe.claimed')
                    : reached
                      ? t('wendao.astrolabe.reached')
                      : `${tierProgress} / ${tier.target}`}
                </span>
              </div>
              <div
                className='sc-astrolabe-track'
                role='progressbar'
                aria-label={tierLabel}
                aria-valuemin={0}
                aria-valuemax={tier.target}
                aria-valuenow={tierProgress}
              >
                <span
                  style={{ width: `${(100 * tierProgress) / tier.target}%` }}
                />
              </div>
              <div className='sc-astrolabe-tier-foot'>
                <span>
                  {t('wendao.astrolabe.reward', {
                    stone: tier.reward?.stone || 0,
                    herb: tier.reward?.herb || 0,
                    contribution: tier.contribution || 0,
                  })}
                </span>
                <button
                  type='button'
                  className='sc-astrolabe-claim'
                  aria-label={tierLabel + ' · ' + claimLabel}
                  disabled={busy || !claimable}
                  onClick={() =>
                    onClaim?.({ expected_week: astrolabe.week, tier: index })
                  }
                >
                  {claimLabel}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className='sc-astrolabe-note'>
        {astrolabe.infused
          ? t('wendao.astrolabe.todayDone')
          : t('wendao.astrolabe.todayHint')}
      </p>
    </section>
  );
}

export default React.memo(AllianceAstrolabePanel);
