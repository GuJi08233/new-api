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
import { getRelicText } from '../../dungeon/text';
import { getChapterText, getNodeText } from '../journey/text';
import { deriveTalismanCodexAdvisor } from './talisman_codex_advisor';
import './talisman_codex_advisor.css';

function CollectionReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.talismanCodexAdvisor.empty')}</p>;

  const { collected, total, missing, milestone, priority, ranks, study } =
    report;
  const relics = getRelicText(t);
  const nodes = getNodeText(t);
  const chapters = getChapterText(t);
  const chapter =
    milestone && milestone.chapter < chapters.length
      ? chapters[milestone.chapter].place
      : null;
  const name = (id) => (Object.hasOwn(relics, id) ? relics[id].name : id);

  return (
    <>
      <dl className='wd-tca-counts'>
        <div>
          <dt>{t('games.wendao.talismanCodexAdvisor.collected')}</dt>
          <dd>
            {collected} / {total}
          </dd>
        </div>
        <div>
          <dt>{t('games.wendao.talismanCodexAdvisor.missing')}</dt>
          <dd>{missing}</dd>
        </div>
      </dl>
      <progress aria-hidden='true' value={collected} max={total} />
      <div className='wd-tca-goal'>
        {!missing ? (
          <strong>{t('games.wendao.talismanCodexAdvisor.complete')}</strong>
        ) : (
          <>
            <strong>
              {chapter
                ? t('games.wendao.talismanCodexAdvisor.chapter', {
                    chapter,
                    n: milestone.remaining,
                  })
                : t('games.wendao.talismanCodexAdvisor.next', {
                    n: collected + 1,
                    total,
                  })}
            </strong>
            <p>
              {priority
                ? t('games.wendao.talismanCodexAdvisor.priority', {
                    relic: name(priority.id),
                    node: Object.hasOwn(nodes, priority.source)
                      ? nodes[priority.source].name
                      : priority.source,
                  })
                : t('games.wendao.talismanCodexAdvisor.noSource')}
            </p>
          </>
        )}
      </div>
      {ranks.length > 0 && (
        <div>
          <strong>{t('games.wendao.talismanCodexAdvisor.ranks')}</strong>
          <dl className='wd-tca-ranks'>
            {ranks.map(({ rank, count }) => (
              <div key={rank ?? 'unknown'}>
                <dt>
                  {rank === null
                    ? t('games.wendao.talismanCodexAdvisor.unknown')
                    : '+' + rank}
                </dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {study && (
        <p>
          {t('games.wendao.talismanCodexAdvisor.study', {
            relic: name(study.id),
            rank: study.rank,
            next: study.next,
          })}
          {study.active && <> · {t('wendao.talismanCodex.active')}</>}
        </p>
      )}
    </>
  );
}

const TalismanCodexAdvisorPanel = React.memo(
  function TalismanCodexAdvisorPanel(view) {
    const { t } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    // Lazily retain the result across re-opening and language changes.
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined)
          report = deriveTalismanCodexAdvisor(view, view.collection);
        return report;
      };
    }, [view]);

    return (
      <section
        className='wd-talisman-advisor'
        data-testid='talisman-codex-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='talisman-codex-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <ScrollText size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.talismanCodexAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-tca-report'
              data-testid='talisman-codex-advisor-report'
            >
              <CollectionReport report={getReport()} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default TalismanCodexAdvisorPanel;
