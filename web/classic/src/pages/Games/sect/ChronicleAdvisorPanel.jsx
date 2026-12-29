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
import { ChevronDown, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveChronicleAdvisor } from './chronicle_advisor';
import { getChronicleText } from './text';
import './chronicle_advisor.css';

function utcDate(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function EventReview({ report, t }) {
  const { total, activity, latest, counts, undated, milestones } = report;
  if (total === null)
    return <p>{t('games.wendao.chronicleAdvisor.missing')}</p>;
  if (!total) return <p>{t('games.wendao.chronicleAdvisor.empty')}</p>;

  const groups = {
    construction: t('games.wendao.chronicleAdvisor.construction'),
    roster: t('games.wendao.chronicleAdvisor.roster'),
    training: t('games.wendao.chronicleAdvisor.training'),
    journeys: t('games.wendao.chronicleAdvisor.journeys'),
    contests: t('games.wendao.chronicleAdvisor.contests'),
    trade: t('games.wendao.chronicleAdvisor.trade'),
    stories: t('games.wendao.chronicleAdvisor.stories'),
  };
  const highlights = {
    path_found: t('games.wendao.chronicleAdvisor.founded'),
    realm: t('games.wendao.chronicleAdvisor.breakthrough'),
    mission: t('games.wendao.chronicleAdvisor.mission'),
    tournament: t('games.wendao.chronicleAdvisor.champion'),
    arena: t('games.wendao.chronicleAdvisor.arena'),
  };
  return (
    <>
      <div className='sc-cha-overview'>
        <strong>
          {t('games.wendao.chronicleAdvisor.total', { n: total })}
        </strong>
        {activity && (
          <>
            <p>
              {t('games.wendao.chronicleAdvisor.recent', {
                n: activity.recent,
                days: activity.activeDays,
              })}
            </p>
            <p>
              {t('games.wendao.chronicleAdvisor.compare', {
                date: utcDate(activity.day * 86400),
                today: activity.today,
                yesterday: activity.yesterday,
                delta:
                  activity.delta > 0 ? '+' + activity.delta : activity.delta,
              })}
            </p>
          </>
        )}
        {latest && (
          <p>
            {t('games.wendao.chronicleAdvisor.latest', {
              date: utcDate(latest.at),
              group: groups[latest.group],
            })}
          </p>
        )}
        {undated > 0 && (
          <p>{t('games.wendao.chronicleAdvisor.undated', { n: undated })}</p>
        )}
      </div>
      <ul className='sc-cha-counts'>
        {Object.keys(groups).map(
          (key) =>
            counts[key] && (
              <li key={key}>
                <span>{groups[key]}</span>
                <strong>{counts[key]}</strong>
                <span
                  aria-hidden
                  className='sc-cha-bar'
                  style={{ width: (100 * counts[key]) / total + '%' }}
                />
              </li>
            ),
        )}
      </ul>
      {milestones.length > 0 && (
        <div>
          <h5>{t('games.wendao.chronicleAdvisor.milestones')}</h5>
          <ul className='sc-cha-dates'>
            {milestones.map(({ kind, at }) => (
              <li key={kind}>
                <span>{highlights[kind]}</span>
                <time>{utcDate(at)}</time>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className='sc-cha-note'>{t('games.wendao.chronicleAdvisor.scope')}</p>
    </>
  );
}

function StoryGuide({ report, t }) {
  const { recorded, stories } = report;
  const visible = stories.filter((story) => recorded !== null || story.pending);
  if (!visible.length) return null;
  const meta = getChronicleText(t);
  const clues = {
    herbal_codex: t('games.wendao.chronicleAdvisor.herbal'),
    ancient_sword: t('games.wendao.chronicleAdvisor.sword'),
    spirit_orphan: t('games.wendao.chronicleAdvisor.orphan'),
  };
  return (
    <div>
      <h5>
        {recorded == null
          ? t('弟子奇遇')
          : t('games.wendao.chronicleAdvisor.progress', { n: recorded })}
      </h5>
      <ul className='sc-cha-stories'>
        {visible.map(({ key, pending, inscribed, choice }) => (
          <li key={key}>
            <strong>{meta[key].name}</strong>
            {inscribed ? (
              <p>
                {t('games.wendao.chronicleAdvisor.inscribed')}
                {choice && ' · ' + meta[key].choices[choice].label}
              </p>
            ) : (
              <p>
                {pending
                  ? t('games.wendao.chronicleAdvisor.pending')
                  : clues[key]}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const ChronicleAdvisorPanel = React.memo(function ChronicleAdvisorPanel({
  sect,
  utcDay,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveChronicleAdvisor(sect, utcDay) : null),
    [expanded, sect, utcDay],
  );
  return (
    <section
      className='sc-chronicle-advisor'
      data-testid='chronicle-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='chronicle-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <ScrollText size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.chronicleAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div hidden={!expanded} id={id}>
        {report && (
          <div className='sc-cha-report' data-testid='chronicle-advisor-report'>
            <EventReview report={report} t={t} />
            <StoryGuide report={report} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default ChronicleAdvisorPanel;
