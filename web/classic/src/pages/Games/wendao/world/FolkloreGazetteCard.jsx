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

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import './folklore_gazette.css';

const landscape = (
  <svg className='wd-gazette-hills' viewBox='0 0 200 100' aria-hidden='true'>
    <circle cx='151' cy='29' r='18' fill='var(--wd-red)' />
    <path
      fill='var(--wd-mtn-2)'
      d='M0 95 35 72l9 1 22-18 7 2 29-34 9 11 6-2 21 25 14-9 19 18 29-33v67H0Z'
    />
    <path
      fill='var(--wd-mtn-3)'
      d='M18 100 68 78l13 2 21-14 18 5 15-11 6 1 22-17 11 8 26-27v75Z'
    />
    <path
      d='M34 71h55m-14-5h29m13-12h32m-45 25h47m-18 5h38'
      stroke='var(--wd-paper)'
      strokeWidth='3'
      strokeLinecap='round'
    />
    <path
      d='M58 26q5-1 9 4 1-5 9-8m-34 16q4-1 7 3 2-4 7-5'
      stroke='var(--wd-ink)'
      strokeWidth='2'
      fill='none'
    />
  </svg>
);

function GazetteReward({ reward, t }) {
  return (
    <small>
      {['stone', 'herb', 'ore', 'exp']
        .filter((key) => reward[key] > 0)
        .map((key) =>
          t(`wendao.gazette.${key}`, { n: Number(reward[key].toFixed(2)) }),
        )
        .join(' · ')}
    </small>
  );
}

const FolkloreGazetteCard = React.memo(function FolkloreGazetteCard({
  gazette,
  busy = false,
  error,
  onAction,
  onRefresh,
}) {
  const { t } = useTranslation();
  // 只订阅是否跨过 UTC 零点。紧凑心跳不带新笺，换日时才请求完整视图。
  const expiresAt = Date.parse(gazette?.day) / 1000 + 86400;
  const expired = useWendaoNow((now) => now >= expiresAt);
  useEffect(() => {
    if (expired) onRefresh?.();
  }, [expired, onRefresh]);

  if (!gazette?.day) return null;
  const title = t('wendao.gazette.title');
  if (expired || gazette.clock_skew) {
    return (
      <section className='wd-gazette' aria-label={title}>
        <header className='wd-gazette-refresh'>
          <strong>{title}</strong>
          <button
            type='button'
            disabled={busy || !onRefresh}
            onClick={() => onRefresh?.()}
          >
            {t('wendao.gazette.refresh')}
          </button>
        </header>
      </section>
    );
  }

  const {
    day,
    article_id,
    region,
    read_today,
    mask,
    collected,
    total,
    milestones,
  } = gazette;
  const progress = t('wendao.gazette.progress', { n: collected, total });

  return (
    <section className='wd-gazette' aria-label={title}>
      <article className={read_today ? 'is-stamped' : undefined}>
        {landscape}
        <header>
          <strong>{title}</strong>
          <time dateTime={day}>{t('wendao.gazette.date', { day })}</time>
        </header>
        <h3>
          <span className='wd-gazette-seal'>
            {t(`wendao.gazette.region.${region}`)}
          </span>
          {t(`wendao.gazette.article.${article_id}.title`)}
        </h3>
        <p>{t(`wendao.gazette.article.${article_id}.body`)}</p>
        <div className='wd-gazette-read'>
          <button
            type='button'
            disabled={busy || read_today || !onAction}
            onClick={() =>
              onAction({ action: 'read_gazette', expected_day: day })
            }
          >
            {read_today
              ? t('wendao.gazette.readToday')
              : t('wendao.gazette.read')}
          </button>
          {!read_today && <GazetteReward reward={gazette} t={t} />}
        </div>
      </article>
      <div className='wd-gazette-collection'>
        <header>
          <strong>{t('wendao.gazette.milestones')}</strong>
          <span aria-live='polite'>{progress}</span>
        </header>
        <div
          className='wd-gazette-track'
          role='progressbar'
          aria-label={progress}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={collected}
        >
          {Array.from({ length: total }, (_, index) => (
            <span key={index} className={mask & (1 << index) ? 'is-lit' : ''} />
          ))}
        </div>
        {milestones.map(({ tier, need, claimed, claimable, reward }) => {
          const threshold = t('wendao.gazette.need', { n: need });
          const label = claimed
            ? t('wendao.gazette.claimed')
            : claimable
              ? t('wendao.gazette.claim')
              : t('wendao.gazette.locked');
          return (
            <div key={tier} className='wd-gazette-tier'>
              <div>
                <b>{threshold}</b>
                <GazetteReward reward={reward} t={t} />
              </div>
              <button
                type='button'
                aria-label={`${threshold} · ${label}`}
                disabled={busy || claimed || !claimable || !onAction}
                onClick={() =>
                  onAction({ action: 'claim_gazette_milestone', tier })
                }
              >
                {label}
              </button>
            </div>
          );
        })}
      </div>
      {error && <div role='alert'>{error}</div>}
    </section>
  );
});

export default FolkloreGazetteCard;
