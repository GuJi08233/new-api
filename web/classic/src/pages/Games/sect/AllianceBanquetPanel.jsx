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
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './alliance_banquet.css';
import BanquetAdvisorPanel from './BanquetAdvisorPanel';
import {
  BANQUET_RULES,
  banquetAdvisorView,
  currentBanquetDay,
} from './banquet_advisor';

function AllianceBanquetPanel({
  banquet,
  advisorSnapshot,
  busy = false,
  onToast,
  onRefresh,
}) {
  const { t } = useTranslation();
  if (!banquet) return null;

  const snapshot =
    advisorSnapshot?.banquet === banquet
      ? advisorSnapshot
      : { ...advisorSnapshot, banquet };
  const view = banquetAdvisorView(snapshot);
  if (!view.banquet) return null;
  const { day, count, tiers, tea, toasted, claimable, valid } = view.banquet;
  const guests = Array.isArray(banquet.guests)
    ? banquet.guests
        .slice(0, BANQUET_RULES.maxSeats)
        .filter(
          (guest) => Number.isSafeInteger(guest?.user_id) && guest.user_id > 0,
        )
    : [];
  const disabled =
    busy ||
    !onToast ||
    !valid ||
    !view.joined ||
    !currentBanquetDay(view) ||
    (toasted && !claimable);
  const action = !toasted
    ? t('wendao.banquet.toast')
    : claimable
      ? t('wendao.banquet.claim')
      : t('wendao.banquet.done');

  return (
    <section className='sc-banquet' aria-label={t('wendao.banquet.title')}>
      <header className='sc-banquet-head'>
        <svg aria-hidden='true' width='46' height='46' viewBox='0 0 48 48'>
          <circle cx='24' cy='24' r='23' fill='none' stroke='currentColor' />
          <path
            d='M9 23 Q24 28 39 23 Q36 35 24 35 Q12 35 9 23'
            fill='currentColor'
          />
          <path
            d='M18 38h12 M10 21q14-4 28 0 M20 17c-5-5 4-5 1-10 M27 17c-4-3 3-4 1-8'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.6'
            strokeLinecap='round'
          />
        </svg>
        <div>
          <h4>{t('wendao.banquet.title')}</h4>
          <span aria-live='polite'>
            {t('wendao.banquet.count', { n: count })}
          </span>
        </div>
        {onRefresh && (
          <button
            type='button'
            aria-label={t('wendao.banquet.refresh')}
            title={t('wendao.banquet.refresh')}
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw size={16} aria-hidden />
          </button>
        )}
      </header>

      <div className='sc-banquet-body'>
        <div className='sc-banquet-tea'>
          <div>
            <strong>{t('wendao.banquet.tea')}</strong>
            <p>{t('wendao.banquet.reward', tea)}</p>
          </div>
          <button
            type='button'
            className='sc-banquet-action'
            disabled={disabled}
            onClick={() => onToast({ expected_day: day })}
          >
            {action}
          </button>
        </div>
        <div className='sc-banquet-tiers'>
          {tiers.map(({ target, reward, claimed, reached }) => {
            const progress = Math.min(count, target);
            const label = t('wendao.banquet.tier', { n: target });
            return (
              <div className={reached ? 'is-reached' : ''} key={target}>
                <div className='sc-banquet-goal'>
                  <strong>{label}</strong>
                  <span>
                    {claimed
                      ? t('wendao.banquet.claimed')
                      : reached
                        ? t('wendao.banquet.reached')
                        : `${progress} / ${target}`}
                  </span>
                </div>
                <div
                  className='sc-banquet-track'
                  role='progressbar'
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={target}
                  aria-valuenow={progress}
                >
                  <span style={{ width: `${(100 * progress) / target}%` }} />
                </div>
                <p>{t('wendao.banquet.reward', reward)}</p>
              </div>
            );
          })}
        </div>
        <p>{t('wendao.banquet.limit')}</p>
        <h5>{t('wendao.banquet.seats')}</h5>
        {guests.length ? (
          <ol>
            {guests.map((guest) => (
              <li key={guest.user_id}>
                <strong>
                  {typeof guest.name === 'string' && guest.name
                    ? guest.name
                    : `#${guest.user_id}`}
                </strong>
                {Number.isInteger(guest.toast) &&
                  guest.toast >= 0 &&
                  guest.toast < BANQUET_RULES.blessingCount && (
                    <span>{t(`wendao.banquet.blessing.${guest.toast}`)}</span>
                  )}
              </li>
            ))}
          </ol>
        ) : (
          <p>{t('wendao.banquet.empty')}</p>
        )}
        {advisorSnapshot && <BanquetAdvisorPanel snapshot={snapshot} />}
      </div>
    </section>
  );
}

export default React.memo(AllianceBanquetPanel);
