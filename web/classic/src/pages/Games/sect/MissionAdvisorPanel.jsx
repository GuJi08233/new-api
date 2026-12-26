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
import {
  discipleName,
  getMissionText,
  getPillText,
  getResourceNames,
} from './text';
import { deriveMissionAdvisor, validDiscipleName } from './mission_advisor';
import './mission_advisor.css';

function dispatchStatus(report, t) {
  if (!report.slots) return t('games.wendao.missionAdvisor.missing');
  if (!report.free) return t('games.wendao.missionAdvisor.full');
  if (!report.available) return t('games.wendao.missionAdvisor.short');
  if (!report.ranking.length) return t('games.wendao.missionAdvisor.none');
  return t('games.wendao.missionAdvisor.ready');
}

function MissionReport({ report, t, language }) {
  const missions = getMissionText(t);
  const resources = getResourceNames(t);
  const pills = getPillText(t);
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
    .format;
  const { ranking, recommendations } = report;
  const teamNames = (team) =>
    team
      .map(
        ({ id, name }) =>
          (validDiscipleName(name) && discipleName(name, language).trim()) ||
          '#' + id,
      )
      .join(' · ');
  return (
    <div className='sc-ma-body' data-testid='mission-advisor-report'>
      <div className='sc-ma-summary'>
        <strong>{dispatchStatus(report, t)}</strong>
        {report.slots > 0 && (
          <div>
            {t('games.wendao.missionAdvisor.slots', {
              used: report.used,
              total: report.slots,
              free: report.free,
            })}
          </div>
        )}
        <p>
          {t('games.wendao.missionAdvisor.roster', {
            idle: report.available,
            away: report.traveling,
            hurt: report.injured,
            stationed: report.stationed,
          })}
        </p>
        {recommendations.length > 0 &&
          report.available < Math.min(report.free, ranking.length) && (
            <p>{t('games.wendao.missionAdvisor.partial')}</p>
          )}
        {report.truncated && (
          <p>{t('games.wendao.missionAdvisor.truncated')}</p>
        )}
      </div>
      {recommendations.length > 0 && (
        <div>
          <h4>
            {t('games.wendao.missionAdvisor.plan', {
              hourly: format(
                recommendations.reduce((sum, row) => sum + row.hourly, 0),
              ),
            })}
          </h4>
          <ol className='sc-ma-plan'>
            {recommendations.map((row) => (
              <li key={row.key} data-testid={'mission-advisor-team-' + row.key}>
                <div className='sc-ma-row'>
                  <strong>{missions[row.key].name}</strong>
                  <b>
                    {t('games.wendao.missionAdvisor.hourly', {
                      n: format(row.hourly),
                    })}
                  </b>
                </div>
                <div>{teamNames(row.team)}</div>
                <p>
                  {t('成功率 {{chance}}%', { chance: 100 - row.failure })} ·{' '}
                  {t('战力 {{power}}', { power: format(row.power) })}
                  {row.elementBonus > 0 && (
                    <>
                      {' '}
                      ·{' '}
                      {t('games.wendao.missionAdvisor.match', {
                        pct: row.elementBonus,
                      })}
                    </>
                  )}
                </p>
              </li>
            ))}
          </ol>
          {report.limited && <p>{t('games.wendao.missionAdvisor.limited')}</p>}
        </div>
      )}
      {ranking.length > 0 && (
        <div>
          <h4>{t('games.wendao.missionAdvisor.rank')}</h4>
          <p>{t('games.wendao.missionAdvisor.scoring')}</p>
          <ol className='sc-ma-rank'>
            {ranking.map((row) => (
              <li key={row.key} data-testid={'mission-advisor-rank-' + row.key}>
                <div className='sc-ma-row'>
                  <strong>{missions[row.key].name}</strong>
                  <b>
                    {t('games.wendao.missionAdvisor.hourly', {
                      n: format(row.hourly),
                    })}
                  </b>
                </div>
                <div className='sc-ma-row'>
                  <span>
                    {row.seconds < 3600
                      ? t('{{count}} 分钟', { count: row.seconds / 60 })
                      : t('{{count}} 小时', { count: row.seconds / 3600 })}
                  </span>
                  <span>
                    {t('games.wendao.missionAdvisor.odds', {
                      success: 100 - row.failure,
                      great: row.great,
                    })}
                  </span>
                  <span>
                    {t('games.wendao.missionAdvisor.expected', {
                      n: format(row.expected),
                    })}
                  </span>
                </div>
                <p>{teamNames(row.team)}</p>
                <p>
                  {Object.entries(row.resources)
                    .map(
                      ([key, amount]) => resources[key] + ' ' + format(amount),
                    )
                    .join(' · ')}
                </p>
                {row.drops.length > 0 && (
                  <p>
                    {row.drops
                      .map(
                        ({ pill, pct }) =>
                          pills[pill].name + ' ' + format(pct) + '%',
                      )
                      .join(' · ')}
                  </p>
                )}
              </li>
            ))}
          </ol>
          <p>
            {t('games.wendao.missionAdvisor.bonuses', {
              library: report.libraryBonus,
              sect: report.bonusPct,
            })}
          </p>
          <p>
            {t('games.wendao.missionAdvisor.outcomes', {
              minutes: format(report.injurySeconds / 60),
            })}
          </p>
        </div>
      )}
      <p>{t('games.wendao.missionAdvisor.snapshot')}</p>
    </div>
  );
}

const MissionAdvisorPanel = React.memo(function MissionAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveMissionAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='sc-mission-advisor'
      data-testid='mission-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='mission-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <span aria-hidden='true'>🧭</span>
        <strong id={id + '-title'}>
          {t('games.wendao.missionAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <MissionReport
            report={report}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        )}
      </div>
    </section>
  );
});

export default MissionAdvisorPanel;
