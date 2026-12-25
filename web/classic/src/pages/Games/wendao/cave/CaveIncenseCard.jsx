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
import { useWendaoNow, useWendaoState, WendaoPanelContext } from '../context';
import './cave_incense.css';

// 博山炉的山形镂盖、云雷纹与承露盘。静态图案可在多个洞府实例间复用。
const burner = (
  <svg className='wd-incense-burner' viewBox='0 0 112 104' aria-hidden='true'>
    <circle cx='56' cy='54' r='42' fill='var(--wd-gold-soft)' />
    <circle
      cx='56'
      cy='54'
      r='38'
      fill='none'
      stroke='var(--wd-gold)'
      opacity='.36'
    />
    <g
      fill='none'
      stroke='var(--wd-ink-2)'
      strokeLinecap='round'
      strokeWidth='1.6'
    >
      <path
        d='M55 30C64 21 38 19 54 5M67 31C60 20 85 19 71 10M39 33C47 25 28 24 35 16'
        opacity='.66'
      />
      <path d='M6 64h14M95 64h11M14 70h12M86 70h12' opacity='.32' />
    </g>
    <g stroke='#503c26' strokeWidth='1.6' strokeLinejoin='round'>
      <path fill='#92693f' d='M26 87Q56 81 86 87L82 92Q56 98 30 92Z' />
      <ellipse cx='56' cy='87' rx='30' ry='4' fill='#d9ac68' />
      <path fill='#4d6960' d='M50 70H62Q59 84 72 86Q56 91 40 86Q53 84 50 70Z' />
      <path
        fill='#b48143'
        d='M24 53L32 36L39 43L47 32L51 36L56 23L66 41L74 32L88 53Z'
      />
      <path fill='#4d6960' d='M22 54L36 43L42 47L56 34L64 47L74 41L90 54Z' />
      <path
        fill='#f6cf85'
        d='M50 51L56 42L62 51ZM32 51L37 47L41 51ZM70 51L75 46L80 51Z'
      />
      <path fill='#35534e' d='M23 56Q29 76 56 77Q83 76 89 56Z' />
      <path fill='#cc9852' d='M19 52Q56 55 93 52L91 58Q56 62 21 58Z' />
      <path
        fill='none'
        stroke='#eac17d'
        d='M46 66H34L39 70H47L50 67L45 63H32M66 66H78L73 70H65L62 67L67 63H80'
      />
      <path fill='#eac17d' d='M56 60L62 67L56 74L50 67Z' />
      <circle fill='#a7462c' cx='56' cy='67' r='2.5' />
    </g>
  </svg>
);

const resources = { stone: '灵石', herb: '灵草', ore: '玄铁' };

function resourceGains(t, amounts) {
  return Object.keys(resources)
    .filter((key) => amounts?.[key] > 0)
    .map((key) =>
      t('wendao.incense.gain', { name: t(resources[key]), n: amounts[key] }),
    )
    .join(' · ');
}

function IncenseDetails({ option, t }) {
  const { cost, exp } = option;
  const material = Object.keys(cost)[0];
  // 只显示实收，瓶颈前不足一点时也不能向上凑整。
  const cultivation =
    exp > 0
      ? t('wendao.incense.exp', { n: Math.floor(exp * 100) / 100 || '<0.01' })
      : t('wendao.incense.capped');
  return (
    <span className='wd-incense-details'>
      <span>
        {material
          ? t('wendao.incense.cost', {
              name: t(resources[material]),
              n: cost[material],
            })
          : t('wendao.incense.free')}
      </span>
      <span>
        {[cultivation, resourceGains(t, option.resources)]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  );
}

const CaveIncenseCard = React.memo(function CaveIncenseCard({
  incense,
  res,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const { isActive } = React.useContext(WendaoPanelContext);
  const { syncTravelHero, heroState } = useWendaoState() || {};
  // 只订阅是否已跨 UTC 零点。沿用服务端对齐时钟，等新快照返回才允许点香。
  const resetAt = incense?.day
    ? Date.parse(incense.day + 'T00:00:00Z') / 1000 + 86400
    : Infinity;
  const expired = useWendaoNow((now) => isActive && now >= resetAt);
  React.useEffect(() => {
    if (expired && !busy) syncTravelHero?.({ summary: true });
  }, [expired, busy, syncTravelHero]);

  if (!incense?.day || (!incense.receipt && !incense.options?.length))
    return null;
  if (expired) {
    return (
      <section className='wd-incense' aria-label={t('wendao.incense.title')}>
        <button
          type='button'
          className='wd-incense-refresh'
          disabled={busy || heroState?.loading || !syncTravelHero}
          onClick={() => syncTravelHero?.({ summary: true })}
        >
          {t('wendao.incense.refresh')}
        </button>
      </section>
    );
  }
  const { day, options, progress, total_days: total, receipt, chest } = incense;
  const chestTitle = receipt?.chest
    ? t('wendao.incense.opened')
    : t('wendao.incense.chest');

  return (
    <section className='wd-incense' aria-label={t('wendao.incense.title')}>
      <header className='wd-incense-head'>
        {burner}
        <div>
          <div className='wd-incense-line'>
            <h3>{t('wendao.incense.title')}</h3>
            <time dateTime={day}>{day} UTC</time>
          </div>
          <p>{t('wendao.incense.rule')}</p>
        </div>
      </header>
      {receipt ? (
        <div className='wd-incense-receipt' role='status'>
          <strong>
            {t('wendao.incense.lit', {
              name: t(`wendao.incense.kind.${receipt.key}`),
            })}
          </strong>
          <IncenseDetails option={receipt} t={t} />
        </div>
      ) : (
        <div className='wd-incense-choices'>
          {options.map((option) => {
            const { key, kind, cost } = option;
            const short = Object.keys(cost).find(
              (id) => (res?.[id] ?? 0) < cost[id],
            );
            const disabled = busy || !!short || typeof act !== 'function';
            return (
              <button
                key={kind}
                type='button'
                className='wd-incense-choice'
                data-aroma={key}
                disabled={disabled}
                onClick={() => {
                  if (!disabled)
                    act('light_incense', { kind, expected_day: day });
                }}
              >
                <strong>{t(`wendao.incense.kind.${key}`)}</strong>
                <IncenseDetails option={option} t={t} />
                <span className='wd-incense-action'>
                  {short
                    ? t('wendao.incense.short', { name: t(resources[short]) })
                    : t('wendao.incense.light')}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className='wd-incense-line'>
        <strong>{chestTitle}</strong>
        <span>{t('wendao.incense.total', { n: total })}</span>
      </div>
      <div
        className='wd-incense-beads'
        role='progressbar'
        aria-label={t('wendao.incense.progress')}
        aria-valuemin={0}
        aria-valuenow={progress}
        aria-valuemax={7}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={i < progress ? 'is-lit' : ''}>
            {i + 1}
          </span>
        ))}
      </div>
      <p className='wd-incense-bonus'>
        {resourceGains(t, receipt?.chest ?? chest)}
      </p>
    </section>
  );
});

export default CaveIncenseCard;
