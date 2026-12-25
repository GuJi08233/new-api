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
import './alchemy_hearth.css';

const FLAMES = {
  gentle: 'wendao.hearth.gentle',
  steady: 'wendao.hearth.steady',
  fierce: 'wendao.hearth.fierce',
};
const CLUES = {
  dew: 'wendao.hearth.clue.dew',
  jade: 'wendao.hearth.clue.jade',
  sun: 'wendao.hearth.clue.sun',
};
const GRADES = {
  perfect: 'wendao.hearth.perfect',
  good: 'wendao.hearth.good',
  mild: 'wendao.hearth.mild',
};

const HearthVessel = (
  <svg className='sc-hearth-vessel' viewBox='0 0 80 80' aria-hidden='true'>
    <circle cx='40' cy='40' r='35' fill='var(--wd-gold-soft)' />
    <g stroke='#92652e' strokeWidth='2' strokeLinejoin='round'>
      <path
        d='M25 37C6 8 2 43 22 43M55 37C74 8 78 43 58 43'
        fill='none'
        strokeWidth='4'
      />
      <path d='M23 54L19 68H25L32 58M57 54L61 68H55L48 58' fill='#856138' />
      <path
        d='M20 30C21 40 10 40 18 53C26 65 54 65 62 53C70 40 59 40 60 30Z'
        fill='#31544e'
      />
      <path
        d='M18 45Q40 55 62 45M23 37Q40 42 57 37'
        fill='none'
        stroke='#9eaf90'
      />
      <path d='M18 30Q22 21 40 20Q58 21 62 30Z' fill='#57726a' />
      <circle cx='40' cy='17' r='4' fill='#e5ba68' />
      <path d='M15 29H65V33H15Z' fill='#e5ba68' />
      <path d='M40 37L49 46L40 55L31 46Z' fill='#c99b53' />
    </g>
    <path d='M40 41L45 46L40 51L35 46Z' fill='#743725' />
    <path
      d='M39 75C23 71 36 62 33 56Q38 58 39 64Q43 60 43 54C56 69 47 74 39 75Z'
      fill='var(--heat)'
    />
    <path d='M40 75Q34 72 41 65Q48 72 40 75' fill='#ffe69e' />
  </svg>
);

function HearthRewards({ herb, stone, exp }) {
  const { t } = useTranslation();
  return (
    <>
      {herb > 0 && <span>{t('wendao.hearth.herb', { n: herb })}</span>}
      {stone > 0 && <span>{t('wendao.hearth.stone', { n: stone })}</span>}
      {exp > 0 && (
        <span>{t('wendao.hearth.exp', { n: Number(exp.toPrecision(4)) })}</span>
      )}
    </>
  );
}

const AlchemyHearthCard = ({ hearth, busy, act }) => {
  const { t } = useTranslation();
  if (!hearth?.day) return null;
  const { remaining, limit, resonance, goal, last, claimed, gift } = hearth;
  const disabled = busy || !(remaining > 0);
  const tune = (flame) => {
    if (disabled) return;
    act('hearth_tune', { flame, expected_day: hearth.day });
  };

  return (
    <section
      className='sc-hearth'
      data-flame={last?.flame}
      aria-label={t('wendao.hearth.title')}
    >
      <header className='sc-hearth-head'>
        {HearthVessel}
        <div>
          <div className='sc-hearth-row'>
            <h4>{t('wendao.hearth.title')}</h4>
            <span className='sc-hearth-turns'>
              {t('wendao.hearth.turns', { remaining, limit })}
            </span>
          </div>
          <p className='sc-hearth-clue'>{t(CLUES[hearth.clue])}</p>
          <p>{t('wendao.hearth.reset')}</p>
        </div>
      </header>

      <div className='sc-hearth-temperature' aria-hidden='true'>
        {last && <i />}
      </div>
      <div className='sc-hearth-flames'>
        {Object.entries(FLAMES).map(([flame, key]) => (
          <button
            type='button'
            key={flame}
            data-flame={flame}
            className={last?.flame === flame ? 'is-last' : undefined}
            disabled={disabled}
            onClick={() => tune(flame)}
          >
            <svg width='16' height='19' viewBox='0 0 16 19' aria-hidden='true'>
              <path
                fill='var(--heat)'
                d='M8 18C-2 18-1 9 5 5Q4 9 7 9Q10 6 8 0C18 8 18 18 8 18Z'
              />
              <path fill='var(--wd-paper)' d='M8 17Q3 16 8 10Q14 16 8 17Z' />
            </svg>
            {t(key)}
          </button>
        ))}
      </div>

      <div role='status' aria-atomic='true'>
        {last ? (
          <div className='sc-hearth-row sc-hearth-feedback'>
            <strong>
              {t(FLAMES[last.flame])} · {t(GRADES[last.grade])}
            </strong>
            {last.offset !== 0 && (
              <span>
                {last.offset < 0
                  ? t('wendao.hearth.cold')
                  : t('wendao.hearth.hot')}
              </span>
            )}
            <span>{t('wendao.hearth.points', { n: last.points })}</span>
            <HearthRewards herb={last.herb} exp={last.exp} />
          </div>
        ) : (
          <p className='sc-hearth-feedback'>{t('wendao.hearth.rule')}</p>
        )}
        <div className='sc-hearth-row sc-hearth-progress'>
          <strong>{t('wendao.hearth.resonance', { n: resonance })}</strong>
          <div
            className='sc-hearth-track'
            role='progressbar'
            aria-label={t('wendao.hearth.gift')}
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={Math.min(resonance, goal)}
          >
            {Array.from({ length: goal }, (_, i) => (
              <i key={i} className={i < resonance ? 'is-lit' : undefined} />
            ))}
          </div>
        </div>
        <div
          className={`sc-hearth-row sc-hearth-gift${claimed ? ' is-claimed' : ''}`}
        >
          <strong>{t('wendao.hearth.gift')}</strong>
          <span>
            {claimed
              ? t('wendao.hearth.claimed')
              : remaining > 0
                ? t('wendao.hearth.goal', { n: goal })
                : t('wendao.hearth.missed')}
          </span>
          {(remaining > 0 || claimed) && (
            <HearthRewards
              herb={gift?.herb}
              stone={gift?.stone}
              exp={hearth.gift_exp}
            />
          )}
        </div>
      </div>
    </section>
  );
};

export default AlchemyHearthCard;
