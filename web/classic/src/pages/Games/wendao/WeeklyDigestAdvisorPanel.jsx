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
import { BookOpenCheck, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveWeeklyDigestAdvisor } from './weekly_digest_advisor';
import './weekly_digest_advisor.css';

function observation(item, t) {
  switch (item.kind) {
    case 'tower':
      return t('games.wendao.weeklyDigestAdvisor.tower', {
        floor: item.floor,
        best: item.best,
      });
    case 'alliance':
      return t('games.wendao.weeklyDigestAdvisor.alliance', {
        attacks: item.attacks,
        damage: item.damage,
      });
    case 'noFloor':
      return t('games.wendao.weeklyDigestAdvisor.noFloor');
    case 'behind':
      return t('games.wendao.weeklyDigestAdvisor.behind', { n: item.n });
    case 'noAttack':
      return t('games.wendao.weeklyDigestAdvisor.noAttack');
    case 'roadTier':
      return t('games.wendao.weeklyDigestAdvisor.roadTier', {
        tier: item.tier,
        n: item.n,
      });
  }
  const label = {
    activity: t('games.wendao.weeklyDigestAdvisor.today'),
    road: t('games.wendao.weeklyDigestAdvisor.month'),
    codex: t('games.wendao.weeklyDigestAdvisor.collection'),
  }[item.kind];
  return item.done === item.total
    ? t('games.wendao.weeklyDigestAdvisor.complete', {
        label,
        done: item.done,
        total: item.total,
      })
    : t('games.wendao.weeklyDigestAdvisor.remaining', {
        label,
        done: item.done,
        total: item.total,
        n: item.total - item.done,
      });
}

function nextStep(item, t) {
  switch (item.kind) {
    case 'climb':
      return t('games.wendao.weeklyDigestAdvisor.climb', { best: item.best });
    case 'attack':
      return t('games.wendao.weeklyDigestAdvisor.attack');
    case 'activity':
      return t('games.wendao.weeklyDigestAdvisor.activity');
    case 'road':
      return t('games.wendao.weeklyDigestAdvisor.road');
    case 'codex':
      return t('games.wendao.weeklyDigestAdvisor.codex');
    case 'unlock':
      return t('games.wendao.weeklyDigestAdvisor.unlock');
    case 'maintain':
      return t('games.wendao.weeklyDigestAdvisor.maintain');
  }
}

function WeeklyReview({ getReport, t }) {
  const { highlights, gaps, priorities } = getReport();
  if (!priorities.length) {
    return <p>{t('games.wendao.weeklyDigestAdvisor.incomplete')}</p>;
  }
  return (
    <>
      <h3>{t('games.wendao.weeklyDigestAdvisor.highlights')}</h3>
      {highlights.length ? (
        <ul>
          {highlights.map((item) => (
            <li key={item.kind}>{observation(item, t)}</li>
          ))}
        </ul>
      ) : (
        <p>{t('games.wendao.weeklyDigestAdvisor.noHighlights')}</p>
      )}
      <h3 className='wd-digest-gaps'>
        {t('games.wendao.weeklyDigestAdvisor.gaps')}
      </h3>
      {gaps.length ? (
        <ul>
          {gaps.map((item) => (
            <li key={item.kind}>{observation(item, t)}</li>
          ))}
        </ul>
      ) : (
        <p>{t('games.wendao.weeklyDigestAdvisor.noGaps')}</p>
      )}
      <h3>{t('games.wendao.weeklyDigestAdvisor.priorities')}</h3>
      <ol>
        {priorities.map((item) => (
          <li key={item.kind}>{nextStep(item, t)}</li>
        ))}
      </ol>
    </>
  );
}

export const WeeklyDigestAdvisorPanel = React.memo(
  function WeeklyDigestAdvisorPanel({ digest }) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    // Keep the first reading through language changes and collapse/reopen.
    const getReport = useMemo(() => {
      let report;
      return () => (report ??= deriveWeeklyDigestAdvisor(digest));
    }, [digest]);

    return (
      <section
        className='wd-weekly-digest-advisor'
        data-testid='weekly-digest-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          aria-expanded={expanded}
          aria-controls={id}
          data-testid='weekly-digest-advisor-toggle'
          onClick={() => setExpanded((open) => !open)}
        >
          <BookOpenCheck size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.weeklyDigestAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-digest-review'
              data-testid='weekly-digest-advisor-report'
            >
              <WeeklyReview getReport={getReport} t={t} />
              <p className='wd-digest-note'>
                {t('games.wendao.weeklyDigestAdvisor.readOnly')}
              </p>
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default WeeklyDigestAdvisorPanel;
