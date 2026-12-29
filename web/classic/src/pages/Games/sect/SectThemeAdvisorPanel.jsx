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
import { ChevronDown, Palette } from 'lucide-react';
import { lazyAdvisorReport } from '../wendao/advisor_report';
import { useTranslation } from 'react-i18next';
import { deriveSectThemeAdvisor } from './sect_theme_advisor';
import './sect_theme_advisor.css';

function ThemeReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.sectThemeAdvisor.unavailable')}</p>;

  const { active, pair, owned, pending, recommended } = report;
  return (
    <>
      <strong className='sc-sta-progress'>
        {t('games.wendao.sectThemeAdvisor.progress', {
          owned: owned.length,
          pending: pending.length,
        })}
      </strong>
      {report.incomplete && <p>{t('games.wendao.sectThemeAdvisor.partial')}</p>}
      <div className='sc-sta-scenes'>
        <div>
          <strong>
            {t('games.wendao.sectThemeAdvisor.current', {
              name: t(`wendao.sectTheme.name.${active}`),
            })}
          </strong>
          <p>{t(`wendao.sectTheme.scene.${active}`)}</p>
        </div>
        {pair && (
          <div>
            <strong>
              {t('games.wendao.sectThemeAdvisor.pair', {
                name: t(`wendao.sectTheme.name.${pair}`),
              })}
            </strong>
            <p>{t(`wendao.sectTheme.scene.${pair}`)}</p>
          </div>
        )}
      </div>
      {report.complete && <p>{t('games.wendao.sectThemeAdvisor.complete')}</p>}
      {pending.length > 0 && !recommended && (
        <p>{t('games.wendao.sectThemeAdvisor.unavailable')}</p>
      )}
      {recommended && (
        <div>
          <strong>{t('games.wendao.sectThemeAdvisor.order')}</strong>
          <ol>
            {pending.map(({ key, gap, ready }) => (
              <li key={key}>
                <strong>{t(`wendao.sectTheme.name.${key}`)}</strong>
                <div className='sc-sta-gaps'>
                  {ready && (
                    <span>{t('games.wendao.sectThemeAdvisor.ready')}</span>
                  )}
                  {gap.hall > 0 && (
                    <span>
                      {t('games.wendao.sectThemeAdvisor.hall', { n: gap.hall })}
                    </span>
                  )}
                  {gap.stone > 0 && (
                    <span>
                      {t('games.wendao.sectThemeAdvisor.stone', {
                        n: gap.stone,
                      })}
                    </span>
                  )}
                  {gap.rep > 0 && (
                    <span>
                      {t('games.wendao.sectThemeAdvisor.rep', { n: gap.rep })}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <p>{t('games.wendao.sectThemeAdvisor.rule')}</p>
        </div>
      )}
    </>
  );
}

const SectThemeAdvisorPanel = React.memo(function SectThemeAdvisorPanel({
  sect,
  hall,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(
    () => lazyAdvisorReport(deriveSectThemeAdvisor, sect, hall),
    [sect, hall],
  );
  const report = expanded ? getReport() : null;
  return (
    <section
      className='sc-theme-advisor'
      data-testid='sect-theme-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='sect-theme-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Palette size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sectThemeAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div
            className='sc-sta-report'
            data-testid='sect-theme-advisor-report'
          >
            <ThemeReport report={report} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default SectThemeAdvisorPanel;
