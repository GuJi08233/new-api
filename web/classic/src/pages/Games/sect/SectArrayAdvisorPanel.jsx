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
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supportedLanguages } from '../../../i18n/language';
import { getElementNames, getRareText, getResourceNames } from './text';
import { ARRAY_MIN_HALL, deriveArrayAdvisor } from './array_advisor';
import './array_advisor.css';

function ArrayRecommendation({ report, t }) {
  const { recommendation, stances, counts, truncated, level } = report;
  const elements = getElementNames(t);
  const stance = stances[recommendation?.element];
  const name = stance && t(stance.name);
  const reasons = {
    expedition: t('games.wendao.arrayAdvisor.expedition'),
    mission: t('games.wendao.arrayAdvisor.mission'),
    materials: t('games.wendao.arrayAdvisor.materials'),
    training: t('games.wendao.arrayAdvisor.training'),
    combat: t('games.wendao.arrayAdvisor.combat'),
    field: t('games.wendao.arrayAdvisor.field'),
    alchemy: t('games.wendao.arrayAdvisor.alchemy'),
    production: t('games.wendao.arrayAdvisor.production'),
  };
  return (
    <div className='sc-aa-summary'>
      {stance && (
        <>
          <strong>
            {!level
              ? t('games.wendao.arrayAdvisor.plan', { name })
              : stance.active
                ? t('games.wendao.arrayAdvisor.keep', { name })
                : t('games.wendao.arrayAdvisor.switch', { name })}
          </strong>
          <p>{reasons[recommendation.reason]}</p>
        </>
      )}
      <div className='sc-aa-roots'>
        {t('games.wendao.arrayAdvisor.roster')}
        {elements.map((element, i) => (
          <span className={'sc-element is-e' + i} key={i}>
            {element} {counts[i]}
          </span>
        ))}
      </div>
      {truncated && <p>{t('games.wendao.arrayAdvisor.truncated')}</p>}
      <p>{t('games.wendao.arrayAdvisor.priority')}</p>
    </div>
  );
}

function ArrayReport({ report, t, language }) {
  if (!report.hasSnapshot)
    return <p>{t('games.wendao.arrayAdvisor.missing')}</p>;
  const { level, hall, unlocked, costs, stances, recommendation, nextLevel } =
    report;
  const resources = { ...getResourceNames(t), ...getRareText(t) };
  const format = new Intl.NumberFormat(
    supportedLanguages.includes(language) ? language : undefined,
  ).format;
  const labels = {
    combat_pct: t('games.wendao.arrayAdvisor.power'),
    mission_pct: t('games.wendao.arrayAdvisor.chance'),
    herb_prod_pct: t('games.wendao.arrayAdvisor.herb'),
    garden_yield: t('games.wendao.arrayAdvisor.harvest'),
    cultivate_pct: t('games.wendao.arrayAdvisor.cultivation'),
    double_pill_pct: t('games.wendao.arrayAdvisor.double'),
    alchemy_score: t('games.wendao.arrayAdvisor.quality'),
    stone_ore_pct: t('games.wendao.arrayAdvisor.output'),
    outpost_pct: t('games.wendao.arrayAdvisor.outpost'),
  };
  return (
    <>
      <ArrayRecommendation report={report} t={t} />
      {nextLevel ? (
        <div data-testid='array-advisor-costs'>
          <h5>
            {t('games.wendao.arrayAdvisor.upgrade', { level: nextLevel })}
          </h5>
          {!unlocked && (
            <p className='sc-aa-short'>
              {t('games.wendao.arrayAdvisor.locked', {
                hall: hall ?? '—',
                min: ARRAY_MIN_HALL,
              })}
            </p>
          )}
          <dl>
            {costs.map(({ key, need, have, gap }) => (
              <div key={key}>
                <dt>{resources[key]}</dt>
                <dd>
                  <span>
                    {have == null ? '—' : format(have)} / {format(need)}
                  </span>
                  <b className={gap === 0 ? '' : 'sc-aa-short'}>
                    {gap == null
                      ? t('games.wendao.arrayAdvisor.unknown')
                      : gap
                        ? t('games.wendao.arrayAdvisor.short', {
                            n: format(gap),
                          })
                        : t('games.wendao.arrayAdvisor.enough')}
                  </b>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <h5>{t('games.wendao.arrayAdvisor.max', { level })}</h5>
      )}
      <div>
        <h5>
          {nextLevel
            ? t('games.wendao.arrayAdvisor.compare', { level, next: nextLevel })
            : t('games.wendao.arrayAdvisor.effects')}
        </h5>
        <p>
          {!level && t('games.wendao.arrayAdvisor.opening')}{' '}
          {t('games.wendao.arrayAdvisor.single')}
        </p>
      </div>
      <ul className='sc-aa-stances'>
        {stances.map(({ element, name, active, effects }) => (
          <li
            key={element}
            data-testid={'array-advisor-stance-' + element}
            className={active ? 'is-active' : ''}
          >
            <div className='sc-aa-name'>
              <strong>{t(name)}</strong>
              {active && <b>{t('生效中')}</b>}
              {element === recommendation?.element && (
                <b>{t('games.wendao.arrayAdvisor.pick')}</b>
              )}
            </div>
            <dl>
              {effects.map(({ key, current, next, delta }) => {
                const unit = key === 'alchemy_score' ? '' : '%';
                return (
                  <div key={key}>
                    <dt>{labels[key]}</dt>
                    <dd>
                      <span>
                        +{current}
                        {unit}
                      </span>
                      {next != null && (
                        <>
                          <span>
                            → +{next}
                            {unit}
                          </span>
                          <b>
                            (+{delta}
                            {unit})
                          </b>
                        </>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
      <p>{t('games.wendao.arrayAdvisor.snapshot')}</p>
    </>
  );
}

const SectArrayAdvisorPanel = React.memo(function SectArrayAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveArrayAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='sc-array-advisor'
      data-testid='array-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='array-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <span aria-hidden='true'>☯️</span>
        <strong id={id + '-title'}>
          {t('games.wendao.arrayAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div className='sc-aa-body' data-testid='array-advisor-report'>
            <ArrayReport
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          </div>
        )}
      </div>
    </section>
  );
});

export default SectArrayAdvisorPanel;
