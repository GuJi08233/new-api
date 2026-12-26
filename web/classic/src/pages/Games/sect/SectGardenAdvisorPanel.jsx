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
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { getCropText, getResourceNames } from './text';
import { deriveSectGardenAdvisor } from './sect_garden_advisor';
import './sect_garden_advisor.css';

function GardenReport({ report, t, language }) {
  const {
    total,
    used,
    empty,
    growing,
    ready,
    utilization,
    planted,
    level,
    bonus,
    ranking,
    online,
    idle,
    rotation,
    upgrades,
  } = report;
  const names = getCropText(t);
  const goods = {
    ...getResourceNames(t),
    heal: t('回春丹'),
    zhuguo: names.zhuguo.name,
    lingzhi: names.lingzhi.name,
    lotus: names.lotus.name,
  };
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 3 })
    .format;
  const resources = (items) =>
    Object.entries(items)
      .filter(([, n]) => n)
      .map(([k, n]) => goods[k] + ' ' + format(n))
      .join(' · ');
  const available = ready + empty;
  return (
    <div className='sc-ga-body' data-testid='sect-garden-advisor-report'>
      {total > 0 ? (
        <div>
          <div className='sc-ga-line'>
            <strong>
              {t('games.wendao.sectGardenAdvisor.usage', {
                used,
                total,
                utilization,
              })}
            </strong>
            <span>
              {t('games.wendao.sectGardenAdvisor.plots', {
                growing,
                ready,
                empty,
              })}
            </span>
          </div>
          {report.incomplete && (
            <p>{t('games.wendao.sectGardenAdvisor.partial')}</p>
          )}
          <ul className='sc-ga-plots'>
            {planted.map((plot) => (
              <li
                key={plot.index}
                className={plot.ripe ? 'is-ripe' : undefined}
              >
                <b>
                  #{plot.index}{' '}
                  {plot.key
                    ? names[plot.key].name
                    : t('games.wendao.sectGardenAdvisor.unknown')}
                </b>
                {' · '}
                {t('games.wendao.sectGardenAdvisor.bumper', {
                  pct: plot.bumper,
                })}
                {plot.ripe && (
                  <> · {t('games.wendao.sectGardenAdvisor.ready')}</>
                )}
                {plot.taken > 0 && (
                  <>
                    {' '}
                    ·{' '}
                    {t('games.wendao.sectGardenAdvisor.taken', {
                      pct: plot.taken,
                    })}
                  </>
                )}
                {plot.atRisk && (
                  <> · {t('games.wendao.sectGardenAdvisor.risk')}</>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p>{t('games.wendao.sectGardenAdvisor.empty')}</p>
      )}

      {online && (
        <div className='sc-ga-grid'>
          {[online, idle].map((row, i) => (
            <div className='sc-ga-pick' key={i}>
              <b>
                {i === 0
                  ? t('games.wendao.sectGardenAdvisor.online')
                  : t('games.wendao.sectGardenAdvisor.idle')}
              </b>
              <strong>
                {names[row.key].name} ·{' '}
                {t('games.wendao.sectGardenAdvisor.hours', {
                  n: format(row.seconds / 3600),
                })}
              </strong>
              <span>
                {available > 0
                  ? t('games.wendao.sectGardenAdvisor.plantable', {
                      n: Math.min(available, row.affordable),
                      available,
                    })
                  : t('games.wendao.sectGardenAdvisor.next')}
              </span>
              {i === 1 && rotation.length > 1 && (
                <span>
                  {t('games.wendao.sectGardenAdvisor.rotation', {
                    plan: rotation
                      .slice(1)
                      .map(({ key, count }) => names[key].name + ' ×' + count)
                      .join(' · '),
                  })}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {!online && ranking.length > 0 && (
        <p>{t('games.wendao.sectGardenAdvisor.short')}</p>
      )}

      {level > 0 && (
        <div>
          <h4>
            {t('games.wendao.sectGardenAdvisor.multiplier', {
              level,
              factor: format(bonus.multiplier),
              cut: bonus.timeCut,
            })}
          </h4>
          <p>
            {t('games.wendao.sectGardenAdvisor.sources', {
              field: bonus.fieldPct,
              steward: bonus.steward,
              chronicle: bonus.chronicle,
              wood: bonus.wood,
              tide: bonus.tide,
            })}
          </p>
          <p>{t('games.wendao.sectGardenAdvisor.effects')}</p>
          <p>
            {t('games.wendao.sectGardenAdvisor.water', {
              times: bonus.maxWaters,
              pct: bonus.waterCut,
              points: bonus.waterBumper,
            })}
          </p>
        </div>
      )}

      {ranking.length > 0 ? (
        <div>
          <h4>{t('games.wendao.sectGardenAdvisor.ranking')}</h4>
          <p>
            {t('games.wendao.sectGardenAdvisor.basis', { pct: bonus.bumper })}
          </p>
          <ol className='sc-ga-grid'>
            {ranking.map((row, index) => (
              <li key={row.key} data-crop={row.key}>
                <div className='sc-ga-line'>
                  <strong>
                    {index + 1}. {names[row.key].name}
                  </strong>
                  <span>
                    {t('games.wendao.sectGardenAdvisor.cycle', {
                      base: row.hours,
                      hours: format(row.seconds / 3600),
                    })}
                  </span>
                </div>
                <b>
                  {t('games.wendao.sectGardenAdvisor.hourly', {
                    net: resources(row.net),
                  })}
                </b>
                <p>
                  {t('games.wendao.sectGardenAdvisor.seed', {
                    cost: resources(row.seed),
                  })}
                </p>
                <p>
                  {t('games.wendao.sectGardenAdvisor.harvest', {
                    name: goods[row.product],
                    base: row.base,
                    normal: row.normal,
                    expected: format(row.expected),
                  })}
                </p>
                <p>
                  {t('games.wendao.sectGardenAdvisor.unit', {
                    cost: resources(row.unitCost),
                  })}
                </p>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        total > 0 && <p>{t('games.wendao.sectGardenAdvisor.missing')}</p>
      )}

      {report.maxed && (
        <strong>{t('games.wendao.sectGardenAdvisor.maxed')}</strong>
      )}
      {upgrades.length > 0 && (
        <div>
          <h4>{t('games.wendao.sectGardenAdvisor.upgrade')}</h4>
          <p>
            {upgrades[0].hallKnown
              ? t('games.wendao.sectGardenAdvisor.cumulative')
              : t('games.wendao.sectGardenAdvisor.hallUnknown')}
          </p>
          <ul className='sc-ga-grid'>
            {upgrades.map((step) => (
              <li key={step.target}>
                <strong>
                  {t('games.wendao.sectGardenAdvisor.target', {
                    level: step.target,
                    n: step.plots,
                    gain: step.added,
                  })}
                </strong>
                {step.unlocks.length > 0 && (
                  <b>
                    {t('games.wendao.sectGardenAdvisor.unlock', {
                      crops: step.unlocks
                        .map((key) => names[key].name)
                        .join(' · '),
                    })}
                  </b>
                )}
                {step.hallNeeded && (
                  <p>
                    {t('games.wendao.sectGardenAdvisor.hall', {
                      level: step.target,
                    })}
                  </p>
                )}
                <p>
                  {t('games.wendao.sectGardenAdvisor.cost', {
                    cost: resources(step.cost),
                  })}
                </p>
                <b>
                  {Object.keys(step.gap).length
                    ? t('games.wendao.sectGardenAdvisor.gap', {
                        cost: resources(step.gap),
                      })
                    : t('games.wendao.sectGardenAdvisor.enough')}
                </b>
                <p>
                  {t('games.wendao.sectGardenAdvisor.passive', {
                    gain: step.passiveGain,
                  })}
                </p>
                {Object.keys(step.preview).length > 0 && (
                  <p>
                    {t('games.wendao.sectGardenAdvisor.preview', {
                      yield: resources(step.preview),
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const SectGardenAdvisorPanel = React.memo(
  function SectGardenAdvisorPanel(view) {
    const { t, i18n } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const report = useMemo(
      () => (expanded ? deriveSectGardenAdvisor(view) : null),
      [expanded, view],
    );
    return (
      <section
        className='sc-garden-advisor'
        data-testid='sect-garden-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='sect-garden-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <span aria-hidden='true'>🌿</span>
          <strong id={id + '-title'}>
            {t('games.wendao.sectGardenAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <GardenReport
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          )}
        </div>
      </section>
    );
  },
);

export default SectGardenAdvisorPanel;
