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

import React, { useEffect, useMemo, useRef } from 'react';
import { Gift, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './alliance_gift.css';
import GiftAdvisorPanel from './GiftAdvisorPanel';
import { validDay } from './alliance_advisor';
import { allianceCreditRoom, readGiftChest } from './gift_advisor';

function giftResources(res) {
  try {
    if (!res || typeof res !== 'object' || Array.isArray(res)) return null;
    const { stone, herb, ore, rep } = res;
    // Any safe renown balance has space for all three assists. Its ordinary
    // changes should not invalidate the report on every parent render.
    return {
      stone,
      herb,
      ore,
      rep: Number.isSafeInteger(rep) && rep >= 0 ? 0 : rep,
    };
  } catch {
    return null;
  }
}

function senderName(names, id) {
  try {
    const name = names?.[id];
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}

function AllianceGiftPanel({
  gift,
  names,
  self,
  utcDay,
  res,
  donation,
  memberContribution,
  allianceFunds,
  members,
  assistUsed,
  assistLimit,
  assistedIds,
  assistReward,
  assistExpired,
  busy = false,
  onSend,
  onClaim,
  onRefresh,
}) {
  const { t } = useTranslation();
  const refreshedDay = useRef(null);
  const resources = giftResources(res);
  const hasStock = resources != null;
  const { stone, herb, ore, rep } = resources ?? {};
  const stock = useMemo(
    () => (hasStock ? { stone, herb, ore, rep } : null),
    [hasStock, stone, herb, ore, rep],
  );
  const chest = useMemo(
    () => readGiftChest(gift, self, stock),
    [gift, self, stock],
  );
  const snapshot = useMemo(
    () => ({
      gift,
      self,
      utcDay,
      donation,
      memberContribution,
      allianceFunds,
      res: stock,
      members,
      assistUsed,
      assistLimit,
      assistedIds,
      assistReward,
      assistExpired,
    }),
    [
      gift,
      self,
      utcDay,
      donation,
      memberContribution,
      allianceFunds,
      stock,
      members,
      assistUsed,
      assistLimit,
      assistedIds,
      assistReward,
      assistExpired,
    ],
  );

  // 复用宗门的服务器时钟。跨日先清掉昨日展示，待在途操作结束再取一次今日礼池。
  useEffect(() => {
    if (
      busy ||
      !onRefresh ||
      typeof utcDay !== 'string' ||
      refreshedDay.current === utcDay
    )
      return;
    // Even a date-only receipt needs to refresh on the next UTC day.
    try {
      const day = gift?.day;
      if (!validDay(day) || !validDay(utcDay) || utcDay <= day) return;
    } catch {
      return;
    }
    refreshedDay.current = utcDay;
    onRefresh();
  }, [gift, busy, utcDay, onRefresh]);

  if (!gift) return null;
  const current = chest && (utcDay == null || utcDay === chest.day);
  const {
    sent,
    claimed = 0,
    remaining = 0,
    recent = [],
  } = current ? chest : {};
  const limit = current ? chest.limit : 3;
  const disabled = busy || !current;
  const room = allianceCreditRoom(memberContribution);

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
        {!chest ? (
          <span>{t('games.wendao.giftAdvisor.unavailable')}</span>
        ) : (
          <>
            <strong>
              {t('wendao.allianceGift.remaining', { n: remaining })}
            </strong>
            <span>
              {sent
                ? t('wendao.allianceGift.sent')
                : t('wendao.allianceGift.unsent')}
            </span>
            <span>
              {t('wendao.allianceGift.claimed', { n: claimed, limit })}
            </span>
          </>
        )}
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
                    : senderName(names, id) || t('wendao.allianceGift.ally'),
              })}
            </li>
          ))}
        </ul>
      ) : current && !sent && !remaining && !claimed && chest.sendable ? (
        <p className='sc-alliance-gift-feed'>
          {t('wendao.allianceGift.empty')}
        </p>
      ) : null}
      <div className='sc-alliance-gift-actions'>
        <button
          type='button'
          disabled={
            disabled ||
            !chest.sendable ||
            room == null ||
            room < chest.contribution
          }
          onClick={() => onSend?.({ expected_day: chest.day })}
        >
          {t('wendao.allianceGift.send')}
          <span>
            {t('wendao.allianceGift.bonus', {
              contribution: current ? chest.contribution : '—',
            })}
          </span>
        </button>
        <button
          type='button'
          disabled={disabled || !chest.claimable}
          onClick={() => onClaim?.({ expected_day: chest.day })}
        >
          {t('wendao.allianceGift.claim')}
          <span>
            {current && chest.stockFull
              ? t('wendao.allianceGift.full')
              : t('wendao.allianceGift.reward', {
                  stone: current ? chest.reward.stone : '—',
                  herb: current ? chest.reward.herb : '—',
                })}
          </span>
        </button>
      </div>
      <GiftAdvisorPanel snapshot={snapshot} disabled={busy} />
    </section>
  );
}

export default React.memo(AllianceGiftPanel);
