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

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import AstrolabeAdvisorPanel from './AstrolabeAdvisorPanel';
import {
  astrolabeState,
  canClaimStarGift,
  canReceiveContribution,
  infusionReward,
  STAR_GIFTS,
  starGiftReward,
} from './astrolabe_advisor';
import './alliance_astrolabe.css';

const RING_RADIUS = 42;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const TARGET = STAR_GIFTS.at(-1).target;

function AllianceAstrolabePanel({
  astrolabe,
  utcDay,
  res,
  memberContribution,
  busy = false,
  onInfuse,
  onClaim,
  onRefresh,
}) {
  const { t } = useTranslation();
  const state = useMemo(
    () => astrolabeState(astrolabe, utcDay),
    [astrolabe, utcDay],
  );
  if (!state) return null;

  const { points, rows, current } = state;
  const stock =
    res && typeof res === 'object' && !Array.isArray(res) ? res : null;
  const daily = infusionReward(astrolabe);
  const progress = Math.min(points / TARGET, 1);
  const offset = RING_LENGTH * (1 - progress);
  const canInfuse =
    !busy &&
    current &&
    !astrolabe.infused &&
    canReceiveContribution(memberContribution, daily.contribution);
  const infuseLabel =
    astrolabe.infused === true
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
            {t('wendao.astrolabe.week', {
              week: state.days ? astrolabe.week : '—',
            })}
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
          aria-valuemax={TARGET}
          aria-valuenow={Math.min(points, TARGET)}
        >
          <strong>{points}</strong>
          <span>/ {TARGET}</span>
        </div>
        <div className='sc-astrolabe-summary-copy'>
          <strong>{t('wendao.astrolabe.points')}</strong>
          <span>{t('wendao.astrolabe.dailyReward', daily)}</span>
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
        {rows.map((tier, index) => {
          if (!tier) return null;
          const gift = starGiftReward(tier, STAR_GIFTS[index]);
          const reached = tier.reached === true && points >= tier.target;
          const claimed = tier.claimed === true;
          const claimable =
            canClaimStarGift(state, tier) &&
            canReceiveContribution(memberContribution, gift.contribution);
          const tierLabel = t('wendao.astrolabe.tier', { n: tier.target });
          const claimLabel = claimed
            ? t('wendao.astrolabe.claimed')
            : t('wendao.astrolabe.claim');
          const tierProgress = Math.min(points, tier.target);
          return (
            <div
              className={`sc-astrolabe-tier${reached ? ' is-reached' : ''}${claimed ? ' is-claimed' : ''}`}
              key={tier.target}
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
                <span>{t('wendao.astrolabe.reward', gift)}</span>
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
        {!current
          ? t('games.wendao.astrolabeAdvisor.refresh')
          : astrolabe.infused === true
            ? t('wendao.astrolabe.todayDone')
            : t('wendao.astrolabe.todayHint')}
      </p>
      <AstrolabeAdvisorPanel
        astrolabe={astrolabe}
        utcDay={utcDay}
        stone={stock && (stock.stone ?? 0)}
        herb={stock && (stock.herb ?? 0)}
        rep={stock && (stock.rep ?? 0)}
        memberContribution={memberContribution}
      />
    </section>
  );
}

export default React.memo(AllianceAstrolabePanel);
