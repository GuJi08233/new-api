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
import { ChevronDown, Map as MapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames, getResourceNames } from '../../sect/text';
import { getRegionText } from '../duel/text';
import { deriveTravelAdvisor } from './travel_advisor';
import { travelNumberOptions } from './travel_snapshot';
import './travel_advisor.css';

function Route({ route, labels, next }) {
  const { t, regions, realms, resources, format } = labels;
  const { id, realm, chapter, progress } = route;
  const gate = chapter
    ? t('games.wendao.travelAdvisor.chapter', {
        realm: realms[realm],
        chapter,
      })
    : id === 'guixu'
      ? t('games.wendao.travelAdvisor.sea', {
          realm: realms[realm],
          reef: t('退潮礁滩'),
        })
      : t('games.wendao.travelAdvisor.home', { realm: realms[realm] });
  return (
    <li data-testid={'travel-route-' + id}>
      <div className='wd-ta-heading'>
        <strong>{regions[id].name}</strong>
        {next && <b>{t('games.wendao.travelAdvisor.next')}</b>}
        {route.active ? (
          <b>{t('游历中')}</b>
        ) : route.selected ? (
          <span>{t('games.wendao.travelAdvisor.selected')}</span>
        ) : null}
      </div>
      <p className='wd-ta-note'>{gate}</p>
      <dl>
        {Object.entries(resources).map(([key, label]) => {
          if (key === 'essence' && id !== 'guixu') return null;
          return (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{route[key] === null ? '—' : format(route[key])}</dd>
            </div>
          );
        })}
      </dl>
      {progress && (
        <p className='wd-ta-atlas'>
          {progress.missing ? (
            <>
              <b>
                {t('games.wendao.travelAdvisor.missing', {
                  n: progress.missing,
                })}
              </b>
              {progress.clues.length > 0 &&
                ' · ' + progress.clues.map((key) => t(key)).join(' · ')}
              {route.active &&
                progress.missing === 1 &&
                ' · ' + t('games.wendao.travelAdvisor.finishing')}
            </>
          ) : progress.ready ? (
            <>
              <b>{t('wendao.atlas.ready')}</b>
              {progress.reward &&
                ' · ' +
                  t('wendao.atlas.reward', {
                    exp: format(progress.reward.exp),
                    stone: format(progress.reward.stone),
                  })}
            </>
          ) : (
            t('games.wendao.travelAdvisor.collected')
          )}
        </p>
      )}
    </li>
  );
}

function TravelReport({ report, t, language }) {
  const regions = getRegionText(t);
  const { stone, herb, ore, essence } = getResourceNames(t);
  const labels = {
    t,
    regions,
    realms: getRealmNames(t),
    resources: {
      exp: t('games.wendao.travelAdvisor.exp'),
      stone,
      herb,
      ore,
      essence,
    },
    format: new Intl.NumberFormat(language, travelNumberOptions).format,
  };
  const { open, locked, priority, bestExp } = report;
  return (
    <div className='wd-ta-report' data-testid='travel-advisor-report'>
      {report.partial && (
        <p className='wd-ta-note'>{t('games.wendao.travelAdvisor.partial')}</p>
      )}
      {report.traveling && <p>{t('games.wendao.travelAdvisor.active')}</p>}
      {priority.length > 0 && (
        <div className='wd-ta-pick'>
          <b>
            {t('games.wendao.travelAdvisor.priority', { n: priority[0].trips })}
          </b>
          <strong>{priority.map((r) => regions[r.id].name).join(' · ')}</strong>
        </div>
      )}
      {report.complete && (
        <p>
          {report.allCollected
            ? t('games.wendao.travelAdvisor.allCollected')
            : t('games.wendao.travelAdvisor.openCollected')}
        </p>
      )}
      {bestExp.length > 0 && (
        <div className='wd-ta-pick'>
          <b>
            {t('games.wendao.travelAdvisor.highest', {
              exp: labels.format(bestExp[0].exp),
            })}
          </b>
          <strong>{bestExp.map((r) => regions[r.id].name).join(' · ')}</strong>
        </div>
      )}
      <p>{t('games.wendao.travelAdvisor.discovery')}</p>
      <p className='wd-ta-note'>
        {t('games.wendao.travelAdvisor.duration', report.hours)}
      </p>
      <p className='wd-ta-note'>{t('games.wendao.travelAdvisor.limits')}</p>
      {open.length > 0 && (
        <section>
          <h4>{t('games.wendao.travelAdvisor.open')}</h4>
          <ul>
            {open.map((route) => (
              <Route key={route.id} route={route} labels={labels} />
            ))}
          </ul>
        </section>
      )}
      {locked.length > 0 && (
        <section>
          <h4>{t('games.wendao.travelAdvisor.locked')}</h4>
          <ul>
            {locked.map((route) => (
              <Route
                key={route.id}
                route={route}
                labels={labels}
                next={route === report.next}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const TravelAdvisorPanel = React.memo(function TravelAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveTravelAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='wd-travel-advisor'
      data-testid='travel-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='travel-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <MapIcon size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.travelAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <TravelReport report={report} t={t} language={i18n.language} />
        )}
      </div>
    </section>
  );
});

export default TravelAdvisorPanel;
