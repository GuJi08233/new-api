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

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gearRows, gearSnapshotReader, ownGearField } from '../cave/text';
import GearRatingAdvisorPanel from './GearRatingAdvisorPanel';
import './gear_rating.css';

const BUILD_KEYS = ['burst', 'ward', 'flow'];
const RECOMMENDATION_KEYS = [
  'equip_empty_slot',
  'complete_2pc_set',
  'complete_4pc_set',
  'upgrade_lowest_slot',
  'all_optimal',
];

function meterValue(value, cap = 100) {
  if (typeof value !== 'number' && typeof value !== 'string') return 0;
  return Math.max(0, Math.min(cap, Number(value) || 0));
}

const GearRatingCard = React.memo(function GearRatingCard(props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const rating = ownGearField(props, 'rating');
  // Share one read with the advisor. Display fallbacks are not evidence of
  // empty slots or missing affixes in an incomplete snapshot.
  const value = useMemo(
    () =>
      Object.freeze({
        score: ownGearField(rating, 'score'),
        grade: ownGearField(rating, 'grade'),
        equipped_slots: ownGearField(rating, 'equipped_slots'),
        best_set_pieces: ownGearField(rating, 'best_set_pieces'),
        affix_coverage: ownGearField(rating, 'affix_coverage'),
        recommendation: ownGearField(rating, 'recommendation'),
      }),
    [rating],
  );
  const score = meterValue(value.score);
  const grade = ['S', 'A', 'B', 'C'].includes(value.grade) ? value.grade : 'C';
  const equippedSlots = meterValue(value.equipped_slots, 4);
  const bestSetPieces = meterValue(value.best_set_pieces, 4);
  const recommendation = RECOMMENDATION_KEYS.includes(value.recommendation)
    ? value.recommendation
    : 'equip_empty_slot';
  const buildsByKey = useMemo(() => {
    if (!expanded) return null;
    const read = gearSnapshotReader();
    const rows = gearRows(read(rating, 'builds'), BUILD_KEYS.length, read);
    const fits = Object.create(null);
    for (const row of rows ?? []) {
      const key = read(row, 'key');
      if (BUILD_KEYS.includes(key))
        fits[key] = meterValue(read(row, 'fit_pct'));
    }
    return Object.freeze(fits);
  }, [expanded, rating]);

  return (
    <section className='gear-rating-card' data-testid='gear-rating-card'>
      <div className='gear-rating-heading'>
        <div>
          <p className='gear-rating-kicker'>{t('wendao.gearRating.kicker')}</p>
          <h4>{t('wendao.gearRating.title')}</h4>
        </div>
        <div
          className={`gear-rating-seal is-${grade.toLowerCase()}`}
          data-testid='gear-rating-grade'
          aria-label={t('wendao.gearRating.grade', { grade })}
        >
          <svg viewBox='0 0 72 72' role='img' aria-hidden='true'>
            <path d='M36 3 45 8l11-1 5 10 9 7-3 11 3 11-9 7-5 10-11-1-9 5-9-5-11 1-5-10-9-7 3-11-3-11 9-7 5-10 11 1Z' />
            <circle cx='36' cy='36' r='23' />
            <text x='36' y='43' textAnchor='middle'>
              {grade}
            </text>
          </svg>
        </div>
      </div>

      <div className='gear-rating-score-line'>
        <strong data-testid='gear-rating-score'>{score}</strong>
        <span>{t('wendao.gearRating.scoreUnit')}</span>
        <span className='gear-rating-grade-label'>
          {t('wendao.gearRating.grade', { grade })}
        </span>
      </div>
      <div
        className='gear-rating-progress'
        role='progressbar'
        aria-label={t('wendao.gearRating.scoreLabel')}
        aria-valuemin='0'
        aria-valuemax='100'
        aria-valuenow={score}
      >
        <span style={{ width: `${score}%` }} />
      </div>

      <div className='gear-rating-diagnostics'>
        <span>
          {t('wendao.gearRating.slots', {
            equipped: equippedSlots,
          })}
        </span>
        <span>
          {t('wendao.gearRating.setPieces', {
            pieces: bestSetPieces,
          })}
        </span>
        <span>
          {t('wendao.gearRating.affixCoverage', {
            pct: meterValue(value.affix_coverage),
          })}
        </span>
      </div>

      <p
        className='gear-rating-recommendation'
        data-testid='gear-rating-recommendation'
      >
        <span aria-hidden='true'>✦</span>
        {t(`wendao.gearRating.recommendation.${recommendation}`)}
      </p>

      <GearRatingAdvisorPanel rating={value} />

      <button
        type='button'
        className='gear-rating-toggle'
        aria-expanded={expanded}
        data-testid='gear-rating-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <span>{t('wendao.gearRating.builds')}</span>
        <span aria-hidden='true'>{expanded ? '⌃' : '⌄'}</span>
      </button>
      {expanded && (
        <div className='gear-rating-builds' data-testid='gear-rating-builds'>
          {BUILD_KEYS.map((key) => {
            const fit = buildsByKey[key] ?? 0;
            return (
              <div className='gear-rating-build' key={key}>
                <div className='gear-rating-build-label'>
                  <span>{t(`wendao.gearRating.build.${key}`)}</span>
                  <strong>{fit}%</strong>
                </div>
                <div className='gear-rating-build-track' aria-hidden='true'>
                  <span style={{ width: `${fit}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});

export default GearRatingCard;
