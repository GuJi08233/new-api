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
import { getCodexCategoryNames, getCodexText } from './journey/text';
import { deriveCodexOverviewAdvisor } from './codex_overview_advisor';
import './codex_overview_advisor.css';

function CodexReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.codexOverviewAdvisor.empty')}</p>;

  const { collected, total, percent, missing, nearest, rows, partial } = report;
  const names = getCodexCategoryNames(t);
  const entries = getCodexText(t);
  return (
    <>
      {partial && <p>{t('games.wendao.codexOverviewAdvisor.partial')}</p>}
      <div className='wd-coa-line'>
        <strong>
          {t('games.wendao.codexOverviewAdvisor.rate', { percent })}
        </strong>
        <span>
          {collected} / {total}
        </span>
        <span>
          {t('games.wendao.codexOverviewAdvisor.missing', { n: missing })}
        </span>
      </div>
      {nearest ? (
        <div className='wd-coa-goal'>
          <strong>
            {t('games.wendao.codexOverviewAdvisor.priority', {
              category: names[nearest.category],
              name: entries[nearest.id].name,
            })}
          </strong>
          <p>{entries[nearest.id].desc}</p>
          <p>
            {t('games.wendao.codexOverviewAdvisor.progress', {
              progress: nearest.progress,
              target: nearest.target,
              gap: nearest.gap,
            })}
          </p>
          <small>{t('games.wendao.codexOverviewAdvisor.order')}</small>
        </div>
      ) : missing ? (
        <p>{t('games.wendao.codexOverviewAdvisor.unmeasured')}</p>
      ) : (
        !partial && (
          <strong>{t('games.wendao.codexOverviewAdvisor.complete')}</strong>
        )
      )}
      <dl className='wd-coa-groups'>
        {rows.map((row) => (
          <div key={row.category}>
            <dt className='wd-coa-line'>
              <strong>{names[row.category]}</strong>
              <span>
                {row.collected} / {row.total}
              </span>
              <span>{row.percent}%</span>
            </dt>
            <dd>
              <progress
                aria-hidden='true'
                value={row.collected}
                max={row.total}
              />
              {t('games.wendao.codexOverviewAdvisor.missing', {
                n: row.missing,
              })}
              {row.nearest && (
                <p>
                  {t('games.wendao.codexOverviewAdvisor.closest', {
                    name: entries[row.nearest.id].name,
                    gap: row.nearest.gap,
                  })}
                </p>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const CodexOverviewAdvisorPanel = React.memo(
  function CodexOverviewAdvisorPanel({ items, total, snapshot }) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined)
          report = deriveCodexOverviewAdvisor({ items, total }, snapshot);
        return report;
      };
    }, [items, total, snapshot]);

    return (
      <section
        className='wd-codex-overview-advisor'
        data-testid='codex-overview-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='codex-overview-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <BookOpenCheck size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.codexOverviewAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-coa-report'
              data-testid='codex-overview-advisor-report'
            >
              <CodexReport report={getReport()} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default CodexOverviewAdvisorPanel;
