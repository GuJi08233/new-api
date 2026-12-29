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
import { CalendarDays, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveAlmanacAdvisor } from './almanac_advisor';
import { getResourceNames } from './text';
import './almanac_advisor.css';

function AlmanacReport({ report, t, language }) {
  if (report.status === 'closed')
    return <p>{t('games.wendao.almanacAdvisor.closed')}</p>;
  if (report.status === 'stale')
    return <p>{t('games.wendao.almanacAdvisor.stale')}</p>;
  if (report.status === 'unrolled')
    return <p>{t('games.wendao.almanacAdvisor.unrolled')}</p>;
  if (report.status !== 'ready')
    return <p>{t('games.wendao.almanacAdvisor.missing')}</p>;

  const { day, time, term, next, empty, harvest, plant, plots, crops } = report;
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
    .format;
  const name = (key) => t(`wendao.almanac.crop.${key}`);
  const goods = { ...getResourceNames(t), heal: t('回春丹') };
  const product = (key) => goods[key] ?? name(key);
  const gain = (estimate) =>
    estimate.gain
      ? t('games.wendao.almanacAdvisor.gain', { n: format(estimate.gain) })
      : t('games.wendao.almanacAdvisor.neutral');
  return (
    <>
      <div className='sc-almanac-summary'>
        <div className='sc-almanac-line'>
          <strong>
            {t('games.wendao.almanacAdvisor.cycle', {
              today: t(`wendao.almanac.term.${term.key}.name`),
              next: t(`wendao.almanac.term.${next.key}.name`),
            })}
          </strong>
          <time>
            {day} {time} UTC
          </time>
        </div>
        <b>
          {term.harvestPct
            ? t('games.wendao.almanacAdvisor.percent', {
                factor: format(1 + term.harvestPct / 100),
              })
            : t('games.wendao.almanacAdvisor.flat', { n: term.flatHerb })}
        </b>
        <p>{t('games.wendao.almanacAdvisor.window')}</p>
      </div>

      <div className='sc-almanac-plan'>
        {harvest && (
          <strong>
            {t('games.wendao.almanacAdvisor.collect', {
              index: harvest.index,
              crop: name(harvest.key),
            })}
          </strong>
        )}
        {plant ? (
          <strong>
            {plant.fits
              ? t('games.wendao.almanacAdvisor.plant', {
                  crop: name(plant.key),
                  time: plant.time,
                })
              : t('games.wendao.almanacAdvisor.plantNext', {
                  crop: name(plant.key),
                  time: plant.time,
                })}
          </strong>
        ) : (
          empty > 0 &&
          time &&
          crops.length > 0 && <p>{t('games.wendao.almanacAdvisor.skip')}</p>
        )}
        {!time && <p>{t('games.wendao.almanacAdvisor.noTime')}</p>}
        {plots.length + empty === 0 && (
          <p>{t('games.wendao.almanacAdvisor.noPlots')}</p>
        )}
      </div>

      {plots.length > 0 && (
        <div>
          <h4>{t('games.wendao.almanacAdvisor.plots')}</h4>
          <ul>
            {plots.map(({ index, key, state, time, estimate, taken }) => (
              <li key={index}>
                <div className='sc-almanac-line'>
                  <strong>
                    #{index}{' '}
                    {key
                      ? name(key)
                      : t('games.wendao.sectGardenAdvisor.unknown')}
                  </strong>
                  {state === 'ready' && (
                    <b>{t('games.wendao.sectGardenAdvisor.ready')}</b>
                  )}
                  {state === 'today' && (
                    <span>
                      {t('games.wendao.almanacAdvisor.today', { time })}
                    </span>
                  )}
                  {state === 'tomorrow' && (
                    <span>
                      {t('games.wendao.almanacAdvisor.tomorrow', { time })}
                    </span>
                  )}
                </div>
                {estimate ? (
                  <>
                    <span>
                      {t('games.wendao.almanacAdvisor.estimate', {
                        product: product(estimate.product),
                        n: format(estimate.expected),
                      })}{' '}
                      · <b>{gain(estimate)}</b>
                    </span>
                    <p>
                      {t('games.wendao.sectGardenAdvisor.bumper', {
                        pct: estimate.bumper,
                      })}
                      {taken > 0 && (
                        <>
                          {' '}
                          ·{' '}
                          {t('games.wendao.sectGardenAdvisor.taken', {
                            pct: taken,
                          })}
                        </>
                      )}
                    </p>
                  </>
                ) : (
                  <p>{t('games.wendao.almanacAdvisor.unknown')}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {crops.length > 0 && (
        <div>
          <h4>{t('games.wendao.almanacAdvisor.seeds')}</h4>
          <p>{t('games.wendao.almanacAdvisor.basis')}</p>
          <ul>
            {crops.map(
              ({ key, today, tomorrow, deadline, fits, unlocked, field }) => (
                <li key={key} data-crop={key}>
                  <div className='sc-almanac-line'>
                    <strong>{name(key)}</strong>
                    <b>{gain(today)}</b>
                  </div>
                  <span>
                    {t('games.wendao.almanacAdvisor.compare', {
                      product: product(today.product),
                      base: format(today.baseline),
                      today: format(today.expected),
                      next: format(tomorrow.expected),
                    })}
                  </span>
                  {!unlocked ? (
                    <p>{t('灵田 {{level}} 级解锁', { level: field })}</p>
                  ) : (
                    deadline && (
                      <p>
                        {time && !fits
                          ? t('games.wendao.almanacAdvisor.late')
                          : t('games.wendao.almanacAdvisor.deadline', {
                              time: deadline,
                            })}
                      </p>
                    )
                  )}
                </li>
              ),
            )}
          </ul>
        </div>
      )}
      {(plots.length > 0 || crops.length > 0) && (
        <p>{t('games.wendao.almanacAdvisor.preview')}</p>
      )}
    </>
  );
}

const AlmanacAdvisorPanel = React.memo(function AlmanacAdvisorPanel(snapshot) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveAlmanacAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  return (
    <section
      className='sc-almanac-advisor'
      data-testid='almanac-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='almanac-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <CalendarDays size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.almanacAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div
            className='sc-almanac-report'
            data-testid='almanac-advisor-report'
          >
            <AlmanacReport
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

export default AlmanacAdvisorPanel;
