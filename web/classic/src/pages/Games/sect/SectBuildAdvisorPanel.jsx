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
import { ChevronDown, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supportedLanguages } from '../../../i18n/language';
import {
  getBuildingText,
  getPillText,
  getRareText,
  getResourceNames,
} from './text';
import { deriveSectBuildAdvisor } from './sect_build_advisor';
import './sect_build_advisor.css';

function Report({ report, t, language }) {
  const [mode, setMode] = useState('rows');
  const { rows, unfounded, recommendation, released, saveFor } = report;
  if (unfounded) return <p>{t('games.wendao.sectBuildAdvisor.unfounded')}</p>;
  if (!rows.length) return <p>{t('games.wendao.sectBuildAdvisor.missing')}</p>;

  const buildings = getBuildingText(t);
  const name = (key) =>
    key === 'grand_array' ? t('护山大阵') : buildings[key].name;
  const pills = getPillText(t);
  const resources = { ...getResourceNames(t), ...getRareText(t) };
  const format = new Intl.NumberFormat(
    supportedLanguages.includes(language) ? language : undefined,
    { maximumFractionDigits: 2 },
  ).format;
  const amounts = (items) =>
    Object.entries(items)
      .map(([key, n]) => resources[key] + ' ' + format(n))
      .join(' · ');
  const modes = {
    rows: t('games.wendao.sectBuildAdvisor.priority'),
    payback: t('games.wendao.sectBuildAdvisor.payback'),
    gaps: t('games.wendao.sectBuildAdvisor.gaps'),
  };
  const statuses = {
    ready: t('games.wendao.sectBuildAdvisor.ready'),
    short: t('games.wendao.sectBuildAdvisor.short'),
    locked: t('games.wendao.sectBuildAdvisor.locked'),
    upgrading: t('games.wendao.sectBuildAdvisor.upgrading'),
    max: t('games.wendao.sectBuildAdvisor.max'),
    unknown: t('games.wendao.sectBuildAdvisor.unknown'),
  };
  const effects = {
    cap: t('games.wendao.sectBuildAdvisor.cap'),
    missions: t('games.wendao.sectBuildAdvisor.teams'),
    plots: t('games.wendao.sectBuildAdvisor.plots'),
    field_yield_pct: t('games.wendao.sectBuildAdvisor.fieldYield'),
    power_pct: t('games.wendao.sectBuildAdvisor.power'),
    combat_pct: t('games.wendao.arrayAdvisor.power'),
    mission_pct: t('games.wendao.arrayAdvisor.chance'),
    herb_prod_pct: t('games.wendao.arrayAdvisor.herb'),
    garden_yield: t('games.wendao.arrayAdvisor.harvest'),
    cultivate_pct: t('games.wendao.arrayAdvisor.cultivation'),
    double_pct: t('games.wendao.arrayAdvisor.double'),
    double_pill_pct: t('games.wendao.arrayAdvisor.double'),
    alchemy_score: t('games.wendao.arrayAdvisor.quality'),
    stone_ore_pct: t('games.wendao.arrayAdvisor.output'),
    outpost_pct: t('games.wendao.arrayAdvisor.outpost'),
  };
  const complete = rows.every((row) => row.status === 'max');
  const visible =
    mode === 'gaps' ? [...report.gaps, ...report.partialGaps] : report[mode];
  const partialStock = mode === 'gaps' && rows.some((row) => row.unknownStock);
  return (
    <div className='sc-build-plan' data-testid='sect-build-advisor-report'>
      <div role='group' aria-label={t('games.wendao.sectBuildAdvisor.views')}>
        {Object.entries(modes).map(([key, label]) => (
          <button
            type='button'
            key={key}
            aria-pressed={key === mode}
            onClick={() => setMode(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'rows' && (
        <div className='sc-build-pick'>
          <strong>
            {recommendation
              ? t('games.wendao.sectBuildAdvisor.pick', {
                  name: name(recommendation.key),
                  level: recommendation.nextLevel,
                })
              : complete
                ? t('games.wendao.sectBuildAdvisor.complete')
                : t('games.wendao.sectBuildAdvisor.noReady')}
          </strong>
          {saveFor && (
            <p>
              {t('games.wendao.sectBuildAdvisor.save', {
                name: name(saveFor.key),
                items: amounts(saveFor.missing),
              })}
            </p>
          )}
          {recommendation && <p>{t('games.wendao.sectBuildAdvisor.order')}</p>}
        </div>
      )}
      {mode === 'gaps' && report.gaps.length > 0 && (
        <p>{t('games.wendao.sectBuildAdvisor.gapRule')}</p>
      )}
      {partialStock && <p>{t('games.wendao.sectBuildAdvisor.partialGaps')}</p>}
      {report.payback.length > 0 && mode !== 'gaps' && (
        <p>{t('games.wendao.sectBuildAdvisor.basis')}</p>
      )}
      {!visible.length && !partialStock && (
        <p>
          {mode === 'gaps'
            ? t('games.wendao.sectBuildAdvisor.noGap')
            : t('games.wendao.sectBuildAdvisor.noOutput')}
        </p>
      )}
      <ol>
        {visible.map((row) => {
          const { key, status, gain, nextLevel, level, requiredHall } = row;
          return (
            <li
              key={key}
              data-testid={'sect-build-advisor-' + key}
              data-status={status}
              data-pick={mode === 'rows' && row === (recommendation ?? saveFor)}
            >
              <div className='sc-build-heading'>
                <strong>
                  {name(key)} {level}
                  {nextLevel && ' → ' + nextLevel} / {row.maxLevel}
                </strong>
                <b>{statuses[status]}</b>
              </div>
              {gain && (
                <>
                  {requiredHall > 0 && (
                    <p className='sc-build-gate'>
                      {t('games.wendao.sectBuildAdvisor.gate', {
                        level: requiredHall,
                      })}
                    </p>
                  )}
                  {gain.perHour && (
                    <strong className='sc-build-yield'>
                      {t('games.wendao.sectBuildAdvisor.output', {
                        resource: resources[gain.resource],
                        n: gain.perHour,
                      })}
                      {mode !== 'gaps' && (
                        <>
                          {' '}
                          ·{' '}
                          {t('games.wendao.sectBuildAdvisor.hours', {
                            hours: format(row.paybackHours),
                          })}
                        </>
                      )}
                    </strong>
                  )}
                  {gain.stance && <strong>{t(gain.stance)}</strong>}
                  {Object.entries(gain).map(([id, amount]) => {
                    const label =
                      key === 'array' && id === 'cultivate_pct'
                        ? t('games.wendao.sectBuildAdvisor.cultivation')
                        : effects[id];
                    if (!amount || !label) return null;
                    const percent =
                      id.endsWith('_pct') || id === 'garden_yield';
                    return (
                      <p key={id}>
                        {label} +{amount}
                        {percent && '%'}
                      </p>
                    );
                  })}
                  {gain.unlocks?.length > 0 && (
                    <p>
                      {t('解锁 {{pills}}', {
                        pills: gain.unlocks
                          .map((id) => pills[id].name)
                          .join(' · '),
                      })}
                    </p>
                  )}
                  {row.opensGate && (
                    <p>
                      {t('games.wendao.sectBuildAdvisor.releases', {
                        names: released.map(name).join(' · '),
                      })}
                    </p>
                  )}
                  <p className='sc-build-cost'>
                    {t('games.wendao.sectBuildAdvisor.cost', {
                      items: amounts(row.cost),
                    })}
                  </p>
                  {row.shortfall > 0 && (
                    <div className='sc-build-lack'>
                      <p>
                        {t('games.wendao.sectBuildAdvisor.lack', {
                          items: amounts(row.missing),
                        })}
                      </p>
                      {row.bottlenecks.length > 0 && (
                        <b>
                          {t('games.wendao.sectBuildAdvisor.bottleneck', {
                            items: row.bottlenecks
                              .map((id) => resources[id])
                              .join(' · '),
                          })}
                        </b>
                      )}
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const SectBuildAdvisorPanel = React.memo(function SectBuildAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveSectBuildAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='sc-build-advisor'
      aria-labelledby={id + '-title'}
      data-testid='sect-build-advisor-panel'
    >
      <button
        type='button'
        aria-expanded={expanded}
        aria-controls={id}
        data-testid='sect-build-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Landmark size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sectBuildAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && <Report report={report} t={t} language={i18n.language} />}
      </div>
    </section>
  );
});

export default SectBuildAdvisorPanel;
