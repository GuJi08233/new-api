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

import React, { useEffect, useRef } from 'react';
import { Gift, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './alliance_gift.css';

function AllianceGiftPanel({
  gift,
  names,
  self,
  utcDay,
  busy = false,
  onSend,
  onClaim,
  onRefresh,
}) {
  const { t } = useTranslation();
  const refreshedDay = useRef(null);
  const expired = Boolean(gift?.day && utcDay > gift.day);

  // 复用宗门的服务器时钟。跨日先清掉昨日展示，待在途操作结束再取一次今日礼池。
  useEffect(() => {
    if (!expired || busy || !onRefresh || refreshedDay.current === utcDay)
      return;
    refreshedDay.current = utcDay;
    onRefresh();
  }, [expired, busy, utcDay, onRefresh]);

  if (!gift) return null;
  const sent = !expired && gift.sent;
  const claimed = expired ? 0 : (gift.claimed ?? 0);
  const limit = gift.claim_limit ?? 3;
  const remaining = expired ? 0 : (gift.remaining ?? 0);
  const recent = expired ? [] : (gift.recent ?? []);
  const disabled = busy || expired || !gift.day;
  const canClaim =
    gift.claimable && !gift.stock_full && claimed < limit && remaining > 0;

  return (
    <section
      className='sc-alliance-gift'
      aria-label={t('wendao.allianceGift.title')}
    >
      <header>
        <Gift size={30} aria-hidden='true' />
        <div>
          <h4>{t('wendao.allianceGift.title')}</h4>
          <span>{t('wendao.allianceGift.rule')}</span>
        </div>
        {onRefresh && (
          <button
            type='button'
            aria-label={t('wendao.allianceGift.refresh')}
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw size={17} aria-hidden='true' />
          </button>
        )}
      </header>
      <div className='sc-alliance-gift-stats' role='status'>
        <strong>{t('wendao.allianceGift.remaining', { n: remaining })}</strong>
        <span>
          {sent
            ? t('wendao.allianceGift.sent')
            : t('wendao.allianceGift.unsent')}
        </span>
        <span>{t('wendao.allianceGift.claimed', { n: claimed, limit })}</span>
      </div>
      {recent.length ? (
        <ul
          className='sc-alliance-gift-feed'
          aria-label={t('wendao.allianceGift.recent')}
          tabIndex={0}
        >
          {recent.map((id) => (
            <li key={id}>
              {t('wendao.allianceGift.entry', {
                name:
                  id === self
                    ? t('wendao.allianceGift.you')
                    : names?.[id] || t('wendao.allianceGift.ally'),
              })}
            </li>
          ))}
        </ul>
      ) : (
        <p className='sc-alliance-gift-feed'>
          {t('wendao.allianceGift.empty')}
        </p>
      )}
      <div className='sc-alliance-gift-actions'>
        <button
          type='button'
          disabled={disabled || Boolean(sent) || gift.sendable === false}
          onClick={() => onSend?.({ expected_day: gift.day })}
        >
          {t('wendao.allianceGift.send')}
          <span>
            {t('wendao.allianceGift.bonus', {
              contribution: gift.contribution,
            })}
          </span>
        </button>
        <button
          type='button'
          disabled={disabled || !canClaim}
          onClick={() => onClaim?.({ expected_day: gift.day })}
        >
          {t('wendao.allianceGift.claim')}
          <span>
            {gift.stock_full
              ? t('wendao.allianceGift.full')
              : t('wendao.allianceGift.reward', {
                  stone: gift.reward?.stone,
                  herb: gift.reward?.herb,
                })}
          </span>
        </button>
      </div>
    </section>
  );
}

export default React.memo(AllianceGiftPanel);
