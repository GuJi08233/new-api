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
import { ChevronDown, Sailboat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { expeditionSiteName } from './expedition';
import { deriveExpeditionAdvisor } from './expedition_advisor';
import {
  discipleName,
  getRareText,
  getRealmNames,
  getResourceNames,
} from './text';
import './expedition_advisor.css';

function Outcomes({ route, labels }) {
  const { t, resources, rares, amount, percent } = labels;
  const { stages, steady, bold } = route.outcomes;
  return (
    <table>
      <caption>{t('games.wendao.expeditionAdvisor.odds')}</caption>
      <thead>
        <tr>
          <th scope='col'>{t('games.wendao.expeditionAdvisor.difficulty')}</th>
          <th scope='col'>{t('games.wendao.expeditionAdvisor.steady')}</th>
          <th scope='col'>{t('games.wendao.expeditionAdvisor.bold')}</th>
        </tr>
      </thead>
      <tbody>
        {stages.map((stage, i) => (
          <tr key={i}>
            <th scope='row'>
              {t('第 {{n}} 重', { n: i + 1 })} · {stage.power}
            </th>
            <td>{stage.steady}%</td>
            <td>{stage.bold}%</td>
          </tr>
        ))}
        <tr className='sc-ea-clear'>
          <th scope='row'>{t('games.wendao.expeditionAdvisor.clear')}</th>
          <td>{percent(steady.clear)}</td>
          <td>{percent(bold.clear)}</td>
        </tr>
      </tbody>
      <tbody>
        <tr>
          <th colSpan={3} scope='rowgroup'>
            {t('games.wendao.expeditionAdvisor.returns')}
          </th>
        </tr>
        {Object.entries(resources).map(([key, label]) => (
          <tr key={key}>
            <th scope='row'>{label}</th>
            <td>{amount(steady[key])}</td>
            <td>{amount(bold[key])}</td>
          </tr>
        ))}
        <tr>
          <th scope='row'>{rares[route.site.rare_pool]} ×1</th>
          <td>{percent(steady.rare)}</td>
          <td>{percent(bold.rare)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Route({ route, labels, next, recommended }) {
  const { site, team, missing, hallGap, powerGap } = route;
  const { language, t, realms } = labels;
  return (
    <article data-testid={'expedition-advisor-' + site.key}>
      <h5>
        {expeditionSiteName(site.key, t)}
        {recommended && <b>{t('games.wendao.expeditionAdvisor.highest')}</b>}
        {next && <b>{t('games.wendao.expeditionAdvisor.next')}</b>}
      </h5>
      <p>
        {t('games.wendao.expeditionAdvisor.gate', {
          hall: site.min_hall,
          realm: realms[site.min_realm],
          n: route.eligible,
        })}
      </p>
      {hallGap > 0 && (
        <p className='sc-ea-gap'>
          {t('games.wendao.expeditionAdvisor.hallGap', { n: hallGap })}
        </p>
      )}
      {!site.unlocked && !hallGap && (
        <p className='sc-ea-gap'>
          {t('games.wendao.expeditionAdvisor.locked')}
        </p>
      )}
      {missing > 0 && (
        <p className='sc-ea-gap'>
          {t('games.wendao.expeditionAdvisor.short', { n: missing })}
        </p>
      )}
      {team ? (
        <>
          <p className='sc-ea-team'>
            <strong>
              {t('games.wendao.expeditionAdvisor.team', {
                power: team.power,
                n: team.lucky,
              })}
            </strong>
            {' · '}
            {team.members
              .map((d) => discipleName(d.name, language) || '#' + d.id)
              .join(' / ')}
          </p>
          {team.withGuardian && (
            <p>{t('护法随队出征期间，全队的护法战力加成暂停。')}</p>
          )}
          {powerGap > 0 && (
            <p className='sc-ea-gap'>
              {t('games.wendao.expeditionAdvisor.powerGap', { n: powerGap })}
            </p>
          )}
          <Outcomes route={route} labels={labels} />
        </>
      ) : (
        <p>
          {t('games.wendao.expeditionAdvisor.reference', { power: site.power })}
        </p>
      )}
      {!missing && !team && (
        <p>{t('games.wendao.expeditionAdvisor.noPower')}</p>
      )}
    </article>
  );
}

function Report({ report, t, language }) {
  const { active, stage, activeSite, recommendation } = report;
  const labels = {
    t,
    language,
    realms: getRealmNames(t),
    rares: getRareText(t),
    resources: getResourceNames(t),
    amount: new Intl.NumberFormat(language, { maximumFractionDigits: 1 })
      .format,
    percent: new Intl.NumberFormat(language, {
      style: 'percent',
      maximumFractionDigits: 2,
    }).format,
  };
  let status;
  if (active) {
    status =
      activeSite && stage
        ? t('games.wendao.expeditionAdvisor.active', {
            site: expeditionSiteName(activeSite, t),
            n: stage,
          })
        : t('games.wendao.expeditionAdvisor.unknownRun');
  } else if (report.incomplete) {
    status = t('games.wendao.expeditionAdvisor.incomplete');
  } else if (!report.founded) {
    status = t('games.wendao.expeditionAdvisor.unfounded');
  } else if (report.limitReached) {
    status = t('今日次数已用尽');
  } else if (recommendation) {
    status = t('games.wendao.expeditionAdvisor.ready', {
      site: expeditionSiteName(recommendation.site.key, t),
    });
  } else {
    status = t('games.wendao.expeditionAdvisor.blocked');
  }
  return (
    <div className='sc-ea-body' data-testid='expedition-advisor-report'>
      <div className='sc-ea-status'>
        <strong>{status}</strong>
        <p>
          {t('games.wendao.expeditionAdvisor.roster', {
            hall: report.hall ?? '—',
            n: report.idle,
            min: report.minTeam,
            max: report.maxTeam,
          })}
        </p>
        <p>{t('games.wendao.expeditionAdvisor.timing')}</p>
      </div>
      {report.routes.some((r) => r.team) && (
        <p>{t('games.wendao.expeditionAdvisor.tactics')}</p>
      )}
      <div className='sc-ea-routes'>
        {report.routes.map((route) => (
          <Route
            key={route.site.key}
            route={route}
            labels={labels}
            next={route === report.next}
            recommended={route === recommendation}
          />
        ))}
      </div>
      <p>{t('games.wendao.expeditionAdvisor.readOnly')}</p>
    </div>
  );
}

const ExpeditionAdvisorPanel = React.memo(
  function ExpeditionAdvisorPanel(view) {
    const { t, i18n } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const report = useMemo(
      () => (expanded ? deriveExpeditionAdvisor(view) : null),
      [expanded, view],
    );
    return (
      <section
        className='sc-expedition-advisor'
        aria-labelledby={id + '-title'}
        data-testid='expedition-advisor-panel'
      >
        <button
          type='button'
          data-testid='expedition-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <Sailboat size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.expeditionAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <Report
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

export default ExpeditionAdvisorPanel;
