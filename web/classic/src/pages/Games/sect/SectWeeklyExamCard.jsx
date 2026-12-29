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
import { getResourceNames } from './text';
import SectWeeklyExamAdvisorPanel from './SectWeeklyExamAdvisorPanel';
import './sect_weekly_exam.css';

const subjects = ['garden', 'study', 'patrol', 'alchemy', 'affairs'];
const resources = ['stone', 'herb', 'ore', 'rep', 'essence'];
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

function validExamTier(tier, index) {
  if (
    tier?.tier !== index ||
    !positiveInteger(tier.threshold) ||
    tier.threshold > 100 ||
    typeof tier.claimed !== 'boolean' ||
    typeof tier.claimable !== 'boolean' ||
    !tier.reward
  ) {
    return false;
  }
  return (
    resources.some((key) => positiveInteger(tier.reward[key])) &&
    resources.every((key) => {
      const amount = tier.reward[key];
      return amount === undefined || amount === 0 || positiveInteger(amount);
    })
  );
}

const mountainGate = (
  <svg className='sc-exam-gate' viewBox='0 0 64 60' aria-hidden='true'>
    <circle cx='39' cy='14' r='10' fill='var(--wd-gold, #b07a22)' />
    <path
      fill='currentColor'
      opacity='.2'
      d='M0 51 15 18l7 9L33 9l9 20 8-8 14 30Z'
    />
    <g stroke='currentColor' strokeWidth='2.5' strokeLinejoin='round'>
      <path
        fill='var(--wd-paper, #f5f0e5)'
        d='M15 48V24l7-7h20l7 7v24zM11 48h42l4 6H7Z'
      />
      <path fill='none' d='M21 29h22M21 35h13M21 41h9' />
    </g>
    <path fill='var(--wd-red, #a13528)' d='M37 34h7v8h-7z' />
  </svg>
);

const SectWeeklyExamCard = React.memo(function SectWeeklyExamCard({
  exam,
  expired,
  busy,
  act,
}) {
  const { t, i18n } = useTranslation();
  // Remove expired scores and controls while the Monday refresh is pending.
  // Keep the keyed summary mounted so keyboard focus survives the round trip.
  if (expired) {
    return (
      <section className='sc-exam-refresh' aria-busy='true'>
        <SectWeeklyExamAdvisorPanel key='advisor' exam={null} weekKey='' />
      </section>
    );
  }
  if (
    typeof exam?.week !== 'string' ||
    !/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(exam.week) ||
    !positiveInteger(exam.reset_at) ||
    exam.clock_stale ||
    !Number.isSafeInteger(exam.perfect_weeks) ||
    exam.perfect_weeks < 0 ||
    !Number.isInteger(exam.score) ||
    exam.score < 0 ||
    exam.score > 100 ||
    !Array.isArray(exam.sources) ||
    exam.sources.length !== subjects.length ||
    !exam.sources.every(
      (source, i) =>
        source?.key === subjects[i] &&
        positiveInteger(source.each) &&
        positiveInteger(source.max_points) &&
        Number.isSafeInteger(source.points) &&
        source.points >= 0 &&
        source.points <= source.max_points,
    ) ||
    !Array.isArray(exam.tiers) ||
    exam.tiers.length !== 3 ||
    !exam.tiers.every(validExamTier) ||
    !Array.isArray(exam.milestones) ||
    exam.milestones.length !== 3 ||
    !exam.milestones.every(positiveInteger)
  ) {
    return null;
  }
  const {
    week,
    score,
    sources,
    tiers,
    milestones,
    perfect_weeks: perfect,
  } = exam;
  const names = getResourceNames(t);

  return (
    <section
      className='sc-exam'
      lang={i18n.resolvedLanguage}
      aria-label={t('wendao.sectWeeklyExam.title')}
    >
      <header className='sc-exam-head'>
        {mountainGate}
        <div>
          <h4>{t('wendao.sectWeeklyExam.title')}</h4>
          <small>
            {week} · {t('wendao.sectWeeklyExam.reset')}
          </small>
        </div>
        <div className='sc-exam-score' role='status'>
          <small>{t('wendao.sectWeeklyExam.score')}</small>
          <strong>{score}</strong> / 100
        </div>
      </header>
      <p>{t('wendao.sectWeeklyExam.rule', { n: sources[0].each })}</p>
      <div className='sc-exam-sources'>
        {sources.map(({ key, points, max_points: max }) => {
          const label = t(`wendao.sectWeeklyExam.${key}`);
          return (
            <div key={key}>
              <span>{label}</span>
              <div
                className='sc-exam-track'
                role='progressbar'
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={max}
                aria-valuenow={points}
              >
                <span style={{ transform: `scaleX(${points / max})` }} />
              </div>
              <b>
                {points} / {max}
              </b>
            </div>
          );
        })}
      </div>
      <div className='sc-exam-tiers'>
        {tiers.map(({ tier, threshold, reward, claimed, claimable, full }) => {
          const locked = score < threshold;
          const disabled = busy || claimed || locked || full || !claimable;
          const points = t('wendao.sectWeeklyExam.points', { n: threshold });
          const label = claimed
            ? t('wendao.sectWeeklyExam.claimed')
            : locked
              ? t('wendao.sectWeeklyExam.short', { n: threshold - score })
              : full
                ? t('wendao.sectWeeklyExam.full')
                : t('wendao.sectWeeklyExam.claim');
          return (
            <div key={tier} className='sc-exam-tier'>
              <strong>{points}</strong>
              <div className='sc-exam-rewards'>
                {resources.map((key) =>
                  reward[key] > 0 ? (
                    <span key={key}>
                      {names[key]} +{reward[key]}
                    </span>
                  ) : null,
                )}
              </div>
              <button
                type='button'
                disabled={disabled}
                aria-label={`${points} · ${label}`}
                onClick={() => {
                  if (!disabled)
                    act('weekly_exam_claim', { tier, expected_week: week });
                }}
              >
                {label}
              </button>
            </div>
          );
        })}
      </div>
      <footer className='sc-exam-honors'>
        <strong>
          {t('wendao.sectWeeklyExam.perfectWeeks', { n: perfect })}
        </strong>
        {milestones.map((weeks, i) => {
          const earned = perfect >= weeks;
          return (
            <span key={weeks} className={earned ? 'is-earned' : ''}>
              <b
                role='img'
                aria-label={
                  earned
                    ? t('wendao.sectWeeklyExam.earned')
                    : t('wendao.sectWeeklyExam.locked')
                }
              >
                {earned ? '✓' : '◇'}
              </b>
              {t(`wendao.sectWeeklyExam.seal${i}`, { n: weeks })}
            </span>
          );
        })}
      </footer>
      <SectWeeklyExamAdvisorPanel key='advisor' exam={exam} weekKey={week} />
    </section>
  );
});

export default SectWeeklyExamCard;
