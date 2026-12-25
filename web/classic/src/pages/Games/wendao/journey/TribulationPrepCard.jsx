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
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './tribulation_prep.css';

const tipTargets = new Map([
  ['steady', 'tribulation'],
  ['heal', 'tribulation'],
  ['stone', 'tribulation'],
  ['spring', 'rooms'],
  ['brew', 'alchemy'],
  ['gather', 'map'],
]);

const destinations = {
  rooms: { part: 'cave', view: 'rooms' },
  alchemy: { part: 'sect', tab: 'alchemy' },
  map: { part: 'journey', tab: 'map' },
};

const TribulationPrepCard = React.memo(function TribulationPrepCard({
  prep,
  wardBonus,
  busy,
  waiting,
  onPrepare,
  onGo,
}) {
  const { t } = useTranslation();
  if (!prep) return null;

  const { realm, strike, grade, complete, locked, resistance } = prep;
  if (
    !complete &&
    (!Number.isInteger(realm) ||
      realm < 1 ||
      realm > 6 ||
      !Number.isInteger(strike) ||
      strike < 1 ||
      strike > 3 ||
      !Number.isFinite(prep.readiness))
  )
    return null;
  const readiness = Math.min(100, Math.max(0, prep.readiness));
  const title = t('wendao.tribulationPrep.title');
  // 只让已知建议进入导航和面板内的焦点选择器，忽略不匹配的旧响应。
  const tips = Array.isArray(prep.tips)
    ? prep.tips
        .filter((tip) => tip?.target && tipTargets.get(tip.key) === tip.target)
        .slice(0, 3)
    : [];

  return (
    <section className='jn-prep' aria-label={title} data-grade={grade}>
      <div className='jn-prep-heading'>
        <strong>{title}</strong>
        <span className='jn-prep-grade'>
          {t('wendao.tribulationPrep.grade', { grade })}
        </span>
      </div>
      {complete ? (
        <strong className='jn-prep-complete' role='status'>
          <ShieldCheck size={20} aria-hidden />
          {t('wendao.tribulationPrep.complete')}
        </strong>
      ) : (
        <>
          <div className='jn-prep-forecast'>
            <svg
              className='jn-prep-dial'
              viewBox='0 0 88 88'
              role='meter'
              aria-label={t('wendao.tribulationPrep.readiness')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={readiness}
              aria-valuetext={`${readiness}%`}
            >
              <circle cx='44' cy='44' r='37' />
              <circle
                cx='44'
                cy='44'
                r='37'
                transform='rotate(-90 44 44)'
                pathLength='100'
                strokeDasharray='100'
                strokeDashoffset={100 - readiness}
              />
              <text x='44' y='50' textAnchor='middle'>
                {readiness}%
              </text>
            </svg>
            <div>
              <strong>{t(`wendao.tribulation.realm.${realm}`)}</strong>
              <div>{t(`wendao.tribulation.strike.${strike}`)}</div>
              <span>{t('wendao.tribulationPrep.readiness')}</span>
              {resistance > 0 && (
                <div className='jn-prep-ward'>
                  {t('wendao.tribulationPrep.resistance', { n: resistance })}
                </div>
              )}
              {locked && <p>{t('wendao.tribulationPrep.locked')}</p>}
            </div>
          </div>
          <div className='jn-prep-margins'>
            {[
              [t('wendao.tribulationPrep.hp'), prep.hp_margin, prep.hp_cap],
              [
                t('wendao.tribulationPrep.defense'),
                prep.defense_margin,
                prep.defense_cap,
              ],
            ].map(([label, value, cap]) => (
              <div key={label}>
                <span>{label}</span>
                <b>
                  {value}/{cap}
                </b>
                <meter aria-label={label} min={0} max={cap} value={value} />
              </div>
            ))}
          </div>
          <p>{t('wendao.tribulationPrep.rule')}</p>
          {!locked &&
            tips.map(({ key, target, n }) => {
              const local = target === 'tribulation';
              const route = destinations[target];
              return (
                <button
                  key={key}
                  type='button'
                  className='jn-prep-tip'
                  disabled={busy || (local ? waiting || !onPrepare : !onGo)}
                  onClick={() => (local ? onPrepare(key) : onGo(route))}
                >
                  {t(`wendao.tribulationPrep.tip.${key}`, {
                    n,
                    bonus: wardBonus,
                  })}
                  <ChevronRight size={16} aria-hidden />
                </button>
              );
            })}
        </>
      )}
    </section>
  );
});

export default TribulationPrepCard;
