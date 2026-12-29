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
import { BookOpen, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import * as advisor from './garden_almanac_advisor';
import './garden_almanac_advisor.css';

function GardenAlmanacReport({ report, t }) {
  if (!report)
    return <p>{t('games.wendao.gardenAlmanacAdvisor.unavailable')}</p>;

  const { collected, reached, pending, total, missing, progress, season } =
    report;
  const crop = (key) => t(`wendao.almanac.crop.${key}`);
  const tier = (key) => t(`wendao.almanac.milestone.${key}`);
  return (
    <>
      <h4>
        {t('games.wendao.gardenAlmanacAdvisor.summary', {
          collected,
          known: progress.length,
          reached,
          total,
        })}
      </h4>
      {missing > 0 && (
        <p>{t('games.wendao.gardenAlmanacAdvisor.partial', { n: missing })}</p>
      )}
      <strong>
        {t('games.wendao.gardenAlmanacAdvisor.verified', { n: pending })}
      </strong>
      <dl>
        {progress.map((row) => (
          <div key={row.key} data-crop={row.key}>
            <dt>
              {t('games.wendao.gardenAlmanacAdvisor.harvests', {
                crop: crop(row.key),
                n: row.count,
              })}
            </dt>
            <dd>
              {row.next
                ? t('games.wendao.gardenAlmanacAdvisor.gap', {
                    tier: tier(row.next.key),
                    target: row.next.target,
                    gap: row.gap,
                  })
                : t('games.wendao.gardenAlmanacAdvisor.complete')}
            </dd>
            {row.pending.length > 0 && (
              <dd>
                <strong>
                  {t('games.wendao.gardenAlmanacAdvisor.pending', {
                    tiers: row.pending.map(tier).join(' · '),
                  })}
                </strong>
              </dd>
            )}
            {row.unknown.length > 0 && (
              <dd>
                {t('games.wendao.gardenAlmanacAdvisor.check', {
                  tiers: row.unknown.map(tier).join(' · '),
                })}
              </dd>
            )}
          </div>
        ))}
      </dl>

      {season ? (
        <>
          <h4>
            {t('games.wendao.gardenAlmanacAdvisor.seasons', {
              today: t(`wendao.almanac.term.${season.today}.name`),
              tomorrow: t(`wendao.almanac.term.${season.tomorrow}.name`),
            })}
          </h4>
          {season.order.length ? (
            <>
              <p>{t('games.wendao.gardenAlmanacAdvisor.basis')}</p>
              <ol>
                {season.order.map((row) => (
                  <li key={row.key}>
                    <b>{crop(row.key)}</b>
                    {row.ready > 0 && (
                      <span>
                        {t('games.wendao.gardenAlmanacAdvisor.ready', {
                          n: row.ready,
                        })}
                      </span>
                    )}
                    {row.sow > 0 && (
                      <span>
                        {t('games.wendao.gardenAlmanacAdvisor.sow', {
                          n: row.sow,
                        })}
                      </span>
                    )}
                    <span>
                      {t('games.wendao.gardenAlmanacAdvisor.forecast', {
                        today: row.today,
                        tomorrow: row.tomorrow,
                      })}
                    </span>
                    <strong>
                      {row.gap
                        ? t('games.wendao.gardenAlmanacAdvisor.remaining', {
                            n: row.gap,
                          })
                        : t('games.wendao.gardenAlmanacAdvisor.reach', {
                            tier: tier(row.tier),
                          })}
                    </strong>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p>{t('games.wendao.gardenAlmanacAdvisor.noPlan')}</p>
          )}
        </>
      ) : (
        reached < total && (
          <p>{t('games.wendao.gardenAlmanacAdvisor.noSeason')}</p>
        )
      )}
      <p>{t('games.wendao.gardenAlmanacAdvisor.readOnly')}</p>
    </>
  );
}

// Only these scalar props identify the day and sect. A fresh snapshot for
// the same garden should update the open report without replacing the button.
const scopeKeys = ['utcDayIndex', 'day', 'dayKey', 'targetKey'];
function gardenScope(props) {
  const scope = [];
  try {
    for (const key of scopeKeys) {
      const field = Object.getOwnPropertyDescriptor(props, key);
      if (field && !Object.hasOwn(field, 'value')) return null;
      scope.push(field?.value);
    }
    return scope;
  } catch {
    // A failed identity check must close the previous sect's report.
    return null;
  }
}

const GardenAlmanacAdvisorPanel = React.memo(
  function GardenAlmanacAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    const [scope, setScope] = useState(null);
    const getScope = useMemo(() => {
      let value;
      return () => {
        if (value === undefined) value = gardenScope(props);
        return value;
      };
    }, [props]);
    const current = scope && getScope();
    const expanded =
      current !== null &&
      current.every((value, i) => Object.is(value, scope[i]));
    if (scope !== null && !expanded) setScope(null);
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined)
          report = advisor.deriveGardenAlmanacAdvisor(props);
        return report;
      };
    }, [props]);

    return (
      <section
        className='sc-garden-almanac-advisor'
        data-testid='garden-almanac-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='garden-almanac-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setScope(expanded ? null : getScope())}
        >
          <BookOpen size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.gardenAlmanacAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='sc-garden-almanac-report'
              data-testid='garden-almanac-advisor-report'
            >
              <GardenAlmanacReport report={getReport()} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default GardenAlmanacAdvisorPanel;
