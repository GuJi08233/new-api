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
import { ChartNoAxesCombined, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLeft } from '../sect/format';
import { getResourceNames } from '../sect/text';
import { getRegionText, REGION_IDS } from './duel/text';
import { deriveAgendaReportAdvisor } from './agenda_report_advisor';
import './agenda_report_advisor.css';

export function agendaReportLabel({ kind, region }, regions, t) {
  if (kind === 'sect') return t('宗门产出（已入账）');
  if (kind === 'cave') return t('洞府闭关（已入账）');
  const name = regions?.[REGION_IDS[region]]?.name ?? '';
  return kind === 'vein'
    ? t('{{region}}灵脉闭关（已入账）', { region: name })
    : t('{{region}}游历（累计待领取）', { region: name });
}

function timeAdvice(item, t) {
  const { kind, seconds, cap, capped, stalled } = item;
  if (cap === null) return t('games.wendao.agendaReportAdvisor.unknown');
  if (stalled) return t('games.wendao.agendaReportAdvisor.bottleneck');
  if (kind === 'travel') {
    if (capped) return t('games.wendao.agendaReportAdvisor.return');
    return t('games.wendao.agendaReportAdvisor.trip', {
      time: formatLeft(cap - seconds, t),
    });
  }
  if (capped)
    return t('games.wendao.agendaReportAdvisor.capped', {
      time: formatLeft(cap, t),
    });
  return t('games.wendao.agendaReportAdvisor.room', {
    time: formatLeft(cap - seconds, t),
  });
}

function ReportDetails({ analysis, t, language }) {
  const { items, partial, checkWithin } = analysis;
  if (!items.length)
    return <p>{t('games.wendao.agendaReportAdvisor.empty')}</p>;
  const tripFull = items.some((item) => item.kind === 'travel' && item.capped);
  const regions = getRegionText(t);
  const resources = {
    ...getResourceNames(t),
    exp: t('games.wendao.travelAdvisor.exp'),
  };
  const number = new Intl.NumberFormat(language, {
    maximumSignificantDigits: 5,
  });
  // Even the last second before the 12-hour cap must not read as 100%.
  const percent = new Intl.NumberFormat(language, {
    style: 'percent',
    maximumFractionDigits: 3,
  });
  return (
    <>
      {partial && <p>{t('games.wendao.agendaReportAdvisor.partial')}</p>}
      {checkWithin !== null && (
        <strong>
          {t('games.wendao.agendaReportAdvisor.together', {
            time: formatLeft(checkWithin, t),
          })}
        </strong>
      )}
      <p>{t('games.wendao.agendaReportAdvisor.basis')}</p>
      {items.some((item) => item.rates.length > 0) && (
        <p className='wd-ara-legend'>
          ★ {t('games.wendao.agendaReportAdvisor.highest')}
        </p>
      )}
      {items.map((item) => {
        const { kind, seconds, cap, completion, rates } = item;
        const label = agendaReportLabel(item, regions, t);
        return (
          <div key={kind} className='wd-ara-item' data-source={kind}>
            <div className='wd-ara-heading'>
              <strong>{label}</strong>
              {completion !== null && <b>{percent.format(completion)}</b>}
            </div>
            {completion !== null && (
              <>
                <progress aria-label={label} value={seconds} max={cap} />
                <p>
                  {formatLeft(seconds, t)} / {formatLeft(cap, t)}
                </p>
              </>
            )}
            {rates.length > 0 ? (
              <dl>
                {rates.map(({ name, hourly, highest }) => (
                  <div key={name} data-best={highest}>
                    <dt>{resources[name]}</dt>
                    <dd>
                      {highest && '★ '}
                      {number.format(hourly)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p>{t('games.wendao.agendaReportAdvisor.noRate')}</p>
            )}
            {(kind !== 'sect' || (checkWithin === null && !tripFull)) && (
              <p className='wd-ara-tip'>{timeAdvice(item, t)}</p>
            )}
          </div>
        );
      })}
    </>
  );
}

const AgendaReportAdvisorPanel = React.memo(function AgendaReportAdvisorPanel({
  report,
  snapshot,
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getAnalysis = useMemo(() => {
    let analysis;
    return () => (analysis ??= deriveAgendaReportAdvisor(report, snapshot));
  }, [report, snapshot]);

  return (
    <section
      className='wd-agenda-report-advisor'
      data-testid='agenda-report-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='agenda-report-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <ChartNoAxesCombined size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.agendaReportAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div
            className='wd-ara-report'
            data-testid='agenda-report-advisor-report'
          >
            <ReportDetails
              analysis={getAnalysis()}
              t={t}
              language={i18n.language}
            />
            <p className='wd-ara-note'>
              {t('games.wendao.agendaReportAdvisor.readOnly')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
});

export default AgendaReportAdvisorPanel;
