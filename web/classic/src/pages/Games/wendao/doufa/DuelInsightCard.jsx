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
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import './duel_insight.css';

const moves = [0, 1, 2];

function DuelInsightCard({ view, act, busy, onRefresh }) {
  const { t, i18n } = useTranslation();
  const submittingDay = useRef(null);
  const { key, day, wins, answered, chosen, correct } = view ?? {};
  const startAt = Date.parse(`${day}T00:00:00Z`) / 1000;
  const stale = useWendaoNow((now) => now < startAt || now >= startAt + 86400);
  useEffect(() => {
    // 等在途写入结束再校准，避免昨日的迟到回包覆盖今日的读档。
    if (stale && !busy) onRefresh?.();
  }, [stale, busy, onRefresh]);

  if (
    !act ||
    stale ||
    !Number.isFinite(startAt) ||
    !/^q(0[1-9]|1[0-2])$/.test(key) ||
    typeof answered !== 'boolean' ||
    (answered && (!moves.includes(chosen) || !moves.includes(correct)))
  ) {
    return null;
  }
  const prompt = t(`wendao.duelInsight.${key}.question`);
  const note =
    answered &&
    view.commentary_key === `wendao.duelInsight.${key}.note` &&
    (view.commentary?.[i18n.resolvedLanguage] || view.commentary?.en);
  const disabled = busy || answered;
  const submit = async (choice) => {
    if (disabled || submittingDay.current === day) return;
    submittingDay.current = day;
    try {
      // 历练 act 通过 gamePostOnce 生成 request_id，网络重试沿用同一编号。
      await act('duel_insight_answer', { choice, expected_day: day });
    } finally {
      if (submittingDay.current === day) submittingDay.current = null;
    }
  };

  return (
    <section className='df-insight' aria-label={t('wendao.duelInsight.title')}>
      <header className='df-insight-head'>
        <h4>{t('wendao.duelInsight.title')}</h4>
        <span className='df-insight-wins'>
          {t('wendao.duelInsight.wins', { n: wins })}
        </span>
      </header>
      <small className='df-insight-round'>
        {t('wendao.duelInsight.round', { n: Number(key.slice(1)) })}
      </small>
      <p className='df-insight-prompt'>{prompt}</p>
      <div
        className='df-insight-moves'
        role='group'
        aria-label={prompt}
        aria-busy={busy && !answered}
      >
        {moves.map((index) => {
          const best = answered && correct === index;
          const picked = answered && chosen === index;
          return (
            <button
              type='button'
              key={index}
              className={best ? 'is-best' : picked ? 'is-picked' : ''}
              disabled={disabled}
              onClick={() => submit(index)}
            >
              <span className='df-insight-mark' aria-hidden='true'>
                {best ? '✓' : picked ? '×' : 'ABC'[index]}
              </span>
              <span>
                {t(`wendao.duelInsight.${key}.choice${index}`)}
                {best && <small>{t('wendao.duelInsight.best')}</small>}
                {picked && <small>{t('wendao.duelInsight.chosen')}</small>}
              </span>
            </button>
          );
        })}
      </div>
      <div role='status' aria-live='polite'>
        {answered && (
          <div className='df-insight-review'>
            <strong>
              {chosen === correct
                ? t('wendao.duelInsight.won')
                : t('wendao.duelInsight.missed')}
            </strong>
            {note && (
              <p>
                <b>{t('wendao.duelInsight.lesson')}</b>
                {note}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default React.memo(DuelInsightCard);
