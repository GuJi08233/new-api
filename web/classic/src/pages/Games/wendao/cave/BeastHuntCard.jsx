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

import React, { useContext, useEffect, useRef } from 'react';
import { Flame, Gem, PawPrint, Sun, Wind } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoNow, useWendaoState } from '../context';
import './beast_hunt.css';

// 山、水、松、桥仅作固定底纹，所有玩家、所有日期使用同一幅地形。
const terrain = [
  'M0 46 12 32l6 5 10-21 6 9 3 10 7-5 16 16v14H0z',
  'M0 36q12-3 24 4t36-3v7q-10 5-25 1t-35 0zm0 15q16-6 29-1t31 0v10H0z',
  'M0 50 14 45 9 44l9-12h-5l9-16 9 16h-5l9 12h-6l8 5 6-9h-4l6-11 7 11h-4l7 9 5-1v12H0z',
  'M0 40h8q22-28 44 0h8v10H46a16 16 0 0 0-32 0H0z',
].map((path, i) => (
  <svg key={i} className='wd-hunt-land' viewBox='0 0 60 60' aria-hidden='true'>
    <circle
      cx={i % 2 ? 20 : 42}
      cy='16'
      r='7'
      fill='var(--wd-gold)'
      opacity='.68'
    />
    <path d='M0 36 12 21l8 7 9-6 12 13 9-10 10 9v26H0z' opacity='.18' />
    <path d={path} opacity='.73' />
    <path d='M0 52q12-5 30 0t30-1v9H0z' />
    <path
      d='M5 16h10q5-3 10 0h5m5 5h19M13 47h9m4 0h18m-24 4h15'
      fill='none'
      stroke='var(--wd-paper)'
      strokeLinecap='round'
      strokeWidth='1.6'
      opacity='.8'
    />
  </svg>
));
const landscape = [0, 2, 0, 1, 2, 1, 3, 2, 1, 3, 2, 0, 0, 2, 1, 3];
const icons = { hot: Flame, warm: Sun, cool: Wind, found: Gem };
const distances = { hot: '1', warm: '2', cool: '≥3' };

const BeastHuntCard = React.memo(function BeastHuntCard({
  hunt,
  now,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const { isActive } = useContext(WendaoPanelContext);
  const { syncTravelHero, heroState } = useWendaoState() ?? {};
  const pending = useRef(false);
  const midnight = hunt?.day
    ? Date.parse(hunt.day + 'T00:00:00Z') / 1000 + 86400
    : NaN;
  const expired = useWendaoNow((time) => (now ?? time) >= midnight);
  useEffect(() => {
    if (expired && isActive && !busy) syncTravelHero?.({ summary: true });
  }, [expired, isActive, busy, syncTravelHero]);

  // 缺失记录的快照不能当成一张可重新嗅探的空盘。
  if (!Number.isFinite(midnight) || !Array.isArray(hunt?.cells)) return null;
  const title = t('wendao.beastHunt.title');
  if (expired) {
    return (
      <section className='wd-beast-hunt' aria-label={title}>
        <h3>{title}</h3>
        <button
          type='button'
          className='wd-hunt-refresh'
          disabled={busy || heroState?.loading || !syncTravelHero}
          onClick={() => syncTravelHero?.({ summary: true })}
        >
          {heroState?.loading
            ? t('wendao.beastHunt.syncing')
            : t('wendao.beastHunt.refresh')}
        </button>
      </section>
    );
  }

  const { day, cells, remaining, limit, found, total } = hunt;
  const complete = found >= total;
  const locked = busy || complete || !remaining || typeof act !== 'function';
  const last = cells.at(-1);
  const labels = {
    hot: t('wendao.beastHunt.hot'),
    warm: t('wendao.beastHunt.warm'),
    cool: t('wendao.beastHunt.cool'),
    found: t('wendao.beastHunt.found'),
  };
  const cellLabel = (cell, state) =>
    t('wendao.beastHunt.cell', {
      row: Math.floor(cell / 4) + 1,
      col: (cell % 4) + 1,
      state,
    });
  const progress = t('wendao.beastHunt.progress', { found, total });

  return (
    <section className='wd-beast-hunt' aria-label={title}>
      <header>
        <h3>
          <PawPrint size={20} aria-hidden='true' />
          {title}
        </h3>
        <strong>{t('wendao.beastHunt.remaining', { remaining, limit })}</strong>
      </header>
      <div className='wd-hunt-body'>
        <div className='wd-hunt-guide'>
          <p>{t('wendao.beastHunt.rule')}</p>
          <div className='wd-hunt-legend'>
            {Object.entries(distances).map(([hint, steps]) => {
              const Icon = icons[hint];
              return (
                <span key={hint} className={`wd-hunt-${hint}`}>
                  <Icon size={15} aria-hidden='true' />
                  {labels[hint]} {steps}
                </span>
              );
            })}
          </div>
          <div className='wd-hunt-progress'>
            <span>{progress}</span>
            <div
              role='progressbar'
              aria-label={progress}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={found}
            >
              <i style={{ width: `${(found / total) * 100}%` }} />
            </div>
          </div>
        </div>
        <div className='wd-hunt-map' role='group' aria-label={title}>
          {landscape.map((tile, cell) => {
            const result = cells.find((item) => item.cell === cell);
            const hint = result?.hint;
            const Icon = icons[hint];
            const disabled = locked || !!result;
            return (
              <button
                type='button'
                key={cell}
                className={`wd-hunt-cell wd-hunt-${hint || 'hidden'}`}
                aria-label={cellLabel(
                  cell,
                  labels[hint] || t('wendao.beastHunt.sniff'),
                )}
                disabled={disabled}
                onClick={async () => {
                  if (disabled || pending.current) return;
                  pending.current = true;
                  try {
                    // 洞府 act 统一生成 request_id，网络重试沿用同号。
                    await act('beast_sniff', { cell, expected_day: day });
                  } finally {
                    pending.current = false;
                  }
                }}
              >
                {Icon ? (
                  <span className='wd-hunt-reveal'>
                    <Icon size={20} aria-hidden='true' />
                    {labels[hint]}
                  </span>
                ) : (
                  terrain[tile]
                )}
              </button>
            );
          })}
        </div>
        <div className='wd-hunt-result' role='status' aria-atomic='true'>
          {last && <strong>{cellLabel(last.cell, labels[last.hint])}</strong>}
          {last?.bonus && <b>{t('wendao.beastHunt.bonus')}</b>}
          {last?.herb > 0 && (
            <span>{t('wendao.beastHunt.herb', { n: last.herb })}</span>
          )}
          {last?.stone > 0 && (
            <span>{t('wendao.beastHunt.stone', { n: last.stone })}</span>
          )}
          {last?.capped && <span>{t('wendao.beastHunt.full')}</span>}
          {!remaining && !complete && (
            <span>{t('wendao.beastHunt.exhausted')}</span>
          )}
          {!last && <span>{t('wendao.beastHunt.bonusHint')}</span>}
        </div>
      </div>
      <div className='wd-hunt-reset'>{t('wendao.beastHunt.reset')}</div>
    </section>
  );
});

export default BeastHuntCard;
