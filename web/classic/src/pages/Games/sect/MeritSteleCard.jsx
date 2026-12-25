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
import './merit_stele.css';

const dimensions = ['buildings', 'disciples', 'grades', 'harvests', 'manuals'];

// 碑额刻日出山岚，右下压一方朱印。
const steleSeal = (
  <svg className='sc-merit-seal' viewBox='0 0 72 80' aria-hidden='true'>
    <g stroke='currentColor' strokeWidth='2' strokeLinejoin='round'>
      <path
        fill='var(--wd-paper-2, #ebe3d1)'
        d='M12 68V18L23 7l11-4 11 4 11 11v50Z'
      />
      <path fill='none' d='M17 64V20l9-9 8-3 8 3 9 9v44ZM8 68h52l4 7H4Z' />
      <circle
        cx='38'
        cy='24'
        r='6'
        fill='var(--wd-gold, #b07a22)'
        stroke='none'
      />
      <path
        fill='none'
        d='m17 39 10-13 9 12 6-7 9 11M22 43h23M24 50h12m-12 6h8'
      />
    </g>
    <g transform='rotate(7 53 56)'>
      <rect
        x='40'
        y='43'
        width='26'
        height='26'
        rx='3'
        fill='var(--wd-red-btn, #b23a2a)'
      />
      <path
        fill='none'
        stroke='#fff5de'
        strokeWidth='2'
        d='M44 47h18v18H44ZM48 51h4v6h-4v4h5m4-14v14h2m-5-9h8'
      />
    </g>
  </svg>
);

const MeritSteleCard = React.memo(function MeritSteleCard({ sect, busy, act }) {
  const { t, i18n } = useTranslation();
  const stele = sect?.merit_stele;
  // 时钟回拨或快照不完整时，等宗门同步后再展示领取入口。
  if (
    !stele?.day ||
    stele.clock_stale ||
    !stele.breakdown ||
    !Number.isSafeInteger(stele.score) ||
    !Array.isArray(stele.thresholds) ||
    stele.thresholds.length !== 5 ||
    !Number.isInteger(stele.tier) ||
    stele.tier < 0 ||
    stele.tier >= stele.thresholds.length
  ) {
    return null;
  }

  const { day, score, tier, thresholds, breakdown, claimed, preview, gain } =
    stele;
  const title = t(`wendao.meritStele.tier${tier}`);
  const next = thresholds[tier + 1];
  // 每阶等宽，阶内按服务端下发的功德门槛插值。
  const progress = next
    ? (tier + (score - thresholds[tier]) / (next - thresholds[tier])) /
      (thresholds.length - 1)
    : 1;
  const reward = claimed ? gain : preview;
  const full = !claimed && !reward?.stone && !reward?.herb;
  const disabled = busy || claimed || full;

  return (
    <section
      className='sc-merit'
      lang={i18n.resolvedLanguage}
      aria-label={t('wendao.meritStele.title')}
    >
      <header className='sc-merit-head'>
        {steleSeal}
        <div>
          <h4>{t('wendao.meritStele.title')}</h4>
          <strong>{title}</strong>
        </div>
        <div className='sc-merit-score'>
          {t('wendao.meritStele.score')}
          <strong>{score}</strong>
        </div>
      </header>
      <div
        className='sc-merit-track'
        role='progressbar'
        aria-label={t('wendao.meritStele.progress')}
        aria-valuemin={0}
        aria-valuemax={thresholds.at(-1)}
        aria-valuenow={Math.min(score, thresholds.at(-1))}
        aria-valuetext={`${title} · ${score}`}
      >
        <span style={{ transform: `scaleX(${progress})` }} />
      </div>
      <ol className='sc-merit-tiers'>
        {thresholds.map((target, index) => (
          <li
            key={target}
            className={index <= tier ? 'is-lit' : ''}
            aria-current={index === tier ? 'step' : undefined}
          >
            <b>{target}</b>
            <span>{t(`wendao.meritStele.tier${index}`)}</span>
          </li>
        ))}
      </ol>
      <p className='sc-merit-next'>
        {next
          ? t('wendao.meritStele.next', {
              n: next - score,
              title: t(`wendao.meritStele.tier${tier + 1}`),
            })
          : t('wendao.meritStele.max')}
      </p>
      <dl className='sc-merit-details'>
        {dimensions.map((key) => (
          <div key={key}>
            <dt>{t(`wendao.meritStele.${key}`)}</dt>
            <dd>+{breakdown[key]}</dd>
          </div>
        ))}
      </dl>
      <footer className='sc-merit-stipend'>
        <div>
          <div className='sc-merit-reward' role='status'>
            {claimed && gain && (
              <b>{t('wendao.meritStele.receipt', { day })}</b>
            )}
            {!claimed && (
              <b>
                {full
                  ? t('wendao.meritStele.full')
                  : t('wendao.meritStele.stipend')}
              </b>
            )}
            {reward?.stone > 0 && (
              <span>{t('wendao.meritStele.stone', { n: reward.stone })}</span>
            )}
            {reward?.herb > 0 && (
              <span>{t('wendao.meritStele.herb', { n: reward.herb })}</span>
            )}
          </div>
          <small>{t('wendao.meritStele.reset')}</small>
        </div>
        <button
          type='button'
          disabled={disabled}
          onClick={() => {
            // 宗门 act 由 gamePostOnce 为本次请求和网络重试提供同一 request_id。
            if (!disabled) act('merit_stipend', { expected_day: day });
          }}
        >
          {claimed
            ? t('wendao.meritStele.claimed')
            : t('wendao.meritStele.claim')}
        </button>
      </footer>
    </section>
  );
});

export default MeritSteleCard;
