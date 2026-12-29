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

import React, { useId, useMemo, useState } from 'react';
import { ChartNoAxesColumnIncreasing, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ownGearField } from '../cave/text';
import { deriveGearRatingAdvisor } from './gear_rating_advisor';
import './gear_rating_advisor.css';

const rangeText = ({ min, max }) => min === max ? String(min) : `${min}–${max}`;

function GearRatingAdvice({ report, t }) {
  if (!report) return <p>{t('games.wendao.gearRatingAdvisor.unavailable')}</p>;
  const { nextGrade, gap, priorities, gains, missing } = report;
  return (
    <>
      <strong className='jn-gra-goal'>
        {gap === 0
          ? t('games.wendao.gearRatingAdvisor.complete')
          : !nextGrade
            ? t('games.wendao.gearRatingAdvisor.top', { gap })
            : t('games.wendao.gearRatingAdvisor.next', {
                grade: nextGrade,
                gap,
              })}
      </strong>
      {priorities.length > 0 && (
        <div className='jn-gra-priorities'>
          <h5>{t('games.wendao.gearRatingAdvisor.priority')}</h5>
          <ol>
            {priorities.map((key) => (
              <li key={key}>
                {t(`games.wendao.gearRatingAdvisor.tip.${key}`, {
                  empty: report.empty,
                  pct: report.coverage,
                  missing: missing && rangeText(missing),
                  pieces: report.nextSet,
                  need: report.needed,
                  gain: report.setGain,
                })}
              </li>
            ))}
          </ol>
          <p>{t('games.wendao.gearRatingAdvisor.order')}</p>
        </div>
      )}
      {gains && (
        <>
          <h5>{t('games.wendao.gearRatingAdvisor.potential')}</h5>
          <dl>
            {Object.entries(gains).map(([key, range]) => (
              <div key={key}>
                <dt>{t(`games.wendao.gearRatingAdvisor.term.${key}`)}</dt>
                <dd>+{rangeText(range)}</dd>
              </div>
            ))}
          </dl>
          <p>{t('games.wendao.gearRatingAdvisor.estimate')}</p>
        </>
      )}
      <p>{t('games.wendao.gearRatingAdvisor.rules')}</p>
      <p>{t('games.wendao.gearRatingAdvisor.affixes')}</p>
    </>
  );
}

const GearRatingAdvisorPanel = React.memo(function GearRatingAdvisorPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const rating = ownGearField(props, 'rating');
  // Reset the disclosure on a different snapshot without replacing its button.
  const [opened, setOpened] = useState(null);
  const expanded = opened !== null && Object.is(opened.rating, rating);
  if (opened && !expanded) setOpened(null);
  const getReport = useMemo(() => {
    let report;
    return () => {
      if (report === undefined) report = deriveGearRatingAdvisor(rating);
      return report;
    };
  }, [rating]);

  return (
    <section
      className='jn-gear-rating-advisor'
      data-testid='gear-rating-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='gear-rating-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setOpened(expanded ? null : { rating })}
      >
        <ChartNoAxesColumnIncreasing size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.gearRatingAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div className='jn-gra-report' data-testid='gear-rating-advisor-report'>
            <GearRatingAdvice report={getReport()} t={t} />
            <p className='jn-gra-note'>
              {t('games.wendao.gearRatingAdvisor.readOnly')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
});

export default GearRatingAdvisorPanel;
