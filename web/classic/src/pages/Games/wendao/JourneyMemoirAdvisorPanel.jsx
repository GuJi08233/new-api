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
import { deriveJourneyMemoirAdvisor } from './journey_memoir_advisor';
import './journey_memoir_advisor.css';

function milestoneGoal(report, t) {
  switch (report.next.id) {
    case 'tree':
      return t('wendao.memoir.treeGoal', { level: report.treeLevel });
    case 'relic':
      return t('games.wendao.journeyMemoirAdvisor.relic');
    case 'alchemy':
      return t('games.wendao.journeyMemoirAdvisor.alchemy');
    case 'beast':
      return t('games.wendao.journeyMemoirAdvisor.beast');
    case 'atlas':
      return t('games.wendao.journeyMemoirAdvisor.atlas');
    case 'sect':
      return t('games.wendao.journeyMemoirAdvisor.sect');
    case 'riddle':
      return t('games.wendao.journeyMemoirAdvisor.riddle');
    case 'alliance':
      return t('games.wendao.journeyMemoirAdvisor.alliance');
    case 'tower':
      return t('games.wendao.journeyMemoirAdvisor.tower');
  }
}

function MemoirReport({ report, t }) {
  if (!report)
    return <p>{t('games.wendao.journeyMemoirAdvisor.incomplete')}</p>;
  if (report.noHero) return <p>{t('wendao.memoir.noHero')}</p>;

  const { nodes, first, last, span, done, density, gaps, ahead, next } = report;
  const chapter = (node) => t(`wendao.memoir.chapter.${node.id}`);
  return (
    <>
      <div>
        <strong>
          {t('games.wendao.journeyMemoirAdvisor.progress', {
            done,
            total: nodes.length,
            percent: Math.round((100 * done) / nodes.length),
          })}
        </strong>
        <div className='wd-memoir-stamps' aria-hidden>
          {nodes.map((node) => (
            <span key={node.id} className={node.done ? 'is-reached' : ''}>
              {node.number}
            </span>
          ))}
        </div>
        <p>
          {span === 1
            ? t('games.wendao.journeyMemoirAdvisor.single', {
                name: chapter(first),
              })
            : t('games.wendao.journeyMemoirAdvisor.span', {
                first: chapter(first),
                last: chapter(last),
                n: span,
              })}
        </p>
        <p>
          {t('games.wendao.journeyMemoirAdvisor.density', {
            done,
            span,
            percent: density,
          })}
        </p>
      </div>
      {[
        [gaps, t('games.wendao.journeyMemoirAdvisor.gaps', { n: gaps.length })],
        [
          ahead,
          t('games.wendao.journeyMemoirAdvisor.ahead', { n: ahead.length }),
        ],
      ].map(([group, label]) =>
        group.length > 0 ? (
          <div key={group[0].id}>
            <strong>{label}</strong>
            <ul className='wd-memoir-missing'>
              {group.map((node) => (
                <li key={node.id}>
                  {node.number} · {chapter(node)}
                </li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
      <div className='wd-memoir-goal'>
        {next ? (
          <>
            <strong>
              {t('games.wendao.journeyMemoirAdvisor.next', {
                name: chapter(next),
              })}
            </strong>
            <p>{milestoneGoal(report, t)}</p>
          </>
        ) : (
          <strong>{t('games.wendao.journeyMemoirAdvisor.complete')}</strong>
        )}
      </div>
      <p className='wd-memoir-note'>
        {t('games.wendao.journeyMemoirAdvisor.readOnly')}
      </p>
    </>
  );
}

export const JourneyMemoirAdvisorPanel = React.memo(
  function JourneyMemoirAdvisorPanel({ memoir }) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    // Cache even a rejected snapshot across toggles and language changes.
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined) report = deriveJourneyMemoirAdvisor(memoir);
        return report;
      };
    }, [memoir]);

    return (
      <section
        className='wd-memoir-advisor'
        aria-labelledby={id + '-title'}
        data-testid='journey-memoir-advisor-panel'
      >
        <button
          type='button'
          aria-expanded={expanded}
          aria-controls={id}
          data-testid='journey-memoir-advisor-toggle'
          onClick={() => setExpanded((open) => !open)}
        >
          <BookOpenCheck size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.journeyMemoirAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-memoir-report'
              data-testid='journey-memoir-advisor-report'
            >
              <MemoirReport report={getReport()} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default JourneyMemoirAdvisorPanel;
