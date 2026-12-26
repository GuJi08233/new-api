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

import React, { useId, useMemo, useReducer } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import { deriveMeditationAdvisor } from './meditation_advisor';
import './meditation_advisor.css';

const SOURCE_LABELS = {
  array: 'array',
  quiet: 'quiet',
  sect: 'sect',
  meridian: 'meridian',
  meridian_resonance: 'meridianResonance',
  beast_bond: 'beastBond',
  tide: 'tide',
  divination: 'divination',
  meditation: 'meditation',
};

function numberText(value) {
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return String(value);
  if (value > 0 && value < 0.005) return '<0.01';
  return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function hoursText(value, t) {
  if (!Number.isFinite(value))
    return t('games.wendao.meditationAdvisor.unavailable');
  return t('games.wendao.meditationAdvisor.hours', {
    n: numberText(value),
  });
}

function SourceRow({ source, t }) {
  if (source.key === 'base') {
    return (
      <li>
        <span>{t('games.wendao.meditationAdvisor.source.base')}</span>
        <b>
          {t('games.wendao.meditationAdvisor.perHour', {
            n: numberText(source.value),
          })}
        </b>
      </li>
    );
  }
  if (source.key === 'realm') {
    return (
      <li>
        <span>{t('games.wendao.meditationAdvisor.source.realm')}</span>
        <b>×{numberText(source.value)}</b>
      </li>
    );
  }
  if (!source.active) return null;
  const label = SOURCE_LABELS[source.key] || source.key;
  return (
    <li>
      <span>{t(`games.wendao.meditationAdvisor.source.${label}`)}</span>
      <b>+{numberText(source.pct)}%</b>
    </li>
  );
}

function RateSummary({ report, t }) {
  return (
    <>
      <div className='wd-ma-rate-grid' data-testid='meditation-advisor-rates'>
        <div>
          <span>{t('games.wendao.meditationAdvisor.cultivation')}</span>
          <strong>{numberText(report.expPerMinute)}</strong>
          <small>{t('games.wendao.meditationAdvisor.perMinute')}</small>
        </div>
        <div>
          <span>{t('games.wendao.meditationAdvisor.cultivation')}</span>
          <strong>{numberText(report.expPerHour)}</strong>
          <small>{t('games.wendao.meditationAdvisor.perHourUnit')}</small>
        </div>
        <div>
          <span>{t('games.wendao.meditationAdvisor.spiritStones')}</span>
          <strong>{report.stonePerMinute}</strong>
          <small>{t('games.wendao.meditationAdvisor.perMinute')}</small>
        </div>
        <div>
          <span>{t('games.wendao.meditationAdvisor.spiritStones')}</span>
          <strong>{report.stonePerHour}</strong>
          <small>{t('games.wendao.meditationAdvisor.perHourUnit')}</small>
        </div>
      </div>
      <p className='wd-ma-muted'>
        {t('games.wendao.meditationAdvisor.stoneRule')}
      </p>
    </>
  );
}

function Breakthrough({ report, t }) {
  const { breakthrough } = report;
  if (!breakthrough.known) {
    return <p>{t('games.wendao.meditationAdvisor.incomplete')}</p>;
  }
  const realmName = getRealmNames(t)[report.realm];
  return (
    <div
      className='wd-ma-breakthrough'
      data-testid='meditation-advisor-breakthrough'
    >
      <p>
        {t('games.wendao.meditationAdvisor.currentRealm', {
          realm: realmName,
          layer: report.layer,
          exp: numberText(report.current.exp),
          need: numberText(report.current.need),
        })}
      </p>
      <ul>
        {report.nextLayer.gap != null && (
          <li>
            <span>{t('games.wendao.meditationAdvisor.nextLayer')}</span>
            <b>
              {t('games.wendao.meditationAdvisor.missingExp', {
                n: numberText(report.nextLayer.gap),
              })}{' '}
              · {hoursText(report.nextLayer.hours, t)}
            </b>
          </li>
        )}
        {report.nextRealm.gap != null && (
          <li>
            <span>{t('games.wendao.meditationAdvisor.nextRealm')}</span>
            <b>
              {t('games.wendao.meditationAdvisor.missingExp', {
                n: numberText(report.nextRealm.gap),
              })}{' '}
              · {hoursText(report.nextRealm.hours, t)}
            </b>
          </li>
        )}
      </ul>
      {breakthrough.maxed && (
        <p>{t('games.wendao.meditationAdvisor.maxRealm')}</p>
      )}
      {breakthrough.bottleneck && !breakthrough.maxed && (
        <p className='wd-ma-good'>
          {t('games.wendao.meditationAdvisor.breakReady')}
        </p>
      )}
    </div>
  );
}

function Report({ report, t }) {
  if (!report.valid) {
    return (
      <div className='wd-ma-body' data-testid='meditation-advisor-report'>
        <p>{t('games.wendao.meditationAdvisor.incomplete')}</p>
      </div>
    );
  }
  return (
    <div className='wd-ma-body' data-testid='meditation-advisor-report'>
      <RateSummary report={report} t={t} />
      {!report.traveling && (
        <section>
          <h4>{t('games.wendao.meditationAdvisor.sourcesTitle')}</h4>
          <ul className='wd-ma-sources'>
            {report.sources.map((source) => (
              <SourceRow key={source.key} source={source} t={t} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h4>{t('games.wendao.meditationAdvisor.offlineTitle')}</h4>
        <p>
          {report.incomplete
            ? t('games.wendao.meditationAdvisor.unavailable')
            : t('games.wendao.meditationAdvisor.offlineCap', {
                hours: report.offline.capHours,
                exp: numberText(report.offline.capExp),
              })}
        </p>
        {report.offline.warning && (
          <p className='wd-ma-good'>
            {t('games.wendao.meditationAdvisor.offlineNear')}
          </p>
        )}
        <p className='wd-ma-muted'>
          {t('games.wendao.meditationAdvisor.offlineNote')}
        </p>
      </section>
      <section>
        <h4>{t('games.wendao.meditationAdvisor.breakthroughTitle')}</h4>
        <Breakthrough report={report} t={t} />
      </section>
    </div>
  );
}

const MeditationAdvisorPanel = React.memo(
  function MeditationAdvisorPanel(props) {
    const { t } = useTranslation();
    const [expanded, toggle] = useReducer((open) => !open, false);
    const id = useId();
    const report = useMemo(
      () => (expanded ? deriveMeditationAdvisor(props) : null),
      [expanded, props],
    );
    return (
      <section
        className='wd-meditation-advisor'
        data-testid='meditation-advisor-panel'
        aria-labelledby={`${id}-title`}
      >
        <button
          type='button'
          data-testid='meditation-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={toggle}
        >
          <span aria-hidden='true'>🧘</span>
          <strong id={`${id}-title`}>
            {t('games.wendao.meditationAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && <Report report={report} t={t} />}
        </div>
      </section>
    );
  },
);

export default MeditationAdvisorPanel;
