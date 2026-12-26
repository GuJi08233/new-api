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
import { ChevronDown, Flame } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import { deriveFurnaceAdvisor } from './furnace_advisor';
import './furnace_advisor.css';

const recipeName = (t, id) => t(`wendao.alchemyCodex.recipe.${id}`);

function Materials({ items, limit, t }) {
  if (!items.length)
    return <p>{t('games.wendao.furnaceAdvisor.incomplete')}</p>;
  return (
    <ul className='cv-fa-materials'>
      {items.map(({ key, rare, need, missing, batches }) => (
        <li key={key}>
          {t(`wendao.alchemyCodex.${rare ? 'rare' : 'resource'}.${key}`)} ×{' '}
          {need}
          {missing == null ? (
            <b> · {t('games.wendao.furnaceAdvisor.unknown')}</b>
          ) : missing ? (
            <b> · {t('games.wendao.furnaceAdvisor.short', { n: missing })}</b>
          ) : batches === limit ? (
            <b> · {t('games.wendao.furnaceAdvisor.limiting')}</b>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function benefitText(t, benefit, format) {
  if (!benefit) return t('games.wendao.furnaceAdvisor.incomplete');
  const n = format(benefit.gain);
  switch (benefit.unit) {
    case 'cuiti':
      return t('games.wendao.furnaceAdvisor.hp', { n });
    case 'jiuzhuan':
      return t('games.wendao.furnaceAdvisor.power', { n });
    case 'jingang':
      return t('games.wendao.furnaceAdvisor.guard', { n });
    case 'longhu':
      return t('games.wendao.furnaceAdvisor.tiger', { n });
    case 'wudao':
      return t('games.wendao.furnaceAdvisor.exp', { n });
    case 'hours':
      return t('games.wendao.furnaceAdvisor.hours', { n });
  }
}

function Recipe({ row, t, format, best }) {
  const { id, odds, stokedHigh, benefit, maxBatches } = row;
  return (
    <article className='cv-fa-recipe' data-recipe={id} data-best={best}>
      <div className='cv-fa-line'>
        <strong>{recipeName(t, id)}</strong>
        <b>{benefitText(t, benefit, format)}</b>
      </div>
      <p>
        {t('games.wendao.furnaceAdvisor.yield', {
          n: format(row.expectedYield),
          minutes: format(row.seconds / 60),
        })}
        {benefit?.remaining != null && (
          <>
            {' '}
            ·{' '}
            {t('games.wendao.furnaceAdvisor.room', {
              n: format(benefit.remaining),
            })}
          </>
        )}
      </p>
      <p>
        {t('games.wendao.furnaceAdvisor.grades', {
          low: odds[0],
          mid: odds[1],
          high: odds[2],
        })}
        {stokedHigh != null && (
          <> · {t('games.wendao.furnaceAdvisor.stoked', { n: stokedHigh })}</>
        )}
      </p>
      <div className='cv-fa-grades' aria-hidden='true'>
        {odds.map((n, i) => (
          <span key={i} style={{ width: n + '%' }} />
        ))}
      </div>
      <p>
        {t('games.wendao.furnaceAdvisor.stock', {
          total: maxBatches == null ? '—' : format(maxBatches),
          free: row.available,
        })}
      </p>
      <Materials items={row.materials} limit={maxBatches} t={t} />
      {row.bagBlocked && <b>{t('games.wendao.furnaceAdvisor.bag')}</b>}
      {row.active && <b>{t('games.wendao.furnaceAdvisor.active')}</b>}
      {benefit?.remaining === 0 ? (
        <b>{t('games.wendao.furnaceAdvisor.capped')}</b>
      ) : row.cooling ? (
        <b>{t('games.wendao.furnaceAdvisor.cooling')}</b>
      ) : benefit?.covered ? (
        <b>{t('games.wendao.furnaceAdvisor.covered')}</b>
      ) : null}
    </article>
  );
}

function FurnaceReport({ report, t, language }) {
  const [readyOnly, setReadyOnly] = useState(false);
  const { recipes, next, upgrade, recommended, success, fire } = report;
  const format = useMemo(
    () => new Intl.NumberFormat(language, { maximumFractionDigits: 6 }).format,
    [language],
  );
  if (!recipes.length && !next)
    return (
      <p className='cv-fa-report'>
        {t('games.wendao.furnaceAdvisor.incomplete')}
      </p>
    );

  const rows = readyOnly
    ? recipes
        .filter((r) => r.available > 0)
        .sort((a, b) => b.maxBatches - a.maxBatches)
    : recipes;
  let advice;
  if (!report.level) advice = t('games.wendao.furnaceAdvisor.build');
  else if (report.inBattle) advice = t('games.wendao.furnaceAdvisor.battle');
  else if (!report.free) advice = t('games.wendao.furnaceAdvisor.full');
  else if (recommended)
    advice = t('games.wendao.furnaceAdvisor.pick', {
      name: recipeName(t, recommended),
    });
  else advice = t('games.wendao.furnaceAdvisor.none');

  return (
    <div className='cv-fa-report' data-testid='furnace-advisor-report'>
      <div className='cv-fa-lead'>
        <strong>{advice}</strong>
        <b>
          {t('games.wendao.furnaceAdvisor.fire', {
            fire: t(`wendao.alchemyCodex.fire.${fire}`),
            n: success,
          })}
        </b>
        {recommended && <p>{t('games.wendao.furnaceAdvisor.method')}</p>}
      </div>
      <p>{t('games.wendao.furnaceAdvisor.forecast')}</p>
      {recipes.length > 0 && (
        <>
          <div className='cv-fa-filters'>
            <button
              type='button'
              aria-pressed={!readyOnly}
              onClick={() => setReadyOnly(false)}
            >
              {t('games.wendao.furnaceAdvisor.compare')}
            </button>
            <button
              type='button'
              aria-pressed={readyOnly}
              onClick={() => setReadyOnly(true)}
            >
              {t('games.wendao.furnaceAdvisor.ready')}
            </button>
          </div>
          {rows.length ? (
            <div className='cv-fa-list'>
              {rows.map((row) => (
                <Recipe
                  key={row.id}
                  row={row}
                  best={row.id === recommended}
                  format={format}
                  t={t}
                />
              ))}
            </div>
          ) : (
            <p>{t('games.wendao.furnaceAdvisor.empty')}</p>
          )}
        </>
      )}
      <div className='cv-fa-upgrade'>
        {upgrade ? (
          <>
            <strong>
              {t('games.wendao.furnaceAdvisor.upgrade', { n: upgrade.level })}
            </strong>
            {upgrade.realm != null && (
              <b>
                {t('games.wendao.furnaceAdvisor.realm', {
                  name: getRealmNames(t)[upgrade.realm],
                })}
              </b>
            )}
            <Materials items={upgrade.materials} t={t} />
          </>
        ) : (
          <strong>{t('games.wendao.furnaceAdvisor.max')}</strong>
        )}
      </div>
      {next && (
        <>
          <strong>
            {t('games.wendao.furnaceAdvisor.unlock', { n: next.level })}
          </strong>
          <Recipe row={next} format={format} t={t} />
        </>
      )}
    </div>
  );
}

const FurnaceAdvisorPanel = React.memo(function FurnaceAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveFurnaceAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='cv-furnace-advisor'
      aria-labelledby={id + '-title'}
      data-testid='furnace-advisor-panel'
    >
      <button
        className='cv-fa-toggle'
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='furnace-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Flame size={19} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.furnaceAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <FurnaceReport
            report={report}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        )}
      </div>
    </section>
  );
});

export default FurnaceAdvisorPanel;
