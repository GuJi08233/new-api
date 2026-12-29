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
import { ChevronDown, GraduationCap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveAllianceMentorAdvisor } from './alliance_mentor_advisor';
import './alliance_mentor_advisor.css';

function Study({ t, report }) {
  const { focus, expected, extra, gain, suggested, element, gap, bonusGap } =
    report;
  if (report.learned)
    return (
      <>
        <strong>{t('wendao.allianceMentor.learned')}</strong>
        {gain && (
          <span>
            {t('games.wendao.allianceMentorAdvisor.received')}{' '}
            {t('wendao.allianceMentor.reward', gain)}
          </span>
        )}
      </>
    );
  if (report.stockFull) return t('wendao.allianceMentor.full');
  if (gap) return t('games.wendao.allianceMentorAdvisor.limit', { gap });
  if (report.missingTeacher)
    return t('games.wendao.allianceMentorAdvisor.empty', {
      gap: report.missingTeacher,
    });
  if (!focus) return t('games.wendao.allianceMentorAdvisor.refresh');
  const choice = { element: t('wendao.allianceMentor.element.' + suggested) };
  return (
    <>
      {bonusGap > 0 && (
        <strong>
          {t('games.wendao.allianceMentorAdvisor.bonusLimit', {
            gap: bonusGap,
          })}
        </strong>
      )}
      <div className='sc-am-choice'>
        <strong>
          {focus.selected
            ? t('games.wendao.allianceMentorAdvisor.selected')
            : t('games.wendao.allianceMentorAdvisor.recommend')}{' '}
          <bdi>{focus.name}</bdi>
        </strong>
        <span>
          {suggested === element
            ? t('wendao.allianceMentor.learn', choice)
            : t('games.wendao.allianceMentorAdvisor.switch', choice)}
        </span>
        {expected.bonus_pct > 0 && (
          <b>{t('wendao.allianceMentor.bonus', { pct: expected.bonus_pct })}</b>
        )}
      </div>
      <span>
        {report.maximumOnly
          ? t('games.wendao.allianceMentorAdvisor.maximum')
          : t('games.wendao.allianceMentorAdvisor.expected')}{' '}
        {t('wendao.allianceMentor.reward', expected)}
      </span>
      {extra && (
        <span className='sc-am-extra'>
          {t('games.wendao.allianceMentorAdvisor.extra')}{' '}
          {t('wendao.allianceMentor.reward', extra)}
        </span>
      )}
      <span>
        {bonusGap
          ? t('games.wendao.allianceMentorAdvisor.rankNormal')
          : t('games.wendao.allianceMentorAdvisor.rank')}
      </span>
      <ol tabIndex={0}>
        {report.teachers.map((row) => (
          <li key={row.userId} aria-current={row.userId === focus.userId}>
            <bdi>{row.name}</bdi>
            <span>
              {t('wendao.allianceMentor.element.' + row.element)} →{' '}
              {t('wendao.allianceMentor.element.' + row.next)}
            </span>
            <span>
              {t('wendao.allianceMentor.learners', { n: row.learners })}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Teaching({ t, report }) {
  const { teaching, posted, wallFull } = report;
  if (!teaching) {
    if (posted) return t('games.wendao.allianceMentorAdvisor.gone');
    return wallFull
      ? t('games.wendao.allianceMentorAdvisor.wallFull')
      : t('games.wendao.allianceMentorAdvisor.refresh');
  }
  const pairing = {
    from: t('wendao.allianceMentor.element.' + teaching.from),
    next: t('wendao.allianceMentor.element.' + teaching.next),
  };
  return (
    <>
      <strong>
        {posted
          ? t('games.wendao.allianceMentorAdvisor.published', pairing)
          : t('games.wendao.allianceMentorAdvisor.publish', pairing)}
      </strong>
      {teaching.waiting && (
        <span>{t('games.wendao.allianceMentorAdvisor.waiting')}</span>
      )}
      <span>{t('games.wendao.allianceMentorAdvisor.gifts', teaching)}</span>
    </>
  );
}

function Report({ report, t }) {
  if (report.status === 'join')
    return t('games.wendao.allianceMentorAdvisor.join');
  if (report.status === 'stale')
    return t('games.wendao.allianceMentorAdvisor.stale');
  if (report.status !== 'ready')
    return t('games.wendao.allianceMentorAdvisor.refresh');
  return (
    <>
      <div className='sc-am-study'>
        <h5>
          {t('games.wendao.allianceMentorAdvisor.learnLeft', {
            remaining: report.learnRemaining,
          })}
        </h5>
        <Study t={t} report={report} />
      </div>
      <div className='sc-am-teach'>
        <h5>
          {t('games.wendao.allianceMentorAdvisor.postLeft', {
            remaining: report.postRemaining,
          })}
        </h5>
        <Teaching t={t} report={report} />
        {report.taught > 0 && report.feedback && (
          <strong>
            {t('wendao.allianceMentor.feedback', report.feedback)}
          </strong>
        )}
      </div>
      <span>{t('games.wendao.allianceMentorAdvisor.rules')}</span>
    </>
  );
}

const AllianceMentorAdvisorPanel = React.memo(
  function AllianceMentorAdvisorPanel({ snapshot, wall, busy }) {
    const { t } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const report = useMemo(
      () => (expanded ? deriveAllianceMentorAdvisor(snapshot, { wall }) : null),
      [expanded, snapshot, wall],
    );
    return (
      <section
        className='sc-alliance-mentor-advisor'
        data-testid='alliance-mentor-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='alliance-mentor-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          disabled={busy}
          onClick={() => setExpanded((open) => !open)}
        >
          <GraduationCap size={20} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.allianceMentorAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <div
              className='sc-am-report'
              data-testid='alliance-mentor-advisor-report'
            >
              <Report report={report} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default AllianceMentorAdvisorPanel;
