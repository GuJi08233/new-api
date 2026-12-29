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
import { ChevronDown, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import * as advisor from './build_guide_advisor';
import './build_guide_advisor.css';

function BuildGuideAdvice({ report, t }) {
  return (
    <div data-testid='build-guide-advisor-report'>
      <p className='wd-build-guide-advisor-intro'>
        {t('games.wendao.buildGuideAdvisor.intro')}
      </p>
      <div className='wd-build-guide-advisor-list'>
        {report.archetypes.map((archetype) => (
          <article
            key={archetype.id}
            className={`wd-build-guide-advisor-row${archetype.recommended ? ' is-recommended' : ''}`}
          >
            <div className='wd-build-guide-advisor-row-head'>
              <div>
                <strong>
                  {t(archetype.titleKey)}
                  {archetype.recommended && (
                    <> · {t('wendao.buildGuide.recommended')}</>
                  )}
                </strong>
                <small>{t(archetype.subtitleKey)}</small>
              </div>
              <b>{archetype.percent}%</b>
            </div>
            <div className='wd-build-guide-advisor-columns'>
              <div>
                <h4>{t('games.wendao.buildGuideAdvisor.next')}</h4>
                {archetype.gaps.length > 0 ? (
                  <ol>
                    {archetype.gaps.map((gap) => (
                      <li key={gap.id}>
                        <span>
                          {t('games.wendao.buildGuideAdvisor.priority', {
                            n: gap.priority,
                          })}
                          {gap.target > 1 && (
                            <> · {t(gap.labelKey, gap.suggestionParams)}</>
                          )}
                        </span>
                        <small>
                          {t(gap.suggestionKey, gap.suggestionParams)}
                        </small>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p>{t('games.wendao.buildGuideAdvisor.allComplete')}</p>
                )}
              </div>
              <div>
                <h4>{t('games.wendao.buildGuideAdvisor.met')}</h4>
                {archetype.completed.length > 0 ? (
                  <ul>
                    {archetype.completed.map((check) => (
                      <li key={check.id}>
                        {t(check.labelKey, check.suggestionParams)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{t('games.wendao.buildGuideAdvisor.none')}</p>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

const BuildGuideAdvisorPanel = React.memo(
  function BuildGuideAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    const [open, setOpen] = useState(false);
    // Keep all snapshot reads inside the advisor and defer them until expansion.
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined)
          report = advisor.deriveBuildGuideAdvisor(props);
        return report;
      };
    }, [props]);
    const report = open ? getReport() : null;

    return (
      <section
        className='wd-build-guide-advisor'
        data-testid='build-guide-advisor-panel'
        aria-labelledby={`${id}-title`}
      >
        <button
          type='button'
          data-testid='build-guide-advisor-toggle'
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
        >
          <Compass size={17} aria-hidden />
          <strong id={`${id}-title`}>
            {t('games.wendao.buildGuideAdvisor.title')}
          </strong>
          <ChevronDown size={16} aria-hidden />
        </button>
        <div id={id} hidden={!open}>
          {report && <BuildGuideAdvice report={report} t={t} />}
          {open && !report && (
            <p>{t('games.wendao.buildGuideAdvisor.unavailable')}</p>
          )}
        </div>
      </section>
    );
  },
);

export default BuildGuideAdvisorPanel;
