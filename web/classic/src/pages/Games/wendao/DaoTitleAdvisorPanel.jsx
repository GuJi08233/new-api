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
import { ChevronDown, Stamp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveDaoTitleAdvisor } from './dao_title_advisor';
import { getTitleNames } from './journey/text';
import './dao_title_advisor.css';

function DaoTitleReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.daoTitleAdvisor.empty')}</p>;

  const { unlocked, locked, partial, worn, codexTitle, suggested, priority } =
    report;
  const names = getTitleNames(t);
  return (
    <>
      <dl className='wd-dta-counts'>
        <div>
          <dt>{t('games.wendao.daoTitleAdvisor.unlocked')}</dt>
          <dd>{unlocked}</dd>
        </div>
        <div>
          <dt>{t('games.wendao.daoTitleAdvisor.locked')}</dt>
          <dd>{locked}</dd>
        </div>
        <div className='wd-dta-worn'>
          <dt>{t('games.wendao.daoTitleAdvisor.wearing')}</dt>
          <dd>
            {codexTitle
              ? t('games.wendao.daoTitleAdvisor.codex', {
                  name: names[codexTitle],
                })
              : worn
                ? names[worn]
                : t('games.wendao.daoTitleAdvisor.none')}
          </dd>
        </div>
      </dl>
      {suggested && (
        <p>
          {t('games.wendao.daoTitleAdvisor.suggest', {
            name: names[suggested],
          })}
        </p>
      )}
      {partial && <p>{t('games.wendao.daoTitleAdvisor.partial')}</p>}
      {!partial && !locked && (
        <strong>{t('games.wendao.daoTitleAdvisor.complete')}</strong>
      )}
      {locked > 0 && (
        <div>
          <strong>{t('games.wendao.daoTitleAdvisor.order')}</strong>
          <ol className='wd-dta-order'>
            {priority.map(({ id, progress, target, remaining }) => (
              <li key={id}>
                <div className='wd-dta-goal'>
                  <strong>{names[id]}</strong>
                  <span>
                    {progress}/{target} ·{' '}
                    {t('games.wendao.daoTitleAdvisor.remaining', {
                      n: remaining,
                    })}
                  </span>
                </div>
                <p>{t(`wendao.titles.${id}.hint`, { target })}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

const DaoTitleAdvisorPanel = React.memo(function DaoTitleAdvisorPanel({
  titles,
  activeTitle,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  // Keep one lazy report for this snapshot across toggles and locale changes.
  const getReport = useMemo(() => {
    let report;
    return () => {
      if (report === undefined)
        report = deriveDaoTitleAdvisor({ titles, activeTitle });
      return report;
    };
  }, [titles, activeTitle]);

  return (
    <section
      className='wd-dao-title-advisor'
      data-testid='dao-title-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='dao-title-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Stamp size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.daoTitleAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div className='wd-dta-report' data-testid='dao-title-advisor-report'>
            <DaoTitleReport report={getReport()} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default DaoTitleAdvisorPanel;
