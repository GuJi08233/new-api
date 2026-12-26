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

import React, { useId, useMemo, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { discipleName, getOfficerText } from './text';
import { deriveOfficersAdvisor } from './officers_advisor';
import './officers_advisor.css';

function personLabel(person, language, t) {
  const name = discipleName(person.name, language).trim() || `#${person.id}`;
  return t('games.wendao.officersAdvisor.person', {
    name,
    score: person.score ?? '—',
  });
}

function Seat({ row, name, metrics, language, t }) {
  const { current, recommended, active, suspended, incomplete, vacant } = row;
  const retained = active && recommended?.id === current?.id && !incomplete;
  let status = t('games.wendao.officersAdvisor.replace');
  if (incomplete) status = t('games.wendao.officersAdvisor.incomplete');
  else if (vacant) status = t('games.wendao.officersAdvisor.vacant');
  else if (retained) status = t('games.wendao.officersAdvisor.best');
  else if (suspended && !recommended)
    status = t('games.wendao.officersAdvisor.paused');

  return (
    <li data-post={row.post}>
      <div className='sc-officers-advisor-line'>
        <strong>{name}</strong>
        <span
          className={
            retained ? 'sc-officers-advisor-good' : 'sc-officers-advisor-alert'
          }
        >
          {status}
        </span>
      </div>
      {current && (
        <p>
          {suspended
            ? t('games.wendao.officersAdvisor.suspended')
            : t('games.wendao.officersAdvisor.current')}{' '}
          {personLabel(current, language, t)}
        </p>
      )}
      {recommended && !retained && (
        <strong className='sc-officers-advisor-good'>
          {t('games.wendao.officersAdvisor.recommend')}{' '}
          {personLabel(recommended, language, t)}
        </strong>
      )}
      {vacant && !recommended && (
        <p>{t('games.wendao.officersAdvisor.wait')}</p>
      )}
      {Object.entries(metrics).map(([key, label]) => {
        const unit = key === 'alchemy_score' ? '' : '%';
        const value = row.bonus[key] ?? (incomplete ? null : 0);
        return (
          <div
            className='sc-officers-advisor-line sc-officers-advisor-effect'
            key={key}
          >
            <span>{label}</span>
            <span>
              {value === null ? '—' : `${value}${unit}`}
              {row.delta[key] > 0 && (
                <>
                  {' → '}
                  {row.proposed[key]}
                  {unit}{' '}
                  <b className='sc-officers-advisor-good'>
                    (+{row.delta[key]}
                    {unit})
                  </b>
                </>
              )}
            </span>
          </div>
        );
      })}
    </li>
  );
}

function Report({ report, language, t }) {
  const { unlocked, total, active, vacancies, slots, priorities } = report;
  const posts = getOfficerText(t);
  const metrics = {
    teaching: { teaching_pct: t('games.wendao.officersAdvisor.cultivation') },
    alchemy: {
      alchemy_score: t('games.wendao.officersAdvisor.quality'),
      alchemy_disc: t('games.wendao.officersAdvisor.discount'),
    },
    garden: {
      garden_time_pct: t('games.wendao.officersAdvisor.growth'),
      garden_yield: t('games.wendao.officersAdvisor.yield'),
    },
    guardian: {
      mission_pct: t('games.wendao.officersAdvisor.mission'),
      combat_pct: t('games.wendao.officersAdvisor.combat'),
    },
  };
  return (
    <>
      <strong>
        {t('games.wendao.officersAdvisor.summary', {
          unlocked,
          total,
          active,
          vacancies,
        })}
      </strong>
      <p>{t('games.wendao.officersAdvisor.unlock')}</p>
      {unlocked > 0 && (
        <>
          {priorities.length > 0 && (
            <strong className='sc-officers-advisor-good'>
              {t('games.wendao.officersAdvisor.priority', {
                posts: priorities
                  .map(({ post }) => posts[post].name)
                  .join(' · '),
              })}
            </strong>
          )}
          <p>{t('games.wendao.officersAdvisor.comparison')}</p>
          <ul>
            {slots.map((row) => (
              <Seat
                key={row.post}
                row={row}
                name={posts[row.post].name}
                metrics={metrics[row.post]}
                language={language}
                t={t}
              />
            ))}
          </ul>
          <p>{t('games.wendao.officersAdvisor.eligibility')}</p>
          <p>{t('games.wendao.officersAdvisor.strategy')}</p>
          {priorities.length > 0 && (
            <p>{t('games.wendao.officersAdvisor.transfer')}</p>
          )}
        </>
      )}
    </>
  );
}

const OfficersAdvisorPanel = React.memo(function OfficersAdvisorPanel(props) {
  const { t, i18n } = useTranslation();
  const [expanded, toggle] = useReducer((open) => !open, false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveOfficersAdvisor(props) : null),
    [expanded, props],
  );
  return (
    <section
      className='sc-officers-advisor'
      data-testid='officers-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='officers-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={toggle}
      >
        <span aria-hidden='true'>🏛️</span>
        <strong id={id + '-title'}>
          {t('games.wendao.officersAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div
            className='sc-officers-advisor-body'
            data-testid='officers-advisor-report'
          >
            <Report
              report={report}
              language={i18n.resolvedLanguage || i18n.language}
              t={t}
            />
          </div>
        )}
      </div>
    </section>
  );
});

export default OfficersAdvisorPanel;
