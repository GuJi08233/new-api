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

import React, { useContext, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoNow, useWendaoState } from '../context';
import './forge_pity.css';

const flame = (
  <svg width='18' height='21' viewBox='0 0 20 24' aria-hidden='true'>
    <path
      fill='currentColor'
      d='M10 23c-5 0-9-3.6-9-8.4 0-2.5 1-4.9 3.7-7.4-.1 2 .6 3.3 1.8 4.1C6 7 11 5.5 9.5 1c4.3 2 7 6.8 5.4 11.6 1.2-.6 2.1-2 2.3-3.3 4.6 6.9.2 13.7-7.2 13.7Z'
    />
    <path
      fill='var(--flame-core)'
      d='M10 22c-4 0-5.2-4.7-2.3-7.3 0 1.3.7 2.1 1.3 2.4-.3-2.3 2.2-3.7 2.2-6.4 5 5.7 3.1 11.3-1.2 11.3Z'
    />
  </svg>
);

function ForgePityBar({ view, busy, act }) {
  const { t } = useTranslation();
  const { isActive } = useContext(WendaoPanelContext);
  const { syncTravelHero: refresh, heroState } = useWendaoState() ?? {};
  // 心跳摘要不含共鸣。跨 UTC 零点只刷新完整视图，按服务端返回的日期和领取状态操作。
  const resetAt = Date.parse(view?.day) / 1000 + 86400;
  const expired = useWendaoNow((now) => isActive && now >= resetAt);
  useEffect(() => {
    if (expired) refresh?.();
  }, [expired, refresh]);

  if (!view?.day || !view.reward) return null;

  const { day, points, max, tempered, reward } = view;
  const ready = points === max;
  const title = t('wendao.forgePity.title');

  return (
    <section className='jn-forge-pity' aria-label={title}>
      <div className='jn-forge-pity-head' aria-live='polite'>
        <strong>{title}</strong>
        <b>
          {points} / {max}
        </b>
        {ready && <span>{t('wendao.forgePity.ready')}</span>}
      </div>
      <div
        className='jn-forge-pity-meter'
        role='progressbar'
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={points}
      >
        {Array.from({ length: max }, (_, index) => (
          <span key={index} className={index < points ? 'is-lit' : ''}>
            {flame}
          </span>
        ))}
      </div>
      <p>
        {ready ? t('wendao.forgePity.guarantee') : t('wendao.forgePity.rule')}
      </p>
      <div className='jn-forge-pity-temper'>
        <div>
          {expired || tempered ? (
            t('wendao.forgePity.reset')
          ) : (
            <>
              <strong>
                {ready
                  ? t('wendao.forgePity.capped')
                  : t('wendao.forgePity.free')}
              </strong>
              {t('wendao.forgePity.reward', {
                stone: reward.stone ?? 0,
                ore: reward.ore ?? 0,
              })}
            </>
          )}
        </div>
        {expired ? (
          <button
            type='button'
            disabled={busy || heroState?.loading}
            onClick={() => refresh?.()}
          >
            {t('刷新')}
          </button>
        ) : (
          <button
            type='button'
            disabled={busy || tempered}
            onClick={() => act('forge_temper', { expected_day: day })}
          >
            {tempered
              ? t('wendao.forgePity.tempered')
              : t('wendao.forgePity.temper')}
          </button>
        )}
      </div>
    </section>
  );
}

export default React.memo(ForgePityBar);
