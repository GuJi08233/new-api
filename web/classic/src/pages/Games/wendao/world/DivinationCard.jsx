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

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import './divination.css';

const lotCup = (
  <svg
    viewBox='0 0 80 96'
    width='72'
    height='86'
    fill='none'
    aria-hidden='true'
  >
    <circle cx='40' cy='45' r='34' stroke='var(--wd-gold)' opacity='.48' />
    <path
      d='M4 42h17m-10-5h16m30 19h20m-15 5h9'
      stroke='var(--wd-gold)'
      strokeLinecap='round'
    />
    <ellipse cx='40' cy='87' rx='23' ry='3.5' fill='var(--wd-line)' />
    <ellipse cx='40' cy='39' rx='23' ry='7' fill='#512f24' />
    <g stroke='#89582a' fill='#edc57f'>
      {[-22, -11, 0, 11, 22].map((angle, i) => (
        <g
          key={angle}
          transform={`rotate(${angle} 40 64) translate(0 ${[12, 6, 0, 9, 15][i]})`}
        >
          <rect x='36.5' y='4' width='7' height='56' rx='2' />
          <path d='M37 6h6v7h-6z' fill='#ae3929' stroke='none' />
          <path d='M40 17v6m0 2v3' />
        </g>
      ))}
    </g>
    <path
      d='M17 39q23 12 46 0l-5 42q-18 10-36 0z'
      fill='#933225'
      stroke='#692719'
    />
    <path d='M24 43l4 40 7 2-2-40z' fill='#ce5b3b' opacity='.65' />
    <path d='M55 43l-4 41 7-3 5-42z' fill='#6f221c' />
    <g stroke='#f2cb80' strokeWidth='1.6'>
      <path d='M18 41q22 11 44 0M19 46q21 10 42 0M22 76q18 9 36 0M23 80q17 9 34 0' />
      <path d='M40 53l11 12-11 12-11-12z' fill='#73261f' />
      <path d='M35 61h10m-10 4h4m2 0h4m-10 4h10' />
    </g>
  </svg>
);

const DailyDivinationCard = React.memo(function DailyDivinationCard({
  divination,
  stone,
  busy = false,
  error,
  onAction,
}) {
  const { t } = useTranslation();
  const [shake, setShake] = useState(0);
  if (!divination?.day) return null;

  const {
    day,
    lot,
    blessing,
    bonus,
    gift,
    rerolled,
    reroll_cost: cost,
  } = divination;
  const draw = lot === 0 && divination.can_draw;
  const reroll = lot > 0 && lot < 3 && !rerolled && divination.can_reroll;
  const short = reroll && stone < cost;
  const title = t('wendao.divination.title');

  return (
    <section className='wd-divination' aria-label={title}>
      <div className='wd-divination-art' aria-hidden='true'>
        <div key={shake} className={shake ? 'wd-divination-shake' : undefined}>
          {lotCup}
        </div>
      </div>
      <div className='wd-divination-content' aria-live='polite'>
        <div className='wd-divination-heading'>
          <strong>{title}</strong>
          {lot > 0 && (
            <span className='wd-divination-seal'>
              {t(`wendao.divination.lot.${lot}`)}
            </span>
          )}
          {rerolled === 1 && <small>{t('wendao.divination.rerolled')}</small>}
        </div>
        {draw && gift && (
          <span className='wd-divination-gift'>
            {t('wendao.divination.gift', gift)}
          </span>
        )}
        {lot > 0 && (
          <>
            <span className='wd-divination-verse'>
              {t(`wendao.divination.verse.${lot}`)}
            </span>
            <strong className='wd-divination-blessing'>
              {t(`wendao.divination.blessing.${blessing}`, { n: bonus })}
            </strong>
          </>
        )}
        {(draw || reroll) && (
          <button
            type='button'
            disabled={busy || short}
            onClick={() => {
              setShake((value) => value + 1);
              return onAction({
                action: draw ? 'divine_lot' : 'reroll_lot',
                expected_day: day,
              });
            }}
          >
            {draw
              ? t('wendao.divination.draw')
              : t('wendao.divination.reroll', { cost })}
          </button>
        )}
        {short && (
          <small>{t('wendao.divination.short', { n: cost - stone })}</small>
        )}
        {error && <span role='alert'>{error}</span>}
      </div>
    </section>
  );
});

export default DailyDivinationCard;
