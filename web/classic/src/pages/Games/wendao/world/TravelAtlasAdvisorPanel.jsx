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
import { ChevronDown, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import { getRegionText } from '../duel/text';
import { deriveAtlasAdvisor } from './atlas_advisor';
import { ATLAS_TOTAL, travelNumberOptions } from './travel_snapshot';
import './atlas_advisor.css';

function AtlasReport({ report, t, language }) {
  const regions = getRegionText(t);
  const realms = getRealmNames(t);
  const stories = {
    qinglan: t('井底回灯'),
    chixia: t('残炉寻火'),
    beiming: t('冰碑听剑'),
    wanyao: t('青狐问铃'),
  };
  const { rows, ready, active, priority, next } = report;
  const metrics = [
    [t('games.wendao.atlasAdvisor.curios'), report.found, ATLAS_TOTAL],
    [t('games.wendao.atlasAdvisor.regions'), report.reached, rows.length],
    [
      t('games.wendao.atlasAdvisor.encounters'),
      report.encounters,
      report.encounterTotal,
    ],
    [t('games.wendao.atlasAdvisor.seals'), report.sealed, rows.length],
  ];
  const format = new Intl.NumberFormat(language, travelNumberOptions).format;
  const accessLabels = new Map([
    [null, t('games.wendao.atlasAdvisor.unknown')],
    [true, t('games.wendao.atlasAdvisor.open')],
    [false, t('games.wendao.atlasAdvisor.locked')],
  ]);
  return (
    <div className='wd-aa-report' data-testid='atlas-advisor-report'>
      <dl>
        {metrics.map(([label, value, total]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value ?? '—'}/{total}
            </dd>
          </div>
        ))}
      </dl>
      {report.partial && <p>{t('games.wendao.atlasAdvisor.partial')}</p>}
      {ready.length > 0 && (
        <div className='wd-aa-ready'>
          <strong>{t('games.wendao.atlasAdvisor.ready')}</strong>
          {ready.map(({ id, reward }) => (
            <p key={id}>
              {regions[id].name}
              {reward &&
                ' · ' +
                  t('wendao.atlas.reward', {
                    exp: format(reward.exp),
                    stone: format(reward.stone),
                  })}
            </p>
          ))}
          {ready.some((row) => row.reward) && (
            <p>{t('games.wendao.atlasAdvisor.limits')}</p>
          )}
        </div>
      )}
      {report.complete && (
        <strong>{t('games.wendao.travelAdvisor.allCollected')}</strong>
      )}
      {active && (
        <p>
          {t('games.wendao.atlasAdvisor.return', {
            region: regions[active.id].name,
          })}
          {active.trips === 0 &&
            ' · ' + t('games.wendao.travelAdvisor.finishing')}
        </p>
      )}
      {priority.length > 0 && (
        <div className='wd-aa-goal'>
          <strong>
            {t('games.wendao.atlasAdvisor.priority', { n: priority[0].trips })}
          </strong>
          <p>{priority.map(({ id }) => regions[id].name).join(' · ')}</p>
        </div>
      )}
      {next && (
        <div className='wd-aa-goal'>
          <strong>
            {t('games.wendao.atlasAdvisor.unlock', {
              region: regions[next.id].name,
            })}
          </strong>
          <p>
            {next.id === 'guixu'
              ? t('games.wendao.travelAdvisor.sea', {
                  reef: t('退潮礁滩'),
                  realm: realms[next.region],
                })
              : t('games.wendao.travelAdvisor.chapter', {
                  realm: realms[next.region],
                  chapter: next.region + 1,
                })}
          </p>
        </div>
      )}
      {!report.complete && <p>{t('games.wendao.travelAdvisor.discovery')}</p>}
      <div className='wd-aa-regions'>
        {rows.map(
          ({ id, reached, encounter, claimed, found, total, clues }) => (
            <div key={id} data-testid={'atlas-region-' + id}>
              <div className='wd-aa-line'>
                <strong>{regions[id].name}</strong>
                <b>{found === null ? '—' : found + '/' + total}</b>
                <span>
                  {claimed
                    ? t('games.wendao.atlasAdvisor.claimed')
                    : accessLabels.get(reached)}
                </span>
              </div>
              {clues.length > 0 && (
                <p>
                  {t('games.wendao.atlasAdvisor.clues', {
                    sources: clues.map((key) => t(key)).join(' · '),
                  })}
                </p>
              )}
              {encounter && (
                <p>
                  {t('games.wendao.atlasAdvisor.story', {
                    title: stories[id],
                    done: encounter.done,
                    total: encounter.total,
                  })}
                </p>
              )}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

const TravelAtlasAdvisorPanel = React.memo(
  function TravelAtlasAdvisorPanel(view) {
    const { t, i18n } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const report = useMemo(
      () =>
        expanded ? deriveAtlasAdvisor(view, view.snapshot, view.access) : null,
      [expanded, view],
    );
    return (
      <section
        className='wd-atlas-advisor'
        data-testid='atlas-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='atlas-advisor-toggle'
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          <Compass size={19} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.atlasAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <AtlasReport report={report} t={t} language={i18n.language} />
          )}
        </div>
      </section>
    );
  },
);

export default TravelAtlasAdvisorPanel;
