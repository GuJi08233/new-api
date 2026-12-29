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
import { ChevronDown, Pill } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveAlchemyCodexAdvisor } from './alchemy_codex_advisor';
import './alchemy_codex_advisor.css';

function recipeName(t, id) {
  return t(`wendao.alchemyCodex.recipe.${id}`, { defaultValue: id });
}

function Report({ report, t }) {
  if (!report)
    return (
      <div className='wd-aca-report' data-testid='alchemy-codex-advisor-report'>
        <p className='wd-aca-muted'>
          {t('games.wendao.alchemyCodexAdvisor.empty')}
        </p>
      </div>
    );

  return (
    <div className='wd-aca-report' data-testid='alchemy-codex-advisor-report'>
      <dl className='wd-aca-counts'>
        <div>
          <dt>{t('games.wendao.alchemyCodexAdvisor.collected')}</dt>
          <dd>
            {report.collected} / {report.total}
          </dd>
        </div>
        <div>
          <dt>{t('games.wendao.alchemyCodexAdvisor.missing')}</dt>
          <dd>{report.missing}</dd>
        </div>
      </dl>
      <progress
        aria-label={t('games.wendao.alchemyCodexAdvisor.collected')}
        value={report.collected}
        max={report.total || 1}
      />

      {report.complete ? (
        <p className='wd-aca-goal'>
          <strong>{t('games.wendao.alchemyCodexAdvisor.complete')}</strong>
        </p>
      ) : (
        <section className='wd-aca-section'>
          <h3>{t('games.wendao.alchemyCodexAdvisor.milestone')}</h3>
          {report.milestone ? (
            <p>
              {t('games.wendao.alchemyCodexAdvisor.next', {
                level: report.milestone.level,
                gap: report.milestone.gap,
                n: report.milestone.remaining,
              })}
            </p>
          ) : (
            <p className='wd-aca-muted'>
              {t('games.wendao.alchemyCodexAdvisor.noMilestone')}
            </p>
          )}
        </section>
      )}

      <section className='wd-aca-section'>
        <h3>{t('games.wendao.alchemyCodexAdvisor.craftable')}</h3>
        {report.craftable.length ? (
          <ul className='wd-aca-list'>
            {report.craftable.map((recipe) => (
              <li key={recipe.id}>
                <strong>{recipeName(t, recipe.id)}</strong>
                <span>
                  {t('games.wendao.alchemyCodexAdvisor.craftableCount', {
                    n: recipe.availableNow,
                  })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='wd-aca-muted'>
            {t('games.wendao.alchemyCodexAdvisor.noCraftable')}
          </p>
        )}
      </section>

      {report.shortages.length > 0 && (
        <section className='wd-aca-section'>
          <h3>{t('games.wendao.alchemyCodexAdvisor.shortage')}</h3>
          <ul className='wd-aca-list'>
            {report.shortages.map((recipe) => (
              <li key={recipe.id}>
                <strong>{recipeName(t, recipe.id)}</strong>
                <span>
                  {recipe.shortages
                    .map(({ key, missing, rare }) =>
                      t('games.wendao.alchemyCodexAdvisor.shortageItem', {
                        material: t(
                          `wendao.alchemyCodex.${rare ? 'rare' : 'resource'}.${key}`,
                        ),
                        n: missing,
                      }),
                    )
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className='wd-aca-section'>
        <h3>{t('games.wendao.alchemyCodexAdvisor.order')}</h3>
        <ol className='wd-aca-order'>
          {report.order.map((id, index) => (
            <li key={id}>
              <span>{index + 1}</span>
              {recipeName(t, id)}
            </li>
          ))}
        </ol>
      </section>
      <p className='wd-aca-muted'>
        {t('games.wendao.alchemyCodexAdvisor.readOnly')}
      </p>
    </div>
  );
}

function sameSnapshot(previous, next) {
  return (
    previous.rules === next.rules &&
    previous.hero === next.hero &&
    previous.res === next.res &&
    previous.rare === next.rare
  );
}

const AlchemyCodexAdvisorPanel = React.memo(function AlchemyCodexAdvisorPanel({
  rules,
  hero,
  res,
  rare,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(() => {
    let report;
    return () => {
      if (report === undefined)
        report = deriveAlchemyCodexAdvisor({
          rules,
          hero,
          res,
          rare,
        });
      return report;
    };
  }, [rules, hero, res, rare]);

  return (
    <section
      className='wd-aca-panel'
      data-testid='alchemy-codex-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        className='wd-aca-toggle'
        data-testid='alchemy-codex-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Pill size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.alchemyCodexAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && <Report report={getReport()} t={t} />}
      </div>
    </section>
  );
}, sameSnapshot);

export default AlchemyCodexAdvisorPanel;
