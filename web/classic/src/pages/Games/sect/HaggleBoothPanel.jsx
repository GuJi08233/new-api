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
import HaggleAdvisorPanel from './HaggleAdvisorPanel';
import { haggleItems } from './haggle_advisor';
import './haggle_booth.css';

const goodsKeys = {
  herb: 'wendao.haggle.goods.herb',
  ore: 'wendao.haggle.goods.ore',
  rare_zhuguo: 'wendao.haggle.goods.zhuguo',
  rare_lingzhi: 'wendao.haggle.goods.lingzhi',
};

const hintKeys = {
  welcome: 'wendao.haggle.hint.welcome',
  room: 'wendao.haggle.hint.room',
  near: 'wendao.haggle.hint.near',
  refused: 'wendao.haggle.hint.refused',
  walked: 'wendao.haggle.hint.walked',
  bought: 'wendao.haggle.hint.bought',
};

function Merchant({ hint }) {
  const stern = hint === 'refused' || hint === 'walked';
  const guarded = hint === 'near';
  return (
    <svg
      className='sc-haggle-merchant'
      viewBox='0 0 48 48'
      fill='none'
      aria-hidden='true'
    >
      <path d='M6 46Q7 33 24 33T42 46Z' fill='currentColor' />
      <path d='m17 35 9 9 6-9' stroke='#f2d5a0' strokeWidth='3' />
      <path d='M9 19v6a15 15 0 0 0 30 0v-6' fill='#493528' />
      <rect x='12' y='13' width='24' height='24' rx='11' fill='#f3cc9e' />
      <g stroke='#493528' strokeWidth='2' strokeLinecap='round'>
        <path
          d={
            stern
              ? 'M16 22l5 2m6 0 5-2'
              : guarded
                ? 'M17 24h3m8 0h3'
                : 'M16 24q2-4 5 0m6 0q2-4 5 0'
          }
        />
        <path
          d={stern ? 'M21 32q3-4 6 0' : guarded ? 'M22 31h4' : 'M21 30q3 4 6 0'}
        />
      </g>
      <path d='M2 18 21 4q3-2 6 0l19 14Z' fill='#c28a43' />
      <path d='M12 18 23 4l-3 14m7 0L25 4l11 14' fill='#e4b768' />
      <path
        d='M2 18h44'
        stroke='#694628'
        strokeWidth='3'
        strokeLinecap='round'
      />
      <path d='M42 19v9' stroke='#ac4331' strokeWidth='2' />
      <circle cx='42' cy='29' r='2.5' fill='#ac4331' />
    </svg>
  );
}

function HaggleCard({ item, day, stone, busy, act }) {
  const { t } = useTranslation();
  const bought = item.status === 'bought';
  const walked = item.status === 'walked';
  const disabled = busy || item.status !== 'open' || item.patience <= 0;
  const short = stone < item.current_price;
  const saved = item.list_price - item.current_price;
  const submit = (option) => {
    if (disabled || (!option && short)) return;
    const fields = { slot: item.slot, expected_day: day };
    if (option) return act('haggle_bid', { ...fields, option });
    return act('haggle_buy', fields);
  };

  return (
    <article className='sc-haggle-card' data-status={item.status}>
      <div className='sc-haggle-row'>
        <h5>
          {t(goodsKeys[item.goods])} ×{item.count}
        </h5>
        {!walked && (saved > 0 || bought) && (
          <span className='sc-haggle-saving'>
            {t('wendao.haggle.saved', { n: saved })}
          </span>
        )}
      </div>
      <div className='sc-haggle-quote' aria-live='polite'>
        <strong>{t('wendao.haggle.current', { n: item.current_price })}</strong>
        <span>{t('wendao.haggle.list', { n: item.list_price })}</span>
        {bought && item.floor_price != null && (
          <span>{t('wendao.haggle.floor', { n: item.floor_price })}</span>
        )}
      </div>
      <div className='sc-haggle-chat' role='status'>
        <Merchant hint={item.hint} />
        <span>{t(hintKeys[item.hint] || hintKeys.welcome)}</span>
      </div>
      {item.patience != null && (
        <div className='sc-haggle-row'>
          {t('wendao.haggle.patience')}
          <div
            className='sc-haggle-patience'
            role='meter'
            aria-label={t('wendao.haggle.patience')}
            aria-valuenow={item.patience}
            aria-valuemin={0}
            aria-valuemax={3}
          >
            {[1, 2, 3].map((point) => (
              <span key={point} data-filled={point <= item.patience} />
            ))}
          </div>
          {item.patience}/3
        </div>
      )}
      <div className='sc-haggle-actions'>
        <button
          type='button'
          disabled={disabled}
          onClick={() => submit('gentle')}
        >
          {t('wendao.haggle.gentle')}
          <small>−8% ~ 14%</small>
        </button>
        <button
          type='button'
          disabled={disabled}
          onClick={() => submit('firm')}
        >
          {t('wendao.haggle.firm')}
          <small>−15% ~ 25%</small>
        </button>
        <button
          className='sc-haggle-buy'
          type='button'
          disabled={disabled || short}
          onClick={() => submit()}
        >
          {bought
            ? t('wendao.haggle.bought')
            : walked
              ? t('wendao.haggle.walked')
              : short
                ? t('wendao.haggle.short')
                : t('wendao.haggle.buy')}
        </button>
      </div>
    </article>
  );
}

export default function HaggleBoothPanel({ sect, busy, act }) {
  const { t } = useTranslation();
  const booth = sect?.haggle_booth;
  const items = useMemo(() => haggleItems(booth), [booth]);
  if (sect?.founded != null && sect.founded !== true) return null;
  if (!items.length) return null;
  const balance = sect.res?.stone;
  const stone = Number.isSafeInteger(balance) && balance > 0 ? balance : 0;

  return (
    <section className='sc-haggle' aria-label={t('wendao.haggle.title')}>
      <div className='sc-haggle-row'>
        <h4>{t('wendao.haggle.title')}</h4>
        <span>{t('wendao.haggle.wallet', { n: stone })}</span>
      </div>
      <p>{t('wendao.haggle.rules')}</p>
      <div className='sc-haggle-stalls'>
        {items.map((item) => (
          <HaggleCard
            key={item.slot}
            item={item}
            day={booth.day}
            stone={stone}
            busy={busy}
            act={act}
          />
        ))}
      </div>
      <HaggleAdvisorPanel
        founded={sect.founded}
        day={booth.day}
        items={items}
        stone={stone}
        busy={busy}
      />
    </section>
  );
}
